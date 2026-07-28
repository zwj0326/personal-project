
import { type NextRequest, NextResponse } from "next/server"
import { query } from "@/lib/db"
import { cookies } from "next/headers"
import { getUserByToken } from "@/lib/auth-store"
import { ethers } from "ethers"
import deployment from "@/lib/contract-deployment.localhost.json"
import { findUserIdByWalletAddress } from "@/lib/wallet-bindings"

const RPC_URL = process.env.NEXT_PUBLIC_RPC_URL || "http://127.0.0.1:8545"
const DEFAULT_CONTRACT_ADDRESS =
  process.env.NEXT_PUBLIC_AUCTION_ADDRESS || (deployment as any).auctionHouse || ""
const TOKEN_DECIMALS = Number(process.env.NEXT_PUBLIC_TOKEN_DECIMALS || "18")

// 最小 ABI：只读取链上最高出价/出价者，用于兜底写入 settlements
const AUCTION_HOUSE_ABI = [
  "function getAuction(uint256 auctionId) view returns (address seller,string name,string description,uint256 startPrice,uint256 highestBid,address highestBidder,uint64 biddingEnd,uint64 revealEnd,bool ended)",
]

/**
 * GET：当前用户（或管理员指定用户）的出价/揭示/结算相关活动列表；可链上回填缺失的 settlements。
 */
