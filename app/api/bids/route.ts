import { type NextRequest, NextResponse } from "next/server"
import { cookies } from "next/headers"
import { query } from "@/lib/db"
import { getUserByToken } from "@/lib/auth-store"
import { jsonWalletNotBound, userHasBoundWallet } from "@/lib/require-bound-wallet"
import type { AuctionDB } from "@/lib/db-types"

/**
 * POST：提交出价承诺的链下记录（须已绑定钱包；与 /api/commitments 类似，为兼容旧客户端保留）
 * 盲拍不在此校验「是否高于当前最高价」，仅持久化承诺哈希与押金信息
 */
export async function POST(request: NextRequest) {
  try {
    const cookieStore = await cookies()
    const token = cookieStore.get("auth_token")?.value

    if (!token) {
      return NextResponse.json({ success: false, error: "未登录" }, { status: 401 })
    }

    const user = await getUserByToken(token)
    if (!user) {
      return NextResponse.json({ success: false, error: "会话已过期" }, { status: 401 })
    }

    if (!userHasBoundWallet(user)) {
      return jsonWalletNotBound()
    }

    const body = await request.json()
    const { auction_id, bid_amount, deposit_amount, commitment_hash, tx_hash } = body

    if (!auction_id || !deposit_amount || !commitment_hash) {
      return NextResponse.json({ success: false, error: "缺少必填字段" }, { status: 400 })
    }

    const auctions = await query<AuctionDB[]>("SELECT * FROM auctions WHERE id = ?", [auction_id])

    if (auctions.length === 0) {
      return NextResponse.json({ success: false, error: "拍卖不存在" }, { status: 404 })
    }

    const auction = auctions[0]
    if (auction.status !== "bidding") {
      return NextResponse.json({ success: false, error: "拍卖不在竞价期" }, { status: 400 })
    }

    // 同一投标者可多次提交新承诺：仅保留最后一次（删除未揭示的历史承诺记录）
    await query(
      `DELETE c
       FROM bid_commitments c
       LEFT JOIN bid_reveals r ON r.commitment_id = c.id
       WHERE c.auction_id = ? AND c.bidder_id = ? AND r.id IS NULL`,
      [auction_id, user.id]
    )

    const commitmentResult = await query<any>(
      `INSERT INTO bid_commitments 
       (auction_id, bidder_id, commitment_hash, deposit_amount, tx_hash, block_number, created_at) 
       VALUES (?, ?, ?, ?, ?, ?, NOW())`,
      [
        auction_id, 
        user.id, 
        commitment_hash, 
        deposit_amount, 
        tx_hash || null,
        0 // 占位：完整流程应写入真实区块号（见 /api/commitments）
      ],
    )

    const commitmentId = commitmentResult.insertId

    await import("@/lib/logger").then(({ logSystemEvent }) => 
      logSystemEvent("AUCTION", "BID_COMMIT", { auction_id, commitment_id: commitmentId, tx_hash }, user.id)
    )

    return NextResponse.json({
      success: true,
      data: { id: commitmentId },
    }, { status: 201 })

  } catch (error) {
    console.error("[v0] Error submitting bid:", error)
    return NextResponse.json({ success: false, error: "提交出价失败" }, { status: 500 })
  }
}
