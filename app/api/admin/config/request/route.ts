import { NextResponse } from "next/server"
import { cookies } from "next/headers"
import { query } from "@/lib/db"
import { getUserByToken } from "@/lib/auth-store"

/** 与 admin/config 共享的 DDL，保证配置变更请求表存在 */
async function ensureTables() {
  await query(
    `CREATE TABLE IF NOT EXISTS platform_config (
      id INT PRIMARY KEY DEFAULT 1,
      fee_rate DECIMAL(5,4) NOT NULL DEFAULT 0.0200,
      default_deposit_rate DECIMAL(5,4) NOT NULL DEFAULT 0.1000,
      default_bid_hours INT NOT NULL DEFAULT 72,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      updated_by INT NULL
    )`
  )
  await query(
    `INSERT INTO platform_config (id) SELECT 1 WHERE NOT EXISTS (SELECT 1 FROM platform_config WHERE id = 1)`
  )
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

/** POST：管理员发起平台参数变更请求（多签/延迟生效） */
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
    const { fee_rate, default_deposit_rate, default_bid_hours, delay_hours } = body || {}
    const changes: Record<string, any> = {}
    if (typeof fee_rate === "number") changes.fee_rate = fee_rate
    if (typeof default_deposit_rate === "number") changes.default_deposit_rate = default_deposit_rate
    if (typeof default_bid_hours === "number") changes.default_bid_hours = default_bid_hours
    if (Object.keys(changes).length === 0) {
      return NextResponse.json({ success: false, error: "无有效变更" }, { status: 400 })
    }
    const requiresApproval = 1
    const delayHours = typeof delay_hours === "number" && delay_hours > 0 ? Math.min(24 * 30, Math.floor(delay_hours)) : 0
    const result = await query<any>(
      `INSERT INTO config_changes (proposer_id, changes, requires_approval, approvals_required, delay_hours) VALUES (?, ?, ?, ?, ?)`,
      [user.id, JSON.stringify(changes), requiresApproval, 2, delayHours]
    )
    // Use unified logging
    await import("@/lib/logger").then(({ logSystemEvent }) => 
      logSystemEvent("CONFIG", "REQUEST_CHANGE", { request_id: result.insertId, changes }, user.id)
    )
    return NextResponse.json({ success: true, request_id: result.insertId })
  } catch (e: any) {
    return NextResponse.json({ success: false, error: e.message || "提交变更失败" }, { status: 500 })
  }
}
