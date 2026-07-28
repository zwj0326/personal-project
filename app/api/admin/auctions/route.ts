import { type NextRequest, NextResponse } from "next/server"
import { cookies } from "next/headers"
import { query } from "@/lib/db"
import { getUserByToken } from "@/lib/auth-store"

/** GET：管理员查看拍卖审核队列（状态、标题/描述/用户搜索） */
export async function GET(request: NextRequest) {
  try {
    const cookieStore = await cookies()
    const token = cookieStore.get("auth_token")?.value
    if (!token) {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 })
    }

    const user = await getUserByToken(token)
    if (!user || user.role !== "admin") {
      return NextResponse.json({ success: false, error: "Forbidden" }, { status: 403 })
    }

    const searchParams = request.nextUrl.searchParams
    const status = searchParams.get("status")
    const search = searchParams.get("search")

    let sql = `
      SELECT 
        a.*,
        u.username as auctioneer_username,
        u.email as auctioneer_email
      FROM auctions a
      LEFT JOIN users u ON a.auctioneer_id = u.id
      WHERE 1=1
    `
    const params: any[] = []

    if (status && status !== "all") {
      sql += " AND a.status = ?"
      params.push(status)
    }

    if (search) {
      sql += " AND (a.title LIKE ? OR a.description LIKE ? OR u.username LIKE ? OR u.email LIKE ?)"
      params.push(`%${search}%`, `%${search}%`, `%${search}%`, `%${search}%`)
    }

    sql += " ORDER BY a.created_at DESC"

    const data = await query<any[]>(sql, params)
    return NextResponse.json({ success: true, data })
  } catch (e: any) {
    return NextResponse.json({ success: false, error: e.message || "获取审核队列失败" }, { status: 500 })
  }
}

