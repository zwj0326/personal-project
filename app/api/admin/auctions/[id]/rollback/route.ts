import { type NextRequest, NextResponse } from "next/server"
import { cookies } from "next/headers"
import { query } from "@/lib/db"
import { getUserByToken } from "@/lib/auth-store"

// 回退拍卖到“未审核（pending）”，用于修复发布失败留下的脏数据（例如有 chain_tx_hash 但链上 ID 未正确落库等）
export async function POST(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params
    const auctionId = Number(id)
    if (!auctionId || Number.isNaN(auctionId)) {
      return NextResponse.json({ success: false, error: "Invalid id" }, { status: 400 })
    }

    const cookieStore = await cookies()
    const token = cookieStore.get("auth_token")?.value
    if (!token) {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 })
    }

    const admin = await getUserByToken(token)
    if (!admin || admin.role !== "admin") {
      return NextResponse.json({ success: false, error: "Forbidden" }, { status: 403 })
    }

    const rows = await query<any[]>(
      `SELECT id, title, status, auctioneer_id, chain_auction_id, chain_tx_hash
       FROM auctions WHERE id = ?`,
      [auctionId],
    )
    if (rows.length === 0) {
      return NextResponse.json({ success: false, error: "拍卖不存在" }, { status: 404 })
    }

    const auction = rows[0]

    // 回退后通常会重新上链发布，旧的出价/揭示/结算记录若保留会导致「交易记录」重复与 key 冲突
    await query(
      `DELETE br FROM bid_reveals br
       INNER JOIN bid_commitments bc ON br.commitment_id = bc.id
       WHERE bc.auction_id = ?`,
      [auctionId],
    )
    await query(`DELETE FROM bid_commitments WHERE auction_id = ?`, [auctionId])
    await query(`DELETE FROM settlements WHERE auction_id = ?`, [auctionId])

    await query(
      `UPDATE auctions SET
         status = 'pending',
         chain_auction_id = NULL,
         chain_tx_hash = NULL,
         bid_period_end = NULL,
         reveal_period_end = NULL,
         reviewed_by = NULL,
         reviewed_at = NULL,
         review_reason = NULL
       WHERE id = ?`,
      [auctionId],
    )

    await import("@/lib/logger").then(({ logSystemEvent }) =>
      logSystemEvent(
        "AUCTION",
        "ROLLBACK_REVIEW",
        { auction_id: auctionId, prev_status: auction.status, prev_chain_auction_id: auction.chain_auction_id, prev_tx: auction.chain_tx_hash },
        admin.id,
      ),
    )

    return NextResponse.json({ success: true })
  } catch (e: any) {
    return NextResponse.json({ success: false, error: e.message || "回退失败" }, { status: 500 })
  }
}

