import { type NextRequest, NextResponse } from "next/server"
import { cookies } from "next/headers"
import { query } from "@/lib/db"
import { getUserByToken } from "@/lib/auth-store"

/**
 * 当前登录用户在指定拍卖下、尚未链下记录揭示的最近一条 bid_commitments.id
 *（用于链上揭示成功后同步 /api/reveals，避免仅依赖 localStorage 或陈旧 bids state）
 */
export async function GET(request: NextRequest) {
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

    const auctionId = request.nextUrl.searchParams.get("auction_id")
    if (!auctionId || Number.isNaN(Number(auctionId))) {
      return NextResponse.json({ success: false, error: "缺少或无效的 auction_id" }, { status: 400 })
    }

    const rows = await query<{ id: number }[]>(
      `SELECT c.id
       FROM bid_commitments c
       LEFT JOIN bid_reveals r ON r.commitment_id = c.id
       WHERE c.auction_id = ? AND c.bidder_id = ? AND r.id IS NULL
       ORDER BY c.created_at DESC
       LIMIT 1`,
      [auctionId, user.id],
    )

    return NextResponse.json({
      success: true,
      data: { commitment_id: rows.length > 0 ? rows[0].id : null },
    })
  } catch (e) {
    console.error("commitment-for-reveal:", e)
    return NextResponse.json({ success: false, error: "查询承诺失败" }, { status: 500 })
  }
}
