/**
 * 真实盲拍系统：与 MySQL 表结构对应的 TypeScript 类型（API 与 lib 共用）。
 */

/** 钱包地址与平台账号的一对一映射（主数据）；users.wallet_address 与之同步便于旧查询 */
export interface WalletBindingDB {
  id: number
  user_id: number
  wallet_address: string
  created_at: Date
  updated_at: Date
}

export interface UserDB {
  id: number
  username: string
  email: string
  wallet_address: string | null
  password_hash: string
  role: "user" | "admin" | "auctioneer"
  is_frozen?: 0 | 1
  frozen_reason?: string | null
  kyc_status?: "none" | "pending" | "approved" | "rejected"
  created_at: Date
  updated_at: Date
}

export interface AuctionDB {
  id: number
  chain_auction_id: number | null
  auctioneer_id: number
  title: string
  description: string | null
  category: string | null
  starting_price: string // DECIMAL as string
  deposit_rate: string // DECIMAL as string (例如 "10.00" 表示 10%)
  min_increment: string // DECIMAL as string
  fee_rate: string // DECIMAL as string
  bid_hours: number
  reveal_hours: number
  /** 若设置，则链上与管理员发布以秒为准（用于短于 1 小时的联调，如 180 = 3 分钟） */
  bid_duration_seconds?: number | null
  reveal_duration_seconds?: number | null
  bid_period_end: Date
  reveal_period_end: Date
  contract_address: string
  ipfs_hash: string | null
  ipfs_proof_cid: string | null
  rule_hash: string | null
  chain_tx_hash: string | null
  review_reason: string | null
  reviewed_by: number | null
  reviewed_at: Date | null
  status: "draft" | "pending" | "rejected" | "bidding" | "revealing" | "ended" | "settled"
  created_at: Date
  updated_at: Date
}

export interface BidCommitmentDB {
  id: number
  auction_id: number
  bidder_id: number
  commitment_hash: string // keccak256(bidAmount + salt)
  deposit_amount: string // DECIMAL as string
  tx_hash: string
  block_number: number
  created_at: Date
}

export interface BidRevealDB {
  id: number
  commitment_id: number
  bid_amount: string // DECIMAL as string
  salt: string
  is_valid: boolean
  tx_hash: string
  revealed_at: Date
}

export interface SettlementDB {
  id: number
  auction_id: number
  winner_id: number | null
  /** 链上 AuctionEnded 的 winner，用于与账号绑定钱包比对（winner_id 可能因未绑定钱包而为空） */
  winner_address: string | null
  winning_bid: string | null // DECIMAL as string
  tx_hash: string
  settled_at: Date
}

// 用于 API 响应的完整拍卖信息（带用户信息）
export interface AuctionWithUser extends AuctionDB {
  auctioneer_username: string
  auctioneer_email?: string
}

// 用于 API 响应的完整出价承诺信息
export interface BidCommitmentWithUser extends BidCommitmentDB {
  bidder_username: string
}

// 用于 API 响应的完整揭示信息
export interface BidRevealWithCommitment extends BidRevealDB {
  auction_id: number
  bidder_id: number
  bidder_username: string
}

export interface BidDB {
  id: number
  auction_id: number
  bidder_id: number
  bidder_username: string
  bid_amount: string | null
  deposit_amount: string
  status: "committed" | "revealed" | "invalid"
  created_at: Date
  revealed_at: Date | null
}
