import { NextResponse } from "next/server"
import { cookies } from "next/headers"
import { ethers } from "ethers"
import deployment from "@/lib/contract-deployment.localhost.json"
import { query } from "@/lib/db"
import { getUserByToken } from "@/lib/auth-store"

const RPC_URL = process.env.RPC_URL || process.env.NEXT_PUBLIC_RPC_URL || "http://127.0.0.1:8545"
const DEFAULT_CONTRACT_ADDRESS = process.env.NEXT_PUBLIC_AUCTION_ADDRESS || (deployment as any).auctionHouse || ""

const AUCTION_HOUSE_ABI = [
  "function getAuction(uint256 auctionId) view returns (address seller,string name,string description,uint256 startPrice,uint256 highestBid,address highestBidder,uint64 biddingEnd,uint64 revealEnd,bool ended)",
  "function adminEndBidding(uint256 auctionId)",
  "function adminEndReveal(uint256 auctionId)",
]

function isHardhatEvmMethodError(e: any) {
  const msg = String(e?.message || "")
  return msg.includes("evm_increaseTime") || msg.includes("evm_mine") || msg.includes("Method not found")
}

function formatMysqlDatetime(d: Date) {
  const pad = (n: number) => String(n).padStart(2, "0")
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`
}

/**
 * POST：开发/演示用——调用链上 adminEndBidding / adminEndReveal，并同步库内阶段结束时间（Hardhat evm 也可用）。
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
    const target = String(body?.target || "")

    if (!auctionId || Number.isNaN(auctionId)) {
      return NextResponse.json({ success: false, error: "缺少 auction_id" }, { status: 400 })
    }
    if (target !== "bidding" && target !== "reveal") {
      return NextResponse.json({ success: false, error: "缺少 target（bidding/reveal）" }, { status: 400 })
    }

    const rows = await query<any[]>(
      `SELECT id, chain_auction_id, contract_address
       FROM auctions WHERE id = ? LIMIT 1`,
      [auctionId],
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
    const clientVersion = await provider.send("web3_clientVersion", []).catch(() => "")
    const signer = await provider.getSigner(0)
    const contract = new ethers.Contract(contractAddress, AUCTION_HOUSE_ABI, signer)
    const readonly = new ethers.Contract(contractAddress, AUCTION_HOUSE_ABI, provider)

    const latest = await provider.getBlock("latest")
    const now = Number(latest?.timestamp || 0)
    if (!now) {
      return NextResponse.json({ success: false, error: "无法读取链上最新区块时间" }, { status: 500 })
    }

    const chainAuctionId = BigInt(auction.chain_auction_id)
    const info = await readonly.getAuction(chainAuctionId)
    const biddingEnd = Number(info?.biddingEnd ?? info?.[6] ?? 0)
    const revealEnd = Number(info?.revealEnd ?? info?.[7] ?? 0)

    const targetTs = target === "bidding" ? biddingEnd : revealEnd
    if (!targetTs) {
      return NextResponse.json({ success: false, error: "无法读取目标阶段截止时间" }, { status: 500 })
    }

    const jump = Math.max(0, targetTs - now + 1)
    if (jump === 0) {
      return NextResponse.json({
        success: true,
        data: { jumped_seconds: 0, now, bidding_end: biddingEnd, reveal_end: revealEnd },
      })
    }

    let txHash: string | null = null

    try {
      await provider.send("evm_increaseTime", [jump])
      await provider.send("evm_mine", [])
    } catch (e: any) {
      if (!isHardhatEvmMethodError(e)) throw e

      // 非 Hardhat：回退到“合约内管理员提前结束”（Geth --dev 也可用）
      const tx = target === "bidding" ? await contract.adminEndBidding(chainAuctionId) : await contract.adminEndReveal(chainAuctionId)
      txHash = String(tx?.hash || "")
      const receipt = await tx.wait()
      if (!receipt || receipt.status !== 1) {
        return NextResponse.json({ success: false, error: "链上提前结束交易未成功（已回滚）" }, { status: 500 })
      }
    }

    const latest2 = await provider.getBlock("latest")
    const now2 = Number(latest2?.timestamp || 0)

    // 读取链上最新截止时间并回写 DB（否则前端倒计时仍显示旧的 bid_period_end/reveal_period_end）
    const info2 = await readonly.getAuction(chainAuctionId)
    const biddingEnd2 = Number(info2?.biddingEnd ?? info2?.[6] ?? 0)
    const revealEnd2 = Number(info2?.revealEnd ?? info2?.[7] ?? 0)
    if (biddingEnd2 > 0 || revealEnd2 > 0) {
      const bidEndTime = biddingEnd2 > 0 ? formatMysqlDatetime(new Date(biddingEnd2 * 1000)) : null
      const revealEndTime = revealEnd2 > 0 ? formatMysqlDatetime(new Date(revealEnd2 * 1000)) : null
      await query(
        `UPDATE auctions
         SET bid_period_end = COALESCE(?, bid_period_end),
             reveal_period_end = COALESCE(?, reveal_period_end)
         WHERE id = ?`,
        [bidEndTime, revealEndTime, auctionId],
      )
    }

    await import("@/lib/logger").then(({ logSystemEvent }) =>
      logSystemEvent(
        "OPS",
        "FAST_FORWARD_TIME",
        { auction_id: auctionId, chain_auction_id: String(auction.chain_auction_id), target, jumped_seconds: jump, now_before: now, now_after: now2, client: clientVersion || null },
        admin.id,
      )
    )

    return NextResponse.json({
      success: true,
      data: { jumped_seconds: jump, now: now2, bidding_end: biddingEnd2 ?? biddingEnd, reveal_end: revealEnd2 ?? revealEnd, tx_hash: txHash },
    })
  } catch (e: any) {
    return NextResponse.json({ success: false, error: e.message || "时间快进失败" }, { status: 500 })
  }
}

