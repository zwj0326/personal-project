/**
 * 合约中 `auctionId = nextAuctionId` 从 0 开始，第一个拍卖的链上 ID 为 0。
 * 不能用 `if (chain_auction_id)`、`id > 0` 判断是否已同步（0 是合法值）。
 */
export function hasSyncedChainAuctionId(value: unknown): boolean {
  if (value === null || value === undefined) return false
  const s = String(value).trim()
  if (s === "") return false
  const n = Number(s)
  if (!Number.isFinite(n) || n < 0) return false
  return Number.isInteger(n)
}
