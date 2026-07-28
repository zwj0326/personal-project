import { NextResponse } from "next/server"
import { cookies } from "next/headers"
import { query } from "@/lib/db"
import { getUserByToken } from "@/lib/auth-store"

/** 平台配置、变更审批与日志相关表 */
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

/** GET：返回当前平台配置并尝试执行已到期的已批准变更；POST 另见 request/approve 路由 */
export async function GET() {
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

    const due = await query<any[]>(
      `SELECT * FROM config_changes
       WHERE status = 'approved' AND executed = 0 AND effective_at IS NOT NULL AND effective_at <= NOW()
       ORDER BY effective_at ASC`
    )

    for (const req of due) {
      const approvals = await query<any[]>("SELECT COUNT(*) as c FROM config_approvals WHERE request_id = ?", [req.id])
      const count = Number(approvals[0]?.c || 0)
      if (count < Number(req.approvals_required)) continue

      let changes = req.changes || {}
      if (typeof changes === "string") {
        try {
          changes = JSON.parse(changes)
        } catch {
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
        params.push(user.id)
        await query(`UPDATE platform_config SET ${sets.join(", ")}, updated_by = ? WHERE id = 1`, params)
      }
      await query("UPDATE config_changes SET status = 'effective', executed = 1, executed_at = NOW() WHERE id = ?", [req.id])
      await import("@/lib/logger").then(({ logSystemEvent }) =>
        logSystemEvent("CONFIG", "EXECUTE_CHANGE", { request_id: req.id, changes }, user.id)
      )
    }

    const current = await query<any[]>("SELECT * FROM platform_config WHERE id = 1")
    const pending = await query<any[]>(
      `SELECT 
         c.*,
         (SELECT COUNT(*) FROM config_approvals a WHERE a.request_id = c.id) as approvals_count,
         (SELECT COUNT(*) FROM config_approvals a WHERE a.request_id = c.id AND a.approver_id = ?) as approved_by_me
       FROM config_changes c
       WHERE c.status = 'pending'
       ORDER BY c.created_at DESC`,
      [user.id]
    )
    const scheduled = await query<any[]>(
      `SELECT 
         c.*,
         (SELECT COUNT(*) FROM config_approvals a WHERE a.request_id = c.id) as approvals_count,
         (SELECT COUNT(*) FROM config_approvals a WHERE a.request_id = c.id AND a.approver_id = ?) as approved_by_me
       FROM config_changes c
       WHERE c.status = 'approved' AND c.executed = 0 AND c.effective_at IS NOT NULL
       ORDER BY c.effective_at ASC`,
      [user.id]
    )
    return NextResponse.json({
      success: true,
      data: {
        config: current[0] || null,
        pendingRequests: pending,
        scheduledRequests: scheduled,
      },
    })
  } catch (e: any) {
    return NextResponse.json({ success: false, error: e.message || "获取配置失败" }, { status: 500 })
  }
}
