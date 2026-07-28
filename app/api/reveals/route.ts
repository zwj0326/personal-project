import { type NextRequest, NextResponse } from "next/server"
import { cookies } from "next/headers"
import { query, updateAuctionStatuses } from "@/lib/db"
import { getUserByToken } from "@/lib/auth-store"
import type { BidRevealWithCommitment } from "@/lib/db-types"
import { ethers } from "ethers"
import { ensureBidRevealsSaltColumnWidth } from "@/lib/ensure-bid-reveals-schema"

// 与前端/合约一致的代币精度，用于把明文出价解析为 wei 并计算 commitment
const TOKEN_DECIMALS = Number(process.env.NEXT_PUBLIC_TOKEN_DECIMALS || "18")

/** POST：链下同步揭示记录（校验 salt/金额与承诺哈希一致，可补录仅链上曾 commit 的条目） */
export async function POST(request: NextRequest) {
  try {
    await ensureBidRevealsSaltColumnWidth()
    const cookieStore = await cookies()
    const token = cookieStore.get("auth_token")?.value

    if (!token) {
      return NextResponse.json({ 
        success: false, 
        error: "未登录" 
      }, { status: 401 })
    }

    const user = await getUserByToken(token)
    if (!user) {
      return NextResponse.json({ 
        success: false, 
        error: "会话已过期" 
      }, { status: 401 })
    }

    // 揭示同步不要求「库内已绑定钱包」：链上已 reveal 且能匹配/补录承诺即可；出价阶段已在 /api/commitments 强制绑定。

    const body = await request.json()
    const { commitment_id, auction_id: auctionIdBody, bid_amount, salt, tx_hash } = body

    if (!bid_amount || !salt || !tx_hash) {
      return NextResponse.json({
        success: false,
        error: "缺少必填字段",
      }, { status: 400 })
    }

    let saltNormalized: string
    try {
      saltNormalized = ethers.hexlify(ethers.getBytes(String(salt).trim()))
    } catch {
      return NextResponse.json(
        { success: false, error: "salt 格式无效（需为 32 字节的 0x 十六进制，共 66 字符）" },
        { status: 400 },
      )
    }

    const amountUnits = ethers.parseUnits(String(bid_amount), TOKEN_DECIMALS)
    // 与链上 commit 时一致：keccak256(abi.encodePacked(amount, salt))
    const expectedCommitmentHash = ethers.solidityPackedKeccak256(
      ["uint256", "bytes32"],
      [amountUnits, saltNormalized],
    )

    const cidNum = commitment_id != null && commitment_id !== "" ? Number(commitment_id) : NaN
    const aidNum = auctionIdBody != null && auctionIdBody !== "" ? Number(auctionIdBody) : NaN
    if ((!Number.isFinite(cidNum) || cidNum <= 0) && (!Number.isFinite(aidNum) || aidNum <= 0)) {
      return NextResponse.json(
        { success: false, error: "请提供 commitment_id 或拍卖数据库 id（auction_id）" },
        { status: 400 },
      )
    }

    // 与列表/详情接口一致：先按时间推进 bidding→revealing→ended
    await updateAuctionStatuses()

    let resolvedCommitmentId: number

    if (Number.isFinite(cidNum) && cidNum > 0) {
      resolvedCommitmentId = cidNum
    } else {
      // 无本地承诺 id：用「拍卖 id + 金额/salt 推导的 commitment_hash」查找；仍无则补录（仅链上曾成功 commit 但链下未落库时）
      const open = await query<{ id: number; bidder_id: number }[]>(
        `SELECT c.id, c.bidder_id
         FROM bid_commitments c
         LEFT JOIN bid_reveals r ON r.commitment_id = c.id
         WHERE c.auction_id = ? AND c.commitment_hash = ? AND r.id IS NULL
         LIMIT 2`,
        [aidNum, expectedCommitmentHash],
      )
      if (open.length > 1) {
        return NextResponse.json(
          { success: false, error: "存在多条相同承诺记录，请使用 commitment_id 同步" },
          { status: 409 },
        )
      }
      if (open.length === 1) {
        if (open[0].bidder_id !== user.id) {
          return NextResponse.json(
            { success: false, error: "该承诺不属于当前登录账号" },
            { status: 403 },
          )
        }
        resolvedCommitmentId = open[0].id
      } else {
        const alreadyRevealed = await query<{ id: number }[]>(
          `SELECT br.id AS id
           FROM bid_reveals br
           INNER JOIN bid_commitments c ON c.id = br.commitment_id
           WHERE c.auction_id = ? AND c.commitment_hash = ?
           LIMIT 1`,
          [aidNum, expectedCommitmentHash],
        )
        if (alreadyRevealed.length > 0) {
          return NextResponse.json({
            success: true,
            data: { id: alreadyRevealed[0].id, already_synced: true },
          })
        }

        const auc = await query<{ id: number }[]>("SELECT id FROM auctions WHERE id = ? LIMIT 1", [aidNum])
        if (auc.length === 0) {
          return NextResponse.json({ success: false, error: "拍卖不存在" }, { status: 404 })
        }

        const bidAmountStr = ethers.formatUnits(amountUnits, TOKEN_DECIMALS)
        const ins = await query<any>(
          `INSERT INTO bid_commitments
           (auction_id, bidder_id, commitment_hash, deposit_amount, tx_hash, block_number)
           VALUES (?, ?, ?, ?, ?, 0)`,
          [aidNum, user.id, expectedCommitmentHash, bidAmountStr, tx_hash],
        )
        resolvedCommitmentId = Number(ins.insertId)
        if (!resolvedCommitmentId) {
          return NextResponse.json({ success: false, error: "补录承诺失败" }, { status: 500 })
        }
      }
    }

    // 检查承诺是否属于当前用户
    const commitments = await query<any[]>(
      `SELECT bc.*, a.status AS auction_status, a.starting_price, a.bid_period_end
       FROM bid_commitments bc
       JOIN auctions a ON bc.auction_id = a.id
       WHERE bc.id = ? AND bc.bidder_id = ?`,
      [resolvedCommitmentId, user.id],
    )

    if (commitments.length === 0) {
      return NextResponse.json({
        success: false,
        error: "出价承诺不存在或无权访问",
      }, { status: 404 })
    }

    let row = commitments[0]
    let auctionStatus = row.auction_status as string

    // 竞价期已结束但 DB 仍为 bidding（例如 bid_period_end 未写入或与链上不同步）：单条推进，避免仅前端倒计时已切到揭示期
    if (auctionStatus === "bidding" && row.bid_period_end) {
      const bidEnd = new Date(row.bid_period_end).getTime()
      if (!Number.isNaN(bidEnd) && bidEnd <= Date.now()) {
        await query(
          `UPDATE auctions SET status = 'revealing' WHERE id = ? AND status = 'bidding'`,
          [row.auction_id],
        )
        const again = await query<any[]>(
          `SELECT a.status AS auction_status FROM bid_commitments bc JOIN auctions a ON bc.auction_id = a.id WHERE bc.id = ?`,
          [resolvedCommitmentId],
        )
        if (again.length > 0) auctionStatus = again[0].auction_status
      }
    }

    // 揭示期；ended 允许同步：链上揭示已成功时 DB 可能已进入结束状态
    const canRevealPhase = auctionStatus === "revealing" || auctionStatus === "ended"

    if (!canRevealPhase) {
      return NextResponse.json({ 
        success: false, 
        error: "拍卖不在揭示期" 
      }, { status: 400 })
    }

    const commitmentRow = row

    // 检查是否已经揭示过
    const existing = await query<any[]>(
      "SELECT id FROM bid_reveals WHERE commitment_id = ?",
      [resolvedCommitmentId],
    )

    if (existing.length > 0) {
      return NextResponse.json({
        success: true,
        data: { id: existing[0].id, already_synced: true },
      })
    }

    const startPriceUnits = ethers.parseUnits(String(commitmentRow.starting_price), TOKEN_DECIMALS)
    // 承诺哈希匹配且出价不低于起拍价则记为有效（与合约语义对齐供展示）
    const is_valid =
      expectedCommitmentHash === String(commitmentRow.commitment_hash) && amountUnits >= startPriceUnits

    const result = await query<any>(
      `INSERT INTO bid_reveals 
       (commitment_id, bid_amount, salt, is_valid, tx_hash) 
       VALUES (?, ?, ?, ?, ?)`,
      [resolvedCommitmentId, bid_amount, saltNormalized, is_valid, tx_hash],
    )

    return NextResponse.json({
      success: true,
      data: { id: result.insertId },
    })
  } catch (error: unknown) {
    console.error("[v0] 揭示出价失败:", error)
    const msg = error instanceof Error ? error.message : String(error)
    const isSaltTooLong = /Data too long.*salt|ER_DATA_TOO_LONG.*salt|1406/i.test(msg)
    const detail =
      process.env.NODE_ENV === "development"
        ? msg
        : isSaltTooLong
          ? "数据库 salt 列长度不足，请运行 node update_schema.cjs 或重启服务以自动迁移"
          : "揭示出价失败"
    return NextResponse.json(
      {
        success: false,
        error: detail,
      },
      { status: 500 },
    )
  }
}

/** GET：返回某场拍卖下「有效」的揭示记录，按出价金额降序（用于公开榜单） */
export async function GET(request: NextRequest) {
  try {
    const searchParams = request.nextUrl.searchParams
    const auction_id = searchParams.get("auction_id")

    if (!auction_id) {
      return NextResponse.json({ 
        success: false, 
        error: "缺少 auction_id 参数" 
      }, { status: 400 })
    }

    const reveals = await query<BidRevealWithCommitment[]>(
      `SELECT 
        br.*,
        bc.auction_id,
        bc.bidder_id,
        u.username as bidder_username
      FROM bid_reveals br
      JOIN bid_commitments bc ON br.commitment_id = bc.id
      JOIN users u ON bc.bidder_id = u.id
      WHERE bc.auction_id = ? AND br.is_valid = TRUE
      ORDER BY br.bid_amount DESC`,
      [auction_id]
    )

    return NextResponse.json({
      success: true,
      data: reveals,
    })
  } catch (error) {
    console.error("[v0] 获取揭示出价失败:", error)
    return NextResponse.json({ 
      success: false, 
      error: "获取揭示出价失败" 
    }, { status: 500 })
  }
}
