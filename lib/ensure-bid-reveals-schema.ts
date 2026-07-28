import { query } from "@/lib/db"

let ensuredSaltWidth = false

/**
 * bytes32 盐值标准格式为 0x + 64 位 hex（共 66 字符）。
 * 旧库常见误用 VARCHAR(64)，会导致 ER_DATA_TOO_LONG。
 */
export async function ensureBidRevealsSaltColumnWidth(): Promise<void> {
  if (ensuredSaltWidth) return
  try {
    await query(`ALTER TABLE bid_reveals MODIFY COLUMN salt VARCHAR(128) NOT NULL`)
  } catch (e: unknown) {
    const err = e as { errno?: number; message?: string }
    console.warn("[schema] bid_reveals.salt widen skipped/failed:", err?.message || e)
  }
  ensuredSaltWidth = true
}
