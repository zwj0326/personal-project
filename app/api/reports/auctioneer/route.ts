import { NextResponse } from "next/server"
import { cookies } from "next/headers"
import { query } from "@/lib/db"
import { getUserByToken } from "@/lib/auth-store"

/**
 * GET：拍卖师/管理员查看经营报表（总量、已结束、已结算、成交额、均价、成交率）；管理员可带 auctioneer_id。
 */
export async function GET(request: Request) {
  try {
    const cookieStore = await cookies()
    const token = cookieStore.get("auth_token")?.value
    if (!token) {
      return NextResponse.json({ success: false, error: "未登录" }, { status: 401 })
    }

    const user = await getUserByToken(token)
    if (!user || (user.role !== "auctioneer" && user.role !== "admin")) {
      return NextResponse.json({ success: false, error: "无权限" }, { status: 403 })
    }

    const { searchParams } = new URL(request.url)
    const requestedAuctioneerId = searchParams.get("auctioneer_id")
    const auctioneerId = user.role === "admin" && requestedAuctioneerId ? requestedAuctioneerId : String(user.id)

    const totalRows = await query<{ count: number }[]>(
      `SELECT COUNT(*) as count FROM auctions WHERE auctioneer_id = ?`,
      [auctioneerId]
    )
    const endedRows = await query<{ count: number }[]>(
      `SELECT COUNT(*) as count 
       FROM auctions 
       WHERE auctioneer_id = ? AND status IN ('ended','settled')`,
      [auctioneerId]
    )
    const settledRows = await query<{ count: number; total_volume: string | null; avg_price: string | null }[]>(
      `SELECT 
         COUNT(DISTINCT s.auction_id) as count,
         SUM(s.winning_bid) as total_volume,
         AVG(s.winning_bid) as avg_price
       FROM settlements s
       JOIN auctions a ON a.id = s.auction_id
       WHERE a.auctioneer_id = ?`,
      [auctioneerId]
    )

    const totalAuctions = Number(totalRows[0]?.count || 0)
    const endedAuctions = Number(endedRows[0]?.count || 0)
    const settledAuctions = Number(settledRows[0]?.count || 0)
    const totalVolume = Number(settledRows[0]?.total_volume || 0)
    const avgPrice = Number(settledRows[0]?.avg_price || 0)
    const clearanceRate = endedAuctions > 0 ? settledAuctions / endedAuctions : 0

    return NextResponse.json({
      success: true,
      data: {
        auctioneerId: Number(auctioneerId),
        totalAuctions,
        endedAuctions,
        settledAuctions,
        clearanceRate: Math.round(clearanceRate * 10000) / 100,
        totalVolume,
        avgPrice,
      },
    })
  } catch (e: any) {
    return NextResponse.json({ success: false, error: e.message || "获取报告失败" }, { status: 500 })
  }
}

