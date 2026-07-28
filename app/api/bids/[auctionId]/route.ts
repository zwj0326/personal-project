import { type NextRequest, NextResponse } from "next/server"
import { query } from "@/lib/db"
import type { BidDB } from "@/lib/db-types"

/**
 * GET：某场拍卖的承诺 + 揭示联合列表（用于出价历史展示）
 */
export async function GET(request: NextRequest, { params }: { params: Promise<{ auctionId: string }> }) {
  try {
    const { auctionId } = await params

    const rows = await query<any[]>(
      `SELECT 
        c.id,
        c.auction_id,
        c.bidder_id,
        u.username as bidder_username,
        c.deposit_amount,
        c.created_at,
        r.bid_amount,
        r.revealed_at,
        r.is_valid
      FROM bid_commitments c
      LEFT JOIN users u ON c.bidder_id = u.id
      LEFT JOIN bid_reveals r ON c.id = r.commitment_id
      WHERE c.auction_id = ?
      ORDER BY c.created_at DESC`,
      [auctionId],
    )

    const bids: BidDB[] = rows.map((row) => ({
      id: row.id,
      auction_id: row.auction_id,
      bidder_id: row.bidder_id,
      bidder_username: row.bidder_username || "Unknown",
      bid_amount: row.bid_amount,
      deposit_amount: row.deposit_amount,
      // 有揭示记录则区分有效/无效；否则仍为已承诺未揭示
      status: row.bid_amount ? (row.is_valid ? "revealed" : "invalid") : "committed",
      created_at: row.created_at,
      revealed_at: row.revealed_at,
    }))

    return NextResponse.json({
      success: true,
      data: bids,
    })
  } catch (error) {
    console.error("[v0] Error fetching bids:", error)
    return NextResponse.json({ success: false, error: "Failed to fetch bids" }, { status: 500 })
  }
}

/**
 * PATCH：兼容旧流程——用 bid_id（实为 commitment_id）回写链上交易哈希（参数名历史原因仍为 tx_status）
 */
export async function PATCH(request: NextRequest, { params }: { params: Promise<{ auctionId: string }> }) {
  try {
    const { auctionId } = await params
    const body = await request.json()
    const { bid_id, tx_status } = body

    if (!bid_id || !tx_status) {
      return NextResponse.json({ success: false, error: "Missing required fields" }, { status: 400 })
    }

    await query("UPDATE bid_commitments SET tx_hash = ? WHERE id = ? AND auction_id = ?", [
      tx_status,
      bid_id,
      auctionId,
    ])

    return NextResponse.json({
      success: true,
      message: "Bid status updated",
    })
  } catch (error) {
    console.error("[v0] Error updating bid status:", error)
    return NextResponse.json({ success: false, error: "Failed to update bid status" }, { status: 500 })
  }
}
