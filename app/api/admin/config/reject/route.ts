import { NextResponse } from "next/server"
import { cookies } from "next/headers"
import { query } from "@/lib/db"
import { getUserByToken } from "@/lib/auth-store"

async function ensureTables() {
  await query(
    `CREATE TABLE IF NOT EXISTS config_changes (
      id INT AUTO_INCREMENT PRIMARY KEY,
      proposer_id INT NOT NULL,
      changes JSON NOT NULL,
      requires_approval TINYINT(1) NOT NULL DEFAULT 1,
      approvals_required INT NOT NULL DEFAULT 2,
      delay_hours INT NOT NULL DEFAULT 0,
      effective_at DATETIME NULL,
      status ENUM('pending','approved','rejected','effective') NOT NULL DEFAULT 'pending',
      executed TINYINT(1) NOT NULL DEFAULT 0,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      executed_at DATETIME NULL
    )`
  )
  try {
    await query(`ALTER TABLE config_changes ADD COLUMN delay_hours INT NOT NULL DEFAULT 0`)
  } catch {}
  try {
    await query(`ALTER TABLE config_changes ADD COLUMN effective_at DATETIME NULL`)
  } catch {}
  try {
    await query(`ALTER TABLE config_changes MODIFY COLUMN status ENUM('pending','approved','rejected','effective') NOT NULL DEFAULT 'pending'`)
  } catch {}
  await query(
    `CREATE TABLE IF NOT EXISTS config_logs (
      id INT AUTO_INCREMENT PRIMARY KEY,
      admin_id INT NOT NULL,
      action VARCHAR(32) NOT NULL,
      details JSON NULL,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )`
  )
}

/** POST：驳回待处理的平台配置变更请求 */
export async function POST(request: Request) {
  try {
    await ensureTables()
    const cookieStore = await cookies()
    const token = cookieStore.get("auth_token")?.value
    if (!token) {
      return NextResponse.json({ success: false, error: "未登录" }, { status: 401 })
    }
    const user = await getUserByToken(token)
    if (!user || user.role !== "admin") {
      return NextResponse.json({ success: false, error: "无权限" }, { status: 403 })
    }
    const body = await request.json()
    const { request_id } = body || {}
    if (!request_id) {
      return NextResponse.json({ success: false, error: "缺少请求ID" }, { status: 400 })
    }
    await query(
      "UPDATE config_changes SET status = 'rejected', effective_at = NULL WHERE id = ? AND status IN ('pending','approved') AND executed = 0",
      [request_id]
    )
    // Use unified logging
    await import("@/lib/logger").then(({ logSystemEvent }) => 
      logSystemEvent("CONFIG", "REJECT_CHANGE", { request_id }, user.id)
    )
    return NextResponse.json({ success: true })
  } catch (e: any) {
    return NextResponse.json({ success: false, error: e.message || "驳回失败" }, { status: 500 })
  }
}
