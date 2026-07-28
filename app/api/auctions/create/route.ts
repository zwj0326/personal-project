import { type NextRequest, NextResponse } from "next/server"
import { cookies } from "next/headers"
import { query } from "@/lib/db"
import { getUserByToken } from "@/lib/auth-store"
import { format } from "date-fns"
import { ethers } from "ethers"
import deployment from "@/lib/contract-deployment.localhost.json"
import { ensureAuctionDurationSecondColumns } from "@/lib/ensure-auction-duration-columns"

/**
 * POST：创建或更新拍卖草稿/待审（链下）
 * - 写入 rule_hash（规则快照哈希）、阶段结束时间、IPFS 等；管理员审核通过后再由 /api/admin/auctions/[id]/approve 上链
 */
export async function POST(request: NextRequest) {
  try {
    await ensureAuctionDurationSecondColumns()
    // 确保存在 bid_duration_seconds / reveal_duration_seconds 等列（兼容旧库）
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

    if (user.role !== "admin" && user.role !== "auctioneer") {
      return NextResponse.json({ success: false, error: "仅拍卖者可创建拍卖" }, { status: 403 })
    }

    const body = await request.json()

    const status = (body.status as string | undefined) ?? "draft"
    const allowedStatuses = ["draft", "pending"] // 用户侧仅允许保存草稿或提交审核
    if (!allowedStatuses.includes(status)) {
      return NextResponse.json({ success: false, error: "非法状态" }, { status: 400 })
    }

    const auctionId = body.id ? Number(body.id) : null

    const title = body.title ?? body.name
    const description = body.description ?? null
    const category = body.category ?? "其他"
    const starting_price = body.starting_price ?? body.start_price
    const ipfs_hash = body.ipfs_hash ?? body.image_url ?? null
    const ipfs_proof_cid = body.ipfs_proof_cid ?? null

    let deposit_rate = body.deposit_rate as string | undefined
    if (!deposit_rate) {
      deposit_rate = "10.00"
    }

    const min_increment = (body.min_increment as string | undefined) ?? "0.00"

    const rawBidSec = body.bid_duration_seconds
    const rawRevSec = body.reveal_duration_seconds
    let bid_duration_seconds: number | null = null
    let reveal_duration_seconds: number | null = null
    if (rawBidSec != null && rawRevSec != null) {
      bid_duration_seconds = Math.round(Number(rawBidSec))
      reveal_duration_seconds = Math.round(Number(rawRevSec))
    }
    // 若同时传入秒级时长，则与合约/管理员发布一致，优先使用秒（否则回退到「小时」字段）
    const useSecondDurations =
      bid_duration_seconds != null &&
      reveal_duration_seconds != null &&
      !Number.isNaN(bid_duration_seconds) &&
      !Number.isNaN(reveal_duration_seconds) &&
      bid_duration_seconds > 0 &&
      reveal_duration_seconds > 0

    const maxPhaseSeconds = 86400 * 365
    if (useSecondDurations) {
      if (bid_duration_seconds > maxPhaseSeconds || reveal_duration_seconds > maxPhaseSeconds) {
        return NextResponse.json({ success: false, error: "投标/揭示时长过长" }, { status: 400 })
      }
    }

    const bid_hours = Number(body.bid_hours ?? body.duration ?? 24)
    const reveal_hours = Number(body.reveal_hours ?? 24)

    // 库中仍存 bid_hours/reveal_hours（展示用），由秒向上取整为至少 1 小时
    const bid_hours_stored = useSecondDurations
      ? Math.max(1, Math.ceil(bid_duration_seconds / 3600))
      : bid_hours
    const reveal_hours_stored = useSecondDurations
      ? Math.max(1, Math.ceil(reveal_duration_seconds / 3600))
      : reveal_hours

    // 验证必填字段
    if (!title || !starting_price || !deposit_rate) {
      return NextResponse.json({ 
        success: false, 
        error: "缺少必填字段" 
      }, { status: 400 })
    }

    if (
      Number.isNaN(bid_hours_stored) ||
      bid_hours_stored <= 0 ||
      Number.isNaN(reveal_hours_stored) ||
      reveal_hours_stored <= 0
    ) {
      return NextResponse.json({ success: false, error: "投标期/揭示期参数非法" }, { status: 400 })
    }

    if (status === "pending") {
      // 提交审核时强制完整标的材料（与后台审核规则一致）
      if (!category) {
        return NextResponse.json({ success: false, error: "缺少拍品类别" }, { status: 400 })
      }
      if (!description || String(description).trim().length < 10) {
        return NextResponse.json({ success: false, error: "拍品描述过短" }, { status: 400 })
      }
      if (!ipfs_hash) {
        return NextResponse.json({ success: false, error: "缺少拍品图片CID" }, { status: 400 })
      }
      if (!ipfs_proof_cid) {
        return NextResponse.json({ success: false, error: "缺少权属凭证CID" }, { status: 400 })
      }
    }

    // 格式化日期为 MySQL DATETIME 格式 (YYYY-MM-DD HH:MM:SS)
    const formatDate = (date: Date | string) => {
      const d = new Date(date)
      return format(d, "yyyy-MM-dd HH:mm:ss")
    }

    const feeConfig = await query<any[]>(
      `SELECT fee_rate FROM platform_config WHERE id = 1`
    ).catch(async () => {
      await query(
        `CREATE TABLE IF NOT EXISTS platform_config (
          id INT PRIMARY KEY DEFAULT 1,
          fee_rate DECIMAL(5,4) NOT NULL DEFAULT 0.0200,
          default_deposit_rate DECIMAL(5,4) NOT NULL DEFAULT 0.1000,
          default_bid_hours INT NOT NULL DEFAULT 72,
          updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
          updated_by INT NULL
        )`
      )
      await query(
        `INSERT INTO platform_config (id) SELECT 1 WHERE NOT EXISTS (SELECT 1 FROM platform_config WHERE id = 1)`
      )
      return query<any[]>(`SELECT fee_rate FROM platform_config WHERE id = 1`)
    })
    const fee_rate = feeConfig?.[0]?.fee_rate ?? 0.02

    // 规则快照：用于链下展示与一致性校验；管理员上链时的 ruleDigest 计算方式见 approve 接口
    const rulePayload = {
      category,
      starting_price,
      deposit_rate,
      min_increment,
      bid_hours: bid_hours_stored,
      reveal_hours: reveal_hours_stored,
      ...(useSecondDurations ? { bid_duration_seconds, reveal_duration_seconds } : {}),
      fee_rate,
      ipfs_hash,
      ipfs_proof_cid,
    }
    const rule_hash = ethers.keccak256(ethers.toUtf8Bytes(JSON.stringify(rulePayload)))

    const startTime = new Date()
    let bidEndTime: Date
    let revealEndTime: Date
    if (useSecondDurations && bid_duration_seconds != null && reveal_duration_seconds != null) {
      bidEndTime = new Date(startTime.getTime() + bid_duration_seconds * 1000)
      revealEndTime = new Date(bidEndTime.getTime() + reveal_duration_seconds * 1000)
    } else {
      bidEndTime = new Date(startTime.getTime() + bid_hours * 60 * 60 * 1000)
      revealEndTime = new Date(bidEndTime.getTime() + reveal_hours * 60 * 60 * 1000)
    }
    const formatted_bid_period_end = formatDate(bidEndTime)
    const formatted_reveal_period_end = formatDate(revealEndTime)

    let result: any
    if (auctionId) {
      // 更新已有记录：校验归属与可编辑状态
      const existing = await query<any[]>(
        `SELECT id, auctioneer_id, status FROM auctions WHERE id = ?`,
        [auctionId]
      )
      if (existing.length === 0) {
        return NextResponse.json({ success: false, error: "拍卖不存在" }, { status: 404 })
      }
      const row = existing[0]
      if (row.auctioneer_id !== user.id && user.role !== "admin") {
        return NextResponse.json({ success: false, error: "无权限" }, { status: 403 })
      }

      const editableStatuses = ["draft", "pending", "rejected"]
      if (!editableStatuses.includes(row.status)) {
        // 已上架或结束后仅允许有限字段更新（描述与图片）
        await query(
          `UPDATE auctions SET description = ?, ipfs_hash = ?, updated_at = NOW() WHERE id = ?`,
          [description, ipfs_hash, auctionId]
        )
        result = { insertId: auctionId }
      } else {
        await query(
          `UPDATE auctions SET 
            title = ?, description = ?, category = ?, starting_price = ?, deposit_rate = ?, min_increment = ?, fee_rate = ?, 
            bid_hours = ?, reveal_hours = ?, bid_duration_seconds = ?, reveal_duration_seconds = ?,
            bid_period_end = ?, reveal_period_end = ?, ipfs_hash = ?, ipfs_proof_cid = ?, rule_hash = ?, 
            status = ?, review_reason = NULL, reviewed_by = NULL, reviewed_at = NULL
           WHERE id = ?`,
          [
            title,
            description,
            category,
            starting_price,
            deposit_rate,
            min_increment,
            fee_rate,
            bid_hours_stored,
            reveal_hours_stored,
            useSecondDurations ? bid_duration_seconds : null,
            useSecondDurations ? reveal_duration_seconds : null,
            formatted_bid_period_end,
            formatted_reveal_period_end,
            ipfs_hash,
            ipfs_proof_cid,
            rule_hash,
            status,
            auctionId,
          ]
        )
        result = { insertId: auctionId }
      }
    } else {
      // 新建行：记录默认 AuctionHouse 地址，供后续监听与结算接口使用
      const contract_address = String(
        process.env.AUCTION_HOUSE_ADDRESS ?? (deployment as any)?.auctionHouse ?? "",
      ).trim()
      if (!contract_address) {
        return NextResponse.json(
          { success: false, error: "合约地址未配置（AUCTION_HOUSE_ADDRESS / contract-deployment）" },
          { status: 500 },
        )
      }
      result = await query<any>(
        `INSERT INTO auctions 
         (auctioneer_id, contract_address, title, description, category, starting_price, deposit_rate, min_increment, fee_rate,
          bid_hours, reveal_hours, bid_duration_seconds, reveal_duration_seconds,
          bid_period_end, reveal_period_end, ipfs_hash, ipfs_proof_cid, rule_hash, status) 
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          user.id,
          contract_address,
          title,
          description,
          category,
          starting_price,
          deposit_rate,
          min_increment,
          fee_rate,
          bid_hours_stored,
          reveal_hours_stored,
          useSecondDurations ? bid_duration_seconds : null,
          useSecondDurations ? reveal_duration_seconds : null,
          formatted_bid_period_end,
          formatted_reveal_period_end,
          ipfs_hash,
          ipfs_proof_cid,
          rule_hash,
          status,
        ],
      )
    }

    await import("@/lib/logger").then(({ logSystemEvent }) => 
      logSystemEvent("AUCTION", auctionId ? "UPDATE" : "CREATE", { auction_id: result.insertId, title, status }, user.id)
    )

    return NextResponse.json({
      success: true,
      data: { id: result.insertId },
    }, { status: 201 })
  } catch (error) {
    console.error("[v0] 创建拍卖失败:", error)
    return NextResponse.json({ 
      success: false, 
      error: "创建拍卖失败" 
    }, { status: 500 })
  }
}
