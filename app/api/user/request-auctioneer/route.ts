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

/** 从 Cookie 解析已登录用户，失败返回错误文案与 HTTP 状态 */
async function getAuthedUser() {
  const cookieStore = await cookies()
  const token = cookieStore.get("auth_token")?.value
  if (!token) return { user: null as any, error: "未登录", status: 401 }
  const user = await getUserByToken(token)
  if (!user) return { user: null as any, error: "无效的用户", status: 401 }
  return { user, error: null as any, status: 200 }
}

/** GET：最近一次拍卖师申请；POST：普通用户提交成为拍卖师申请 */
export async function GET() {
  try {
    await ensureTables()
    const { user, error, status } = await getAuthedUser()
    if (!user) {
      return NextResponse.json({ success: false, error }, { status })
    }

    const rows = await query<any[]>(
      "SELECT id, status, review_reason, reviewed_by, reviewed_at, created_at, updated_at FROM auctioneer_requests WHERE user_id = ? ORDER BY created_at DESC LIMIT 1",
      [user.id]
    )

    return NextResponse.json({ success: true, data: rows[0] || null })
  } catch (e: any) {
    return NextResponse.json(
      { success: false, error: e.message || "获取申请状态失败" },
      { status: 500 }
    )
  }
}

export async function POST(request: Request) {
  try {
    await ensureTables()
    const { user, error, status } = await getAuthedUser()
    if (!user) {
      return NextResponse.json({ success: false, error }, { status })
    }

    if (user.role !== "user") {
      return NextResponse.json(
        { success: false, error: "您已经是拍卖师或管理员" },
        { status: 400 }
      )
    }

    const pending = await query<any[]>(
      "SELECT id FROM auctioneer_requests WHERE user_id = ? AND status = 'pending' LIMIT 1",
      [user.id]
    )
    if (pending.length > 0) {
      return NextResponse.json({ success: true, data: { status: "pending" } })
    }

    await query("INSERT INTO auctioneer_requests (user_id, status, created_at) VALUES (?, 'pending', NOW())", [
      user.id,
    ])

    return NextResponse.json({ success: true, data: { status: "pending" } })
  } catch (e: any) {
    return NextResponse.json(
      { success: false, error: e.message || "申请失败" },
      { status: 500 }
    )
  }
}
