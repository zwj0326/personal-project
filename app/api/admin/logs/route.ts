import { NextResponse } from "next/server"
import { cookies } from "next/headers"
import { query } from "@/lib/db"
import { getUserByToken } from "@/lib/auth-store"

/** GET：分页查询 system_logs，支持按模块、动作、管理员、时间过滤 */
export async function GET(request: Request) {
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

    const { searchParams } = new URL(request.url)
    const page = Number(searchParams.get("page") || "1")
    const limit = Number(searchParams.get("limit") || "20")
    const offset = (page - 1) * limit

    const module = searchParams.get("module")
    const action = searchParams.get("action")
    const adminId = searchParams.get("admin_id")
    const startDate = searchParams.get("start_date")
    const endDate = searchParams.get("end_date")

    let whereClause = "1=1"
    const params: any[] = []

    if (module) {
      whereClause += " AND module = ?"
      params.push(module)
    }
    if (action) {
      whereClause += " AND action LIKE ?"
      params.push(`%${action}%`)
    }
    if (adminId) {
      whereClause += " AND admin_id = ?"
      params.push(adminId)
    }
    if (startDate) {
      whereClause += " AND created_at >= ?"
      params.push(startDate)
    }
    if (endDate) {
      whereClause += " AND created_at <= ?"
      params.push(endDate)
    }

    // Get total count
    const countRes = await query<any[]>(
      `SELECT COUNT(*) as total FROM system_logs WHERE ${whereClause}`,
      params
    )
    const total = countRes[0]?.total || 0

    // Get logs with admin details
    // We join with users table to get admin username if available
    // Assuming 'users' table has 'id' and 'username'
    const logs = await query<any[]>(
      `SELECT l.*, u.username as admin_name 
       FROM system_logs l 
       LEFT JOIN users u ON l.admin_id = u.id 
       WHERE ${whereClause} 
       ORDER BY l.created_at DESC 
       LIMIT ? OFFSET ?`,
      [...params, limit, offset]
    )

    return NextResponse.json({
      success: true,
      data: {
        logs,
        pagination: {
          page,
          limit,
          total,
          pages: Math.ceil(total / limit)
        }
      }
    })
  } catch (error) {
    console.error("Failed to fetch system logs:", error)
    return NextResponse.json({ success: false, error: "获取日志失败" }, { status: 500 })
  }
}
