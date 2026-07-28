import { NextResponse } from "next/server"
import { cookies } from "next/headers"
import { query } from "@/lib/db"
import { getUserByToken } from "@/lib/auth-store"

async function ensureTables() {
  await query(
    `CREATE TABLE IF NOT EXISTS auctioneer_requests (
      id INT AUTO_INCREMENT PRIMARY KEY,
      user_id INT NOT NULL,
      status ENUM('pending','approved','rejected') NOT NULL DEFAULT 'pending',
      review_reason TEXT NULL,
      reviewed_by INT NULL,
      reviewed_at DATETIME NULL,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      INDEX idx_user (user_id),
      INDEX idx_status (status),
      INDEX idx_created_at (created_at)
    )`
  )
}

/** GET：管理员查看拍卖师申请列表（分页、状态、搜索） */
export async function GET(request: Request) {
  try {
    await ensureTables()

    const cookieStore = await cookies()
    const token = cookieStore.get("auth_token")?.value
    if (!token) {
      return NextResponse.json({ success: false, error: "未登录" }, { status: 401 })
    }
    const admin = await getUserByToken(token)
    if (!admin || admin.role !== "admin") {
      return NextResponse.json({ success: false, error: "无权限" }, { status: 403 })
    }

    const { searchParams } = new URL(request.url)
    const page = Math.max(1, Number(searchParams.get("page") || "1"))
    const limit = Math.min(50, Math.max(1, Number(searchParams.get("limit") || "20")))
    const status = (searchParams.get("status") || "pending").trim()
    const search = (searchParams.get("search") || "").trim()

    const where: string[] = []
    const params: any[] = []
    if (status && status !== "all") {
      where.push("r.status = ?")
      params.push(status)
    }
    if (search) {
      where.push("(u.username LIKE ? OR u.email LIKE ?)")
      params.push(`%${search}%`, `%${search}%`)
    }
    const whereSql = where.length ? `WHERE ${where.join(" AND ")}` : ""

    const countRows = await query<any[]>(
      `SELECT COUNT(*) as cnt
       FROM auctioneer_requests r
       LEFT JOIN users u ON u.id = r.user_id
       ${whereSql}`,
      params
    )
    const total = Number(countRows?.[0]?.cnt || 0)
    const pages = Math.max(1, Math.ceil(total / limit))
    const offset = (page - 1) * limit

    const rows = await query<any[]>(
      `SELECT 
         r.*,
         u.username,
         u.email,
         u.wallet_address,
         u.role as user_role
       FROM auctioneer_requests r
       LEFT JOIN users u ON u.id = r.user_id
       ${whereSql}
       ORDER BY r.created_at DESC
       LIMIT ? OFFSET ?`,
      [...params, limit, offset]
    )

    return NextResponse.json({
      success: true,
      data: {
        items: rows,
        pagination: { page, limit, total, pages },
      },
    })
  } catch (e: any) {
    return NextResponse.json({ success: false, error: e.message || "加载失败" }, { status: 500 })
  }
}

