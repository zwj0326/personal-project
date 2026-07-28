import { type NextRequest, NextResponse } from "next/server"
import { query, updateAuctionStatuses } from "@/lib/db"
import type { AuctionWithUser } from "@/lib/db-types"
import { cookies } from "next/headers"
import { getUserByToken } from "@/lib/auth-store"

/**
 * GET：拍卖列表（支持筛选/搜索；非管理员默认隐藏草稿与待审核）
 * 会先根据链下时间字段推进 bidding → revealing → ended，再查询。
 */
export async function GET(request: NextRequest) {
  try {
    // 按 bid_period_end / reveal_period_end 等推进状态，保证列表与详情一致
    await updateAuctionStatuses()

    const searchParams = request.nextUrl.searchParams
    const status = searchParams.get("status")
    const search = searchParams.get("search")
    const auctioneerId = searchParams.get("auctioneer_id")
    const bidderId = searchParams.get("bidder_id")
    const winnerId = searchParams.get("winner_id")
    const category = searchParams.get("category")
    const minPrice = searchParams.get("min_price")
    const maxPrice = searchParams.get("max_price")
    const endingWithinHours = searchParams.get("ending_within_hours")

    const cookieStore = await cookies()
    const token = cookieStore.get("auth_token")?.value
    // 可选登录：用于「本人创建的拍卖」与管理员视图
    const currentUser = token ? await getUserByToken(token).catch(() => null) : null

    let sql = `
      SELECT DISTINCT
        a.*,
        u.username as auctioneer_username
      FROM auctions a
      LEFT JOIN users u ON a.auctioneer_id = u.id
      LEFT JOIN bid_commitments bc ON a.id = bc.auction_id
      LEFT JOIN settlements s ON a.id = s.auction_id
      WHERE 1=1
    `
    const params: any[] = []

    const isAdmin = currentUser?.role === "admin"

    // 旧库可能未迁移 winner_address，查询「我中标的拍卖」时需兼容仅 winner_id 或 地址匹配
    const hasWinnerAddressColumn =
      (
        await query<any[]>(
          `
          SELECT 1
          FROM information_schema.columns
          WHERE table_schema = DATABASE()
            AND table_name = 'settlements'
            AND column_name = 'winner_address'
          LIMIT 1
          `,
        )
      ).length > 0

    if (!isAdmin) {
      if (auctioneerId) {
        if (Number(auctioneerId) === currentUser?.id) {
          // 查「我创建的」：本人可看草稿/驳回等全状态
        } else {
          sql += " AND a.status NOT IN ('draft','pending','rejected')"
        }
      } else if (bidderId || winnerId) {
        // 按投标人/中标人筛时，不暴露未上架数据
        sql += " AND a.status NOT IN ('draft','pending','rejected')"
      } else {
        // 公开列表：仅展示已审核通过或已进入后续阶段的拍卖
        sql += " AND a.status NOT IN ('draft','pending','rejected')"
      }
    }

    if (auctioneerId) {
      sql += " AND a.auctioneer_id = ?"
      params.push(auctioneerId)
    }

    if (bidderId) {
      // 通过 bid_commitments 关联：曾参与该场拍卖出价（承诺）
      sql += " AND bc.bidder_id = ?"
      params.push(bidderId)
    }

    if (winnerId) {
      const isSelf = currentUser && String(winnerId) === String(currentUser.id)
      const w = currentUser?.wallet_address?.trim()
      // 本人查自己中标：可同时按用户 id 与链上 winner 地址匹配（结算落库可能只有地址）
      if (isSelf && w) {
        if (hasWinnerAddressColumn) {
          sql += ` AND (s.winner_id = ? OR (s.winner_address IS NOT NULL AND LOWER(s.winner_address) = LOWER(?)))`
          params.push(winnerId, w)
        } else {
          sql += ` AND s.winner_id = ?`
          params.push(winnerId)
        }
      } else {
        sql += " AND s.winner_id = ?"
        params.push(winnerId)
      }
    }

    if (status && status !== "all") {
      if (status === "active") {
        // 前端「进行中」= 投标期 + 揭示期
        sql += " AND a.status IN ('bidding', 'revealing')"
      } else {
        sql += " AND a.status = ?"
        params.push(status)
      }
    }

    if (search) {
      sql += " AND (a.title LIKE ? OR a.description LIKE ?)"
      params.push(`%${search}%`, `%${search}%`)
    }

    if (category && category !== "all") {
      sql += " AND a.category = ?"
      params.push(category)
    }

    if (minPrice) {
      sql += " AND a.starting_price >= ?"
      params.push(minPrice)
    }

    if (maxPrice) {
      sql += " AND a.starting_price <= ?"
      params.push(maxPrice)
    }

    if (endingWithinHours) {
      // 即将结束：投标结束时间在指定小时内且尚未过期
      sql += " AND a.bid_period_end IS NOT NULL AND a.bid_period_end <= DATE_ADD(NOW(), INTERVAL ? HOUR) AND a.bid_period_end >= NOW()"
      params.push(Number(endingWithinHours))
    }

    sql += " ORDER BY a.created_at DESC"

    const auctions = await query<AuctionWithUser[]>(sql, params)

    return NextResponse.json({
      success: true,
      data: auctions,
    })
  } catch (error) {
    console.error("[v0] 获取拍卖列表失败:", error)
    return NextResponse.json({ 
      success: false, 
      error: "获取拍卖列表失败" 
    }, { status: 500 })
  }
}
