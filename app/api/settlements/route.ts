import { type NextRequest, NextResponse } from "next/server"
import { query } from "@/lib/db"
import type { SettlementDB } from "@/lib/db-types"
import { cookies } from "next/headers"
import { getUserByToken } from "@/lib/auth-store"

/**
 * POST：管理员补录/更新链下结算记录（与链上 endAuction 或运营工具配合）
 * 成功后可将拍卖标记为 settled
 */
export async function POST(request: NextRequest) {
  try {
    const cookieStore = await cookies()
    const token = cookieStore.get("auth_token")?.value
    if (!token) {
      return NextResponse.json({ success: false, error: "未登录" }, { status: 401 })
    }
    const user = await getUserByToken(token)
    if (!user || user.role !== "admin") {
      return NextResponse.json({ success: false, error: "无权限" }, { status: 403 })
    }

    const body = await request.json()
    const { auction_id, winner_id, winning_bid, tx_hash, winner_address } = body

    if (!auction_id || !tx_hash) {
      return NextResponse.json({ 
        success: false, 
        error: "缺少必填字段" 
      }, { status: 400 })
    }

    // 检查拍卖是否已结束
    const auctions = await query<any[]>(
      "SELECT status FROM auctions WHERE id = ?",
      [auction_id]
    )

    if (auctions.length === 0) {
      return NextResponse.json({ 
        success: false, 
        error: "拍卖不存在" 
      }, { status: 404 })
    }

    if (auctions[0].status !== "ended") {
      return NextResponse.json({ 
        success: false, 
        error: "拍卖尚未结束" 
      }, { status: 400 })
    }

    // UPSERT：同一 auction_id 唯一，重复提交则更新胜者、成交价与交易哈希
    const result = await query<any>(
      `INSERT INTO settlements 
       (auction_id, winner_id, winner_address, winning_bid, tx_hash) 
       VALUES (?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE
         winner_id = VALUES(winner_id),
         winner_address = VALUES(winner_address),
         winning_bid = VALUES(winning_bid),
         tx_hash = VALUES(tx_hash),
         settled_at = CURRENT_TIMESTAMP`,
      [auction_id, winner_id, winner_address ?? null, winning_bid, tx_hash]
    )

    await query(
      "UPDATE auctions SET status = 'settled' WHERE id = ?",
      [auction_id]
    )

    return NextResponse.json({
      success: true,
      data: { id: result.insertId || null },
    })
  } catch (error) {
    console.error("[v0] 记录结算失败:", error)
    return NextResponse.json({ 
      success: false, 
      error: "记录结算失败" 
    }, { status: 500 })
  }
}

/**
 * GET：查询单场拍卖的结算行（管理员、标的创建者或参与过出价的投标人可查）
 */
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

    const cookieStore = await cookies()
    const token = cookieStore.get("auth_token")?.value
    if (!token) {
      return NextResponse.json({ success: false, error: "未登录" }, { status: 401 })
    }
    const user = await getUserByToken(token)
    if (!user) {
      return NextResponse.json({ success: false, error: "未登录" }, { status: 401 })
    }

    const auctionRows = await query<any[]>(
      `SELECT id, auctioneer_id, status FROM auctions WHERE id = ? LIMIT 1`,
      [auction_id]
    )
    if (auctionRows.length === 0) {
      return NextResponse.json({ success: false, error: "未找到结算信息" }, { status: 404 })
    }

    const auction = auctionRows[0]
    const isAdmin = user.role === "admin"
    const isOwner = String(auction.auctioneer_id) === String(user.id)

    if (["draft", "pending", "rejected"].includes(String(auction.status))) {
      if (!isAdmin && !isOwner) {
        return NextResponse.json({ success: false, error: "未找到结算信息" }, { status: 404 })
      }
    }

    if (!isAdmin && !isOwner) {
      // 普通用户仅当曾提交过承诺时才可看结算（防窥视他人拍卖细节）
      const participation = await query<any[]>(
        `SELECT 1 FROM bid_commitments WHERE auction_id = ? AND bidder_id = ? LIMIT 1`,
        [auction_id, user.id]
      )
      if (participation.length === 0) {
        return NextResponse.json({ success: false, error: "无权限" }, { status: 403 })
      }
    }

    const settlements = await query<SettlementDB[]>(
      `SELECT 
        s.*,
        u.username as winner_username
      FROM settlements s
      LEFT JOIN users u ON s.winner_id = u.id
      WHERE s.auction_id = ?`,
      [auction_id]
    )

    if (settlements.length === 0) {
      return NextResponse.json({ 
        success: false, 
        error: "未找到结算信息" 
      }, { status: 404 })
    }

    return NextResponse.json({
      success: true,
      data: settlements[0],
    })
  } catch (error) {
    console.error("[v0] 获取结算信息失败:", error)
    return NextResponse.json({ 
      success: false, 
      error: "获取结算信息失败" 
    }, { status: 500 })
  }
}
