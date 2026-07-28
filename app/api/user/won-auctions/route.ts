import { NextResponse } from "next/server"
import { cookies } from "next/headers"
import { query, updateAuctionStatuses } from "@/lib/db"
import { getUserByToken } from "@/lib/auth-store"
import type { AuctionWithUser } from "@/lib/db-types"

/** 当前用户获得的已结算拍品：winner_id 匹配，或 settlements.winner_address 与账号绑定钱包一致 */
export async function GET() {
  try {
    const cookieStore = await cookies()
    const token = cookieStore.get("auth_token")?.value
    if (!token) {
      return NextResponse.json({ success: false, error: "未登录" }, { status: 401 })
    }

    const user = await getUserByToken(token)
    if (!user) {
      return NextResponse.json({ success: false, error: "未登录" }, { status: 401 })
    }

    await updateAuctionStatuses()

    const wallet = user.wallet_address?.trim() || null

    // settlements.winner_address 可能因为未执行过 update_schema 而缺列
    const hasWinnerAddressColumn = (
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

    const sql = hasWinnerAddressColumn
      ? `
        SELECT DISTINCT
          a.*,
          u.username as auctioneer_username,
          COALESCE(s.settled_at, a.updated_at) as sort_time
        FROM settlements s
        INNER JOIN auctions a ON s.auction_id = a.id
        LEFT JOIN users u ON a.auctioneer_id = u.id
        WHERE (
          s.winner_id = ?
          OR (
            ? IS NOT NULL
            AND s.winner_address IS NOT NULL
            AND LOWER(s.winner_address) = LOWER(?)
          )
        )
        ORDER BY sort_time DESC
      `
      : `
        SELECT DISTINCT
          a.*,
          u.username as auctioneer_username,
          COALESCE(s.settled_at, a.updated_at) as sort_time
        FROM settlements s
        INNER JOIN auctions a ON s.auction_id = a.id
        LEFT JOIN users u ON a.auctioneer_id = u.id
        WHERE s.winner_id = ?
        ORDER BY sort_time DESC
      `

    const params = hasWinnerAddressColumn ? [user.id, wallet, wallet] : [user.id]
    const auctions = await query<AuctionWithUser[]>(sql, params)

    return NextResponse.json({ success: true, data: auctions })
  } catch (error) {
    console.error("won-auctions:", error)
    return NextResponse.json(
      { success: false, error: "获取我的拍品失败" },
      { status: 500 },
    )
  }
}
