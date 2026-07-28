import { NextResponse } from "next/server"
import { cookies } from "next/headers"
import { query } from "@/lib/db"
import { getUserByToken } from "@/lib/auth-store"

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
    `CREATE TABLE IF NOT EXISTS config_approvals (
      id INT AUTO_INCREMENT PRIMARY KEY,
      request_id INT NOT NULL,
      approver_id INT NOT NULL,
      approved_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      UNIQUE KEY uniq_request_approver (request_id, approver_id)
    )`
  )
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

/** 审批数达标且（可选）已过延迟时间则落库 platform_config */
async function executeIfReady(requestId: number, adminId: number) {
  const rows = await query<any[]>("SELECT * FROM config_changes WHERE id = ?", [requestId])
  const req = rows[0]
  if (!req || req.status !== "pending") return { executed: false }
  const approvals = await query<any[]>("SELECT COUNT(*) as c FROM config_approvals WHERE request_id = ?", [requestId])
  const count = Number(approvals[0]?.c || 0)
  if (count < Number(req.approvals_required)) return { executed: false }
  
  const delayHours = Number(req.delay_hours || 0)
  if (delayHours > 0) {
    await query(
      `UPDATE config_changes
       SET status = 'approved',
           effective_at = DATE_ADD(NOW(), INTERVAL ? HOUR)
       WHERE id = ?`,
      [Math.min(24 * 30, Math.floor(delayHours)), requestId]
    )
    return { executed: false }
  }

  let changes = req.changes || {}
  if (typeof changes === 'string') {
    try {
      changes = JSON.parse(changes)
    } catch (e) {
      console.error("Failed to parse changes JSON:", e)
      changes = {}
    }
  }

  const sets: string[] = []
  const params: any[] = []
  if (typeof changes.fee_rate === "number") {
    sets.push("fee_rate = ?")
    params.push(changes.fee_rate)
  }
  if (typeof changes.default_deposit_rate === "number") {
    sets.push("default_deposit_rate = ?")
    params.push(changes.default_deposit_rate)
  }
  if (typeof changes.default_bid_hours === "number") {
    sets.push("default_bid_hours = ?")
    params.push(changes.default_bid_hours)
  }
  if (sets.length > 0) {
    params.push(adminId)
    await query(`UPDATE platform_config SET ${sets.join(", ")}, updated_by = ? WHERE id = 1`, params)
  }
  await query(
    "UPDATE config_changes SET status = 'effective', executed = 1, effective_at = NOW(), executed_at = NOW() WHERE id = ?",
    [requestId]
  )
  // Use unified logging
  await import("@/lib/logger").then(({ logSystemEvent }) => 
    logSystemEvent("CONFIG", "EXECUTE_CHANGE", { request_id: requestId, changes }, adminId)
  )
  return { executed: true }
}

/** POST：管理员对变更请求投票/审批，满足条件则执行 */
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
    const reqRows = await query<any[]>("SELECT * FROM config_changes WHERE id = ?", [request_id])
    const req = reqRows[0]
    if (!req || req.status !== "pending") {
      return NextResponse.json({ success: false, error: "请求不存在或状态无效" }, { status: 400 })
    }
    await query("INSERT IGNORE INTO config_approvals (request_id, approver_id) VALUES (?, ?)", [
      request_id,
      user.id,
    ])
    // Use unified logging
    await import("@/lib/logger").then(({ logSystemEvent }) => 
      logSystemEvent("CONFIG", "APPROVE_CHANGE", { request_id }, user.id)
    )
    const result = await executeIfReady(request_id, user.id)
    const reqRows2 = await query<any[]>("SELECT effective_at, status FROM config_changes WHERE id = ?", [request_id])
    const effectiveAt = reqRows2[0]?.effective_at || null
    return NextResponse.json({ success: true, executed: result.executed, effective_at: effectiveAt })
  } catch (e: any) {
    return NextResponse.json({ success: false, error: e.message || "审批失败" }, { status: 500 })
  }
}
