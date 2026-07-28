import { NextResponse } from "next/server"
import { query } from "@/lib/db"
import { format } from "date-fns"
import { cookies } from "next/headers"
import { getUserByToken } from "@/lib/auth-store"

/**
 * GET：管理员仪表盘统计（成交额、成交率、活跃用户、品类分布、趋势图；period=day|week|month）
 */
export async function GET(request: Request) {
  const { searchParams } = new URL(request.url)
  const period = searchParams.get("period") || "week" // day, week, month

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

    let startDate = new Date()
    let dateFormat = "yyyy-MM-dd"
    let intervalType: 'hour' | 'day' = 'day'
    
    // Determine start date and interval type
    if (period === "day") {
      // For "Day" view, show "Today" (since midnight)
      startDate.setHours(0, 0, 0, 0)
      intervalType = 'hour'
      dateFormat = "HH:00"
    } else if (period === "week") {
      // Last 7 days
      startDate = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000)
      intervalType = 'day'
    } else if (period === "month") {
      // Last 30 days
      startDate = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000)
      intervalType = 'day'
    } else {
      // Default to week
      startDate = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000)
    }

    // Format start date for MySQL (UTC ISO string generally works if DB is UTC, 
    // but safer to use the ISO string directly for comparison)
    const startDateSql = startDate.toISOString().slice(0, 19).replace('T', ' ')

    // 1. Total Transaction Volume (Platform-wide)
    let totalVolume = 0
    try {
      const volumeResult = await query<{ total_volume: string }[]>(
        `SELECT SUM(winning_bid) as total_volume 
         FROM settlements 
         WHERE settled_at >= ?`,
         [startDateSql]
      )
      totalVolume = Number(volumeResult[0]?.total_volume || 0)
    } catch (e) {
      console.warn("Failed to fetch total volume:", e)
    }

    // 2. Auction Clearance Rate
    // 口径统一：以“揭示期在统计窗口内结束”的拍卖为样本，
    // 成交率 = 其中已结算数量 / 样本总数。
    let clearanceRate = 0
    let activeUsers = 0
    
    try {
      const clearanceBaseResult = await query<{ total: number; settled: number }[]>(
        `SELECT
           COUNT(*) as total,
           SUM(CASE WHEN a.status = 'settled' OR s.auction_id IS NOT NULL THEN 1 ELSE 0 END) as settled
         FROM auctions a
         LEFT JOIN settlements s ON s.auction_id = a.id
         WHERE a.reveal_period_end IS NOT NULL
           AND a.reveal_period_end >= ?`,
        [startDateSql],
      )

      const baseTotal = Number(clearanceBaseResult[0]?.total || 0)
      const baseSettled = Number(clearanceBaseResult[0]?.settled || 0)

      clearanceRate = baseTotal > 0 ? baseSettled / baseTotal : 0

      // 3. Active Users (Unique Bidders)
      const activeUsersResult = await query<{ count: number }[]>(
        `SELECT COUNT(DISTINCT user_id) as count FROM (
           SELECT auctioneer_id as user_id FROM auctions WHERE created_at >= ?
           UNION
           SELECT bidder_id as user_id FROM bid_commitments WHERE created_at >= ?
         ) as active_users`,
         [startDateSql, startDateSql]
      )
      activeUsers = activeUsersResult[0]?.count || 0
    } catch (e) {
      console.warn("Failed to fetch stats:", e)
    }

    // 4. Popular Categories
    let popularCategories: { name: string, value: number }[] = []
    try {
      const categoryResult = await query<{ name: string, value: number }[]>(
        `SELECT category as name, COUNT(*) as value
         FROM auctions
         WHERE created_at >= ?
         GROUP BY category
         ORDER BY value DESC
         LIMIT 5`,
         [startDateSql]
      )
      
      popularCategories = categoryResult.map(item => ({
        name: item.name || "其他",
        value: Number(item.value)
      }))
    } catch (e) {
      console.warn("Failed to fetch popular categories:", e)
      popularCategories = []
    }

    // 5. Trend Data (Volume & Auction Count by Day)
    // Helper to generate date range
    const generateDateRange = (start: Date, end: Date, type: 'hour' | 'day') => {
      const dates = []
      const current = new Date(start)
      // Align current to hour/day start to avoid offset issues
      if (type === 'hour') current.setMinutes(0, 0, 0)
      else current.setHours(0, 0, 0, 0)

      while (current <= end) {
        dates.push(format(current, dateFormat))
        if (type === 'hour') {
          current.setHours(current.getHours() + 1)
        } else {
          current.setDate(current.getDate() + 1)
        }
      }
      return dates
    }

    const now = new Date()
    const rangeDates = generateDateRange(startDate, now, intervalType)

    // Get Raw Data for JS Aggregation (avoids timezone issues with GROUP BY)
    let auctionTrendResult: { created_at: Date }[] = []
    let volumeTrendResult: { settled_at: Date; winning_bid: string }[] = []
    
    try {
      auctionTrendResult = await query<{ created_at: Date }[]>(
          `SELECT created_at FROM auctions WHERE created_at >= ?`,
          [startDateSql]
      )
      
      volumeTrendResult = await query<{ settled_at: Date; winning_bid: string }[]>(
          `SELECT settled_at, winning_bid FROM settlements WHERE settled_at >= ?`,
          [startDateSql]
      )
    } catch (e) {
      console.warn("Failed to fetch trend data:", e)
    }

    // Aggregate data in JS using local timezone (Node.js default)
    const trendMap = new Map<string, { volume: number, auctions: number }>()
    
    // Initialize map
    rangeDates.forEach(date => {
        trendMap.set(date, { volume: 0, auctions: 0 })
    })

    // Fill Auctions
    auctionTrendResult.forEach(row => {
        const dateKey = format(new Date(row.created_at), dateFormat)
        if (trendMap.has(dateKey)) {
            trendMap.get(dateKey)!.auctions += 1
        }
    })

    // Fill Volume
    volumeTrendResult.forEach(row => {
        const dateKey = format(new Date(row.settled_at), dateFormat)
        if (trendMap.has(dateKey)) {
            trendMap.get(dateKey)!.volume += Number(row.winning_bid)
        }
    })

    const trendData = Array.from(trendMap.entries())
        .map(([date, data]) => ({
            date,
            volume: data.volume,
            auctions: data.auctions
        }))
        // Ensure sorted
        .sort((a, b) => a.date.localeCompare(b.date))

    return NextResponse.json({
      success: true,
      data: {
        totalVolume,
        // clearanceRate 为比例值（0~1），这里转成百分数再返回给前端展示
        clearanceRate: Math.round(clearanceRate * 10000) / 100, // e.g. 0.5231 -> 52.31
        activeUsers,
        popularCategories,
        trendData
      }
    })

  } catch (error: any) {
    console.error("Admin stats error:", error)
    return NextResponse.json(
      { 
        success: false, 
        error: error.message || "Failed to fetch admin stats",
        stack: process.env.NODE_ENV === 'development' ? error.stack : undefined
      },
      { status: 500 }
    )
  }
}
