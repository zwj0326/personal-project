import { query } from "@/lib/db"
import { ensureWalletBindingsTable } from "@/lib/ensure-wallet-bindings-schema"

/**
 * 链上地址 → 平台用户 ID。
 * 优先查 `wallet_bindings`（正式映射表），再回退 `users.wallet_address`（兼容旧数据）。
 */
export async function findUserIdByWalletAddress(walletAddress: string): Promise<number | null> {
  const w = String(walletAddress).trim()
  if (!w) return null

  await ensureWalletBindingsTable()
  const rows = await query<{ user_id: number }[]>(
    `SELECT user_id FROM wallet_bindings WHERE LOWER(wallet_address) = LOWER(?) LIMIT 1`,
    [w],
  )
  if (rows.length > 0) return Number(rows[0].user_id)

  const legacy = await query<{ id: number }[]>(
    `SELECT id FROM users 
     WHERE wallet_address IS NOT NULL AND TRIM(wallet_address) <> '' 
       AND LOWER(wallet_address) = LOWER(?) 
     LIMIT 1`,
    [w],
  )
  return legacy.length > 0 ? Number(legacy[0].id) : null
}

/** 绑定前：该地址是否已被其他账号占用 */
export async function assertWalletAvailableForUser(userId: number, normalizedAddress: string): Promise<void> {
  const owner = await findUserIdByWalletAddress(normalizedAddress)
  if (owner != null && owner !== userId) {
    throw new Error("该钱包已被使用")
  }
}

/** 写入/更新「账号 ↔ 钱包」映射（须已 EIP-55 规范化） */
export async function upsertWalletBinding(userId: number, normalizedAddress: string): Promise<void> {
  await ensureWalletBindingsTable()
  await query(
    `INSERT INTO wallet_bindings (user_id, wallet_address) VALUES (?, ?)
     ON DUPLICATE KEY UPDATE 
       wallet_address = VALUES(wallet_address),
       updated_at = CURRENT_TIMESTAMP`,
    [userId, normalizedAddress],
  )
}
