import { query } from "@/lib/db"

let ensured = false

/** 为「短于 1 小时」的测试拍期增加秒数字段；失败时仅在有 Duplicate column 时忽略 */
export async function ensureAuctionDurationSecondColumns(): Promise<void> {
  if (ensured) return
  const ddls = [
    "ALTER TABLE auctions ADD COLUMN bid_duration_seconds INT NULL",
    "ALTER TABLE auctions ADD COLUMN reveal_duration_seconds INT NULL",
  ]
  for (const ddl of ddls) {
    try {
      await query(ddl)
    } catch (e: unknown) {
      const err = e as { errno?: number; code?: string; message?: string }
      if (err.errno === 1060 || String(err.code) === "ER_DUP_FIELDNAME") continue
      if (String(err.message || "").includes("Duplicate column name")) continue
      throw e
    }
  }
  ensured = true // 跳过后续请求的 ALTER
}
