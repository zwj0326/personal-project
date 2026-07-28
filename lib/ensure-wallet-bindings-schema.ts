import { query } from "@/lib/db"

let ensured = false

/**
 * 登录/鉴权会 JOIN wallet_bindings；若未执行过 update_schema.cjs，表不存在会导致无法登录。
 * 首次需要时自动建表（与 update_schema.cjs 中 DDL 一致）。
 */
export async function ensureWalletBindingsTable(): Promise<void> {
  if (ensured) return
  try {
    await query(`
      CREATE TABLE IF NOT EXISTS wallet_bindings (
        id INT AUTO_INCREMENT PRIMARY KEY,
        user_id INT NOT NULL,
        wallet_address VARCHAR(42) NOT NULL,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        UNIQUE KEY uniq_wallet_bindings_user (user_id),
        UNIQUE KEY uniq_wallet_bindings_address (wallet_address)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
    `)
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e)
    console.error("[schema] wallet_bindings create failed:", msg)
    throw e
  }
  ensured = true
}
