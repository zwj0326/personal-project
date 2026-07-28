import { NextResponse } from "next/server"
import { cookies } from "next/headers"
import { query } from "@/lib/db"
import { getUserByToken } from "@/lib/auth-store"

async function ensureColumns() {
  try {
    await query(`ALTER TABLE users ADD COLUMN is_frozen TINYINT(1) NOT NULL DEFAULT 0 AFTER role`)
  } catch {}
  try {
    await query(`ALTER TABLE users ADD COLUMN frozen_reason TEXT NULL AFTER is_frozen`)
  } catch {}
}

/** POST：解冻用户账号并通知 */
export async function POST(request: Request) {
  try {
    await ensureColumns()

    const cookieStore = await cookies()
    const token = cookieStore.get("auth_token")?.value
    if (!token) {
      return NextResponse.json({ success: false, error: "未登录" }, { status: 401 })
    }
    const admin = await getUserByToken(token)
    if (!admin || admin.role !== "admin") {
      return NextResponse.json({ success: false, error: "无权限" }, { status: 403 })
    }

    const body = await request.json().catch(() => ({}))
    const userId = Number(body?.user_id)
    if (!userId || Number.isNaN(userId)) {
      return NextResponse.json({ success: false, error: "缺少 user_id" }, { status: 400 })
    }

    const rows = await query<any[]>("SELECT id FROM users WHERE id = ? LIMIT 1", [userId])
    if (rows.length === 0) {
      return NextResponse.json({ success: false, error: "用户不存在" }, { status: 404 })
    }

    await query(`UPDATE users SET is_frozen = 0, frozen_reason = NULL WHERE id = ?`, [userId])

    await query(
      `INSERT INTO notifications (user_id, type, title, content, link, created_at)
       VALUES (?, ?, ?, ?, ?, NOW())`,
      [userId, "account_unfrozen", "账户已解冻", "您的账户已恢复正常使用。", "/profile"]
    ).catch(() => null)

    await import("@/lib/logger").then(({ logSystemEvent }) =>
      logSystemEvent("OPS", "UNFREEZE_USER", { user_id: userId }, admin.id)
    )

    return NextResponse.json({ success: true })
  } catch (e: any) {
    return NextResponse.json({ success: false, error: e.message || "解冻失败" }, { status: 500 })
  }
}

