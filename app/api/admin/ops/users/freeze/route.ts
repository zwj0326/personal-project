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

/** POST：冻结指定用户账号（需原因，不可冻结自己） */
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
    const reason = String(body?.reason || "").trim()

    if (!userId || Number.isNaN(userId)) {
      return NextResponse.json({ success: false, error: "缺少 user_id" }, { status: 400 })
    }
    if (!reason) {
      return NextResponse.json({ success: false, error: "请填写冻结原因" }, { status: 400 })
    }
    if (userId === admin.id) {
      return NextResponse.json({ success: false, error: "不能冻结自己" }, { status: 400 })
    }

    const rows = await query<any[]>("SELECT id, username FROM users WHERE id = ? LIMIT 1", [userId])
    if (rows.length === 0) {
      return NextResponse.json({ success: false, error: "用户不存在" }, { status: 404 })
    }

    await query(`UPDATE users SET is_frozen = 1, frozen_reason = ? WHERE id = ?`, [reason, userId])

    await query(
      `INSERT INTO notifications (user_id, type, title, content, link, created_at)
       VALUES (?, ?, ?, ?, ?, NOW())`,
      [userId, "account_frozen", "账户已冻结", `您的账户已被冻结：${reason}`, "/profile"]
    ).catch(() => null)

    await import("@/lib/logger").then(({ logSystemEvent }) =>
      logSystemEvent("OPS", "FREEZE_USER", { user_id: userId, reason }, admin.id)
    )

    return NextResponse.json({ success: true })
  } catch (e: any) {
    return NextResponse.json({ success: false, error: e.message || "冻结失败" }, { status: 500 })
  }
}

