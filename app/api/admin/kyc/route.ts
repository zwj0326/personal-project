import { NextResponse } from "next/server"
import { cookies } from "next/headers"
import { query } from "@/lib/db"
import { getUserByToken } from "@/lib/auth-store"

async function ensureTables() {
  await query(
    `CREATE TABLE IF NOT EXISTS kyc_requests (
      id INT AUTO_INCREMENT PRIMARY KEY,
      user_id INT NOT NULL,
      id_doc_cid VARCHAR(255) NOT NULL,
      selfie_cid VARCHAR(255) NOT NULL,
      asset_source_statement TEXT NULL,
      status ENUM('pending','approved','rejected') NOT NULL DEFAULT 'pending',
      review_reason TEXT NULL,
      reviewed_by INT NULL,
      reviewed_at DATETIME NULL,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      INDEX idx_user (user_id),
      INDEX idx_status (status),
      INDEX idx_created_at (created_at)
    )`
  )
}

/** GET：管理员分页查询 KYC 申请列表（状态、用户搜索） */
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
    const status = (searchParams.get("status") || "pending").toLowerCase()
    const search = (searchParams.get("search") || "").trim()
    const page = Number(searchParams.get("page") || "1")
    const limit = Math.min(50, Math.max(1, Number(searchParams.get("limit") || "20")))
    const offset = (Math.max(1, page) - 1) * limit

    const params: any[] = []
    let whereClause = "1=1"
    if (status !== "all") {
      whereClause += " AND k.status = ?"
      params.push(status)
    }
    if (search) {
      whereClause += " AND (u.username LIKE ? OR u.email LIKE ?)"
      params.push(`%${search}%`, `%${search}%`)
    }

    const countRes = await query<any[]>(
      `SELECT COUNT(*) as total
       FROM kyc_requests k
       JOIN users u ON u.id = k.user_id
       WHERE ${whereClause}`,
      params
    )
    const total = Number(countRes[0]?.total || 0)

    const rows = await query<any[]>(
      `SELECT 
         k.*,
         u.username,
         u.email,
         u.wallet_address
       FROM kyc_requests k
       JOIN users u ON u.id = k.user_id
       WHERE ${whereClause}
       ORDER BY k.created_at DESC
       LIMIT ? OFFSET ?`,
      [...params, limit, offset]
    )

    return NextResponse.json({
      success: true,
      data: {
        items: rows,
        pagination: {
          page: Math.max(1, page),
          limit,
          total,
          pages: Math.ceil(total / limit),
        },
      },
    })
  } catch (e: any) {
    return NextResponse.json({ success: false, error: e.message || "获取KYC列表失败" }, { status: 500 })
  }
}

