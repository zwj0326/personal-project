import { query } from "./db"

/** 懒创建 system_logs 表，供管理端审计与排错 */
const ensureTable = async () => {
  try {
    await query(`
      CREATE TABLE IF NOT EXISTS system_logs (
        id INT AUTO_INCREMENT PRIMARY KEY,
        admin_id INT NULL,
        module VARCHAR(32) NOT NULL,
        action VARCHAR(64) NOT NULL,
        details JSON,
        ip_address VARCHAR(45),
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        INDEX idx_created_at (created_at),
        INDEX idx_module (module),
        INDEX idx_action (action),
        INDEX idx_admin_id (admin_id)
      )
    `)
  } catch (e) {
    console.error("Failed to ensure system_logs table:", e)
  }
}

/** 写入一条结构化操作日志（模块/动作/JSON 详情/可选管理员与 IP） */
export async function logSystemEvent(
  module: string,
  action: string,
  details: any,
  adminId?: number,
  ipAddress?: string
) {
  try {
    await ensureTable()
    await query(
      "INSERT INTO system_logs (module, action, details, admin_id, ip_address) VALUES (?, ?, ?, ?, ?)",
      [module, action, JSON.stringify(details), adminId || null, ipAddress || null]
    )
  } catch (error) {
    console.error("Failed to log system event:", error)
  }
}
