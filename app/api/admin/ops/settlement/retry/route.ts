import { NextResponse } from "next/server"
import { cookies } from "next/headers"
import { ethers } from "ethers"
import deployment from "@/lib/contract-deployment.localhost.json"
import { query } from "@/lib/db"
import { findUserIdByWalletAddress } from "@/lib/wallet-bindings"
import { getUserByToken } from "@/lib/auth-store"

const RPC_URL = process.env.NEXT_PUBLIC_RPC_URL || "http://127.0.0.1:8545"
const DEFAULT_CONTRACT_ADDRESS = process.env.NEXT_PUBLIC_AUCTION_ADDRESS || (deployment as any).auctionHouse || ""

const TOKEN_DECIMALS = Number(process.env.NEXT_PUBLIC_TOKEN_DECIMALS || "18")

const AUCTION_HOUSE_ABI = [
  "function endAuction(uint256 auctionId)",
  "event AuctionEnded(uint256 indexed auctionId, address indexed winner, uint256 amount)",
]

/**
 * POST：管理员触发链上 endAuction，并立即根据回执写入 settlements（不依赖 chain-listener 延迟）
 */
export async function POST(request: Request) {
  try {
    const cookieStore = await cookies()
    const token = cookieStore.get("auth_token")?.value
    if (!token) {
      return NextResponse.json({ success: false, error: "未登录" }, { status: 401 })
    }

    const admin = await getUserByToken(token)
    if (!admin || admin.role !== "admin") {
      return NextResponse.json({ success: false, error: "无权限" }, { status: 403 })
    }

    const body = await request.json().catch(() => ({}))
    const auctionId = Number(body?.auction_id)
    if (!auctionId || Number.isNaN(auctionId)) {
      return NextResponse.json({ success: false, error: "缺少 auction_id" }, { status: 400 })
    }

    const rows = await query<any[]>(
      `SELECT id, chain_auction_id, contract_address, status, reveal_period_end
       FROM auctions WHERE id = ? LIMIT 1`,
      [auctionId]
    )
    if (rows.length === 0) {
      return NextResponse.json({ success: false, error: "拍卖不存在" }, { status: 404 })
    }

    const auction = rows[0]
    if (auction.chain_auction_id == null) {
      return NextResponse.json({ success: false, error: "该拍卖尚未上链" }, { status: 400 })
    }

    const contractAddress = String(auction.contract_address || DEFAULT_CONTRACT_ADDRESS || "").trim()
    if (!contractAddress) {
      return NextResponse.json({ success: false, error: "合约地址未配置" }, { status: 500 })
    }

    const provider = new ethers.JsonRpcProvider(RPC_URL)
    // 本地节点默认解锁账户 0 用于发送结算交易（生产环境应使用安全配置）
    const signer = await provider.getSigner(0)
    const contract = new ethers.Contract(contractAddress, AUCTION_HOUSE_ABI, signer)

    const tx = await contract.endAuction(BigInt(auction.chain_auction_id))
    const receipt = await tx.wait()
    if (!receipt || receipt.status !== 1) {
      return NextResponse.json({ success: false, error: "链上结算交易未成功（已回滚）" }, { status: 500 })
    }

    // 从回执解析 AuctionEnded 事件，立即落库 settlements（否则前端交易记录会滞后，需等待 chain-listener）
    const iface = new ethers.Interface(AUCTION_HOUSE_ABI)
    let parsedWinner: string | null = null
    let parsedAmount: bigint | null = null

    const chainAuctionIdStr = String(auction.chain_auction_id)
    for (const log of receipt.logs) {
      try {
        const parsed = iface.parseLog(log)
        if (parsed?.name !== "AuctionEnded") continue
        const evtAuctionId = String(parsed.args.auctionId?.toString?.() ?? parsed.args[0]?.toString?.() ?? "")
        if (evtAuctionId !== chainAuctionIdStr) continue
        parsedWinner = String(parsed.args.winner)
        parsedAmount = parsed.args.amount as bigint
        break
      } catch {
        // ignore non-matching logs
      }
    }

    if (parsedWinner == null || parsedAmount == null) {
      return NextResponse.json(
        { success: false, error: "无法从交易回执解析 AuctionEnded 事件" },
        { status: 500 },
      )
    }

    const winnerAddress = parsedWinner
    const winnerId =
      winnerAddress && winnerAddress.toLowerCase() !== ethers.ZeroAddress.toLowerCase()
        ? await findUserIdByWalletAddress(winnerAddress)
        : null

    const winningBid =
      parsedAmount > BigInt(0) ? ethers.formatUnits(parsedAmount, TOKEN_DECIMALS) : null

    await import("@/lib/logger").then(({ logSystemEvent }) =>
      logSystemEvent(
        "OPS",
        "RETRY_SETTLEMENT",
        { auction_id: auctionId, chain_auction_id: auction.chain_auction_id, tx_hash: tx.hash, winner_address: winnerAddress, winning_bid: winningBid },
        admin.id,
      )
    )

    // 写入 settlements + 更新 auctions.status = 'settled'
    await query(
      `INSERT INTO settlements (auction_id, winner_id, winner_address, winning_bid, tx_hash, settled_at)
       VALUES (?, ?, ?, ?, ?, NOW())
       ON DUPLICATE KEY UPDATE
         winner_id = VALUES(winner_id),
         winner_address = VALUES(winner_address),
         winning_bid = VALUES(winning_bid),
         tx_hash = VALUES(tx_hash),
         settled_at = VALUES(settled_at)`,
      [auctionId, winnerId, winnerAddress, winningBid, tx.hash],
    )

    await query(`UPDATE auctions SET status = 'settled' WHERE id = ?`, [auctionId])

    return NextResponse.json({
      success: true,
      data: { tx_hash: tx.hash, winner_id: winnerId, winning_bid: winningBid },
    })
  } catch (e: any) {
    return NextResponse.json({ success: false, error: e.message || "结算重试失败" }, { status: 500 })
  }
}

