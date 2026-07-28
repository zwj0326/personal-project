/** 早期演示/原型用的拍卖结构（与 lib/db-types 中持久化模型不同） */
export interface Auction {
  id: string
  name: string
  description: string
  imageUrl: string
  startingPrice: string
  currentBid: string
  status: "active" | "ended"
  endTime: Date
  category: string
  creatorAddress: string
  winnerAddress?: string
  bids: Bid[]
}

export interface Bid {
  id: string
  auctionId: string
  bidderAddress: string
  amount: string
  timestamp: Date
  txHash: string
}

export interface AuctionFormData {
  name: string
  description: string
  imageUrl: string
  startingPrice: string
  duration: number
  category: string
}