export async function GET(request: NextRequest) {
  const searchParams = request.nextUrl.searchParams
  const requestedUserId = searchParams.get("user_id")

  try {
    const cookieStore = await cookies()
    const token = cookieStore.get("auth_token")?.value
    if (!token) {
      return NextResponse.json({ success: false, error: "未登录" }, { status: 401 })
    }

    const user = await getUserByToken(token)
    if (!user) {
      return NextResponse.json({ success: false, error: "未登录" }, { status: 401 })
    }

    const isAdmin = user.role === "admin"
    const userId = isAdmin && requestedUserId ? requestedUserId : String(user.id)

    if (!isAdmin && requestedUserId && String(requestedUserId) !== String(user.id)) {
      return NextResponse.json({ success: false, error: "无权限" }, { status: 403 })
    }

    // settlements.winner_address 可能因为未执行过 update_schema 而缺列
    const hasWinnerAddressColumn = (
      await query<any[]>(
        `
        SELECT 1
        FROM information_schema.columns
        WHERE table_schema = DATABASE()
          AND table_name = 'settlements'
          AND column_name = 'winner_address'
        LIMIT 1
        `,
      )
    ).length > 0

    // 注意：winnerAddressSelect 只放“表达式”，别名统一在下面的 `as winner_address` 里声明
    const winnerAddressSelect = hasWinnerAddressColumn ? "s.winner_address" : "NULL"

    const sql = `
      SELECT 
        bc.id as commitment_id,
        a.id as auction_id,
        a.title as auction_title,
        a.status as auction_status,
        a.chain_auction_id,
        a.starting_price,
        bc.deposit_amount,
        bc.tx_hash as commit_tx,
        bc.created_at as commit_time,
        br.bid_amount,
        br.tx_hash as reveal_tx,
        br.revealed_at as reveal_time,
        br.is_valid,
        s.winner_id,
        ${winnerAddressSelect} as winner_address,
        s.winning_bid,
        s.tx_hash as settle_tx,
        s.settled_at as settle_time
      FROM bid_commitments bc
      JOIN auctions a ON bc.auction_id = a.id
      LEFT JOIN bid_reveals br ON bc.id = br.commitment_id
      LEFT JOIN settlements s ON a.id = s.auction_id
      WHERE bc.bidder_id = ?
      ORDER BY bc.created_at DESC
    `

    const activities = await query(sql, [userId])

    // 兜底：如果 settlements 缺少赢家信息（winner_id 为空），尝试从链上回填
    // 目的：避免“已获胜但个人中心交易记录/我的拍品不刷新”的情况
    const auctionsToBackfill = new Map<
      number,
      { chain_auction_id: string | number | null; contract_address: string | null }
    >()
    for (const item of activities as any[]) {
      const winnerId = item.winner_id
      const auctionStatus = item.auction_status
      const chainAuctionId = item.chain_auction_id
      if (
        (winnerId === null || winnerId === undefined) &&
        (auctionStatus === "ended" || auctionStatus === "settled") &&
        chainAuctionId != null
      ) {
        auctionsToBackfill.set(Number(item.auction_id), {
          chain_auction_id: chainAuctionId,
          contract_address: null,
        })
      }
    }

    if (auctionsToBackfill.size > 0) {
      try {
        const auctionIds = Array.from(auctionsToBackfill.keys())
        const auctionRows = await query<any[]>(
          `SELECT id, chain_auction_id, contract_address FROM auctions WHERE id IN (${auctionIds.map(() => "?").join(",")})`,
          auctionIds,
        )

        for (const row of auctionRows) {
          const idNum = Number(row.id)
          if (auctionsToBackfill.has(idNum)) {
            const curr = auctionsToBackfill.get(idNum)!
            auctionsToBackfill.set(idNum, {
              ...curr,
              chain_auction_id: row.chain_auction_id,
              contract_address: row.contract_address,
            })
          }
        }

        const provider = new ethers.JsonRpcProvider(RPC_URL)

        // 回填 winner_id / winning_bid /（可选）winner_address
        for (const [auctionId, meta] of auctionsToBackfill.entries()) {
          // 注意：链上拍卖 ID 可能为 0（本地环境常见），不能用 !chainAuctionIdNum 这种 falsy 判断
          const chainAuctionIdNum =
            meta.chain_auction_id == null ? null : Number(meta.chain_auction_id)
          if (chainAuctionIdNum == null || Number.isNaN(chainAuctionIdNum)) continue

          const contractAddress = String(meta.contract_address || DEFAULT_CONTRACT_ADDRESS).trim()
          if (!contractAddress) continue

          const contract = new ethers.Contract(contractAddress, AUCTION_HOUSE_ABI, provider)
          const chainAuction = await contract.getAuction(chainAuctionIdNum)

          const highestBidder = String((chainAuction as any).highestBidder || "")
          const highestBid = (chainAuction as any).highestBid as bigint

          const isZeroWinner = highestBidder.toLowerCase() === ethers.ZeroAddress.toLowerCase()
          const winnerId = !isZeroWinner ? await findUserIdByWalletAddress(highestBidder) : null
          const winningBid =
            highestBid != null && highestBid > 0n
              ? ethers.formatUnits(highestBid, TOKEN_DECIMALS)
              : null
          const winnerAddr = !isZeroWinner ? highestBidder : null

          if (hasWinnerAddressColumn) {
            await query(
              `
              INSERT INTO settlements (auction_id, winner_id, winner_address, winning_bid, tx_hash, settled_at)
              VALUES (?, ?, ?, ?, '', NOW())
              ON DUPLICATE KEY UPDATE
                winner_id = VALUES(winner_id),
                winner_address = VALUES(winner_address),
                winning_bid = VALUES(winning_bid),
                settled_at = VALUES(settled_at)`,
              [auctionId, winnerId, winnerAddr, winningBid],
            )
          } else {
            await query(
              `
              INSERT INTO settlements (auction_id, winner_id, winning_bid, tx_hash, settled_at)
              VALUES (?, ?, ?, '', NOW())
              ON DUPLICATE KEY UPDATE
                winner_id = VALUES(winner_id),
                winning_bid = VALUES(winning_bid),
                settled_at = VALUES(settled_at)`,
              [auctionId, winnerId, winningBid],
            )
          }

          // 回填出赢家后，同步推进拍卖状态，避免前端长期停留在 ended
          await query(
            `UPDATE auctions SET status = 'settled' WHERE id = ? AND status IN ('ended', 'settled')`,
            [auctionId],
          )
        }
      } catch (e) {
        console.error("Backfill settlements failed:", e)
      }
    }

    return NextResponse.json({
      success: true,
      data: await query(sql, [userId]),
    })
  } catch (error) {
    console.error("Failed to fetch user activity:", error)
    return NextResponse.json({ 
      success: false, 
      error: "Failed to fetch user activity" 
    }, { status: 500 })
  }
}
