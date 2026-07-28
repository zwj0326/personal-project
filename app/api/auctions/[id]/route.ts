import { type NextRequest, NextResponse } from "next/server"
import { query, updateAuctionStatuses } from "@/lib/db"
import type { AuctionWithUser } from "@/lib/db-types"
import { cookies } from "next/headers"
import { getUserByToken } from "@/lib/auth-store"
import { ethers } from "ethers"
import deployment from "@/lib/contract-deployment.localhost.json"
import auctionHouseArtifact from "@/hardhat/artifacts/hardhat/contracts/AuctionHouse.sol/AuctionHouse.json"
import { hasSyncedChainAuctionId } from "@/lib/chain-auction-id"

// 用于从部署交易回执解析 AuctionCreated，补全缺失的 chain_auction_id 与阶段时间
const RPC_URL = process.env.RPC_URL || process.env.NEXT_PUBLIC_RPC_URL || "http://127.0.0.1:8545"
const DEFAULT_AUCTION_HOUSE =
  process.env.AUCTION_HOUSE_ADDRESS ||
  process.env.NEXT_PUBLIC_AUCTION_ADDRESS ||
  (deployment as any).auctionHouse ||
  ""
const AUCTION_HOUSE_ABI = (auctionHouseArtifact as any).abi as any[]

/**
 * GET：单条拍卖详情（含拍卖者信息）；草稿/待审/驳回仅管理员或标的创建者可见
 */
export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params

    await updateAuctionStatuses()

    const auctions = await query<AuctionWithUser[]>(
      `SELECT 
        a.*,
        u.username as auctioneer_username,
        u.email as auctioneer_email
      FROM auctions a
      LEFT JOIN users u ON a.auctioneer_id = u.id
      WHERE a.id = ?`,
      [id]
    )

    if (auctions.length === 0) {
      return NextResponse.json({ 
        success: false, 
        error: "未找到该拍卖" 
      }, { status: 404 })
    }

    const auction = auctions[0]

    // 仅有链上交易哈希但尚未同步 chain_auction_id 时：拉取回执、解析 AuctionCreated 并回写库（含 id=0 的边界）
    try {
      const chainIdVal = auction.chain_auction_id as any
      const hasChainId = hasSyncedChainAuctionId(chainIdVal)
      const txHash = String((auction as any).chain_tx_hash || "").trim()
      const contractAddr = String((auction as any).contract_address || DEFAULT_AUCTION_HOUSE || "").trim()

      // 不强制要求库中已有 contract_address；有 tx_hash 即可解析事件
      if (!hasChainId && txHash) {
        const provider = new ethers.JsonRpcProvider(RPC_URL)
        const receipt = await provider.getTransactionReceipt(txHash)
        if (receipt) {
          const iface = new ethers.Interface(AUCTION_HOUSE_ABI)
          let parsedId: string | null = null
          let biddingEnd: number | null = null
          let revealEnd: number | null = null

          for (const log of receipt.logs) {
            if (!log?.topics?.length) continue
            try {
              const parsed = iface.parseLog(log)
              if (parsed?.name === "AuctionCreated") {
                parsedId = parsed.args[0].toString()
                biddingEnd = Number(parsed.args[4])
                revealEnd = Number(parsed.args[5])
                break
              }
            } catch {}
          }

          const parsedNum = parsedId != null && parsedId !== "" ? Number(parsedId) : NaN
          if (Number.isFinite(parsedNum) && parsedNum >= 0 && Number.isInteger(parsedNum)) {
            const formatDate = (d: Date) => {
              // 格式化为 MySQL DATETIME 字符串
              const pad = (n: number) => String(n).padStart(2, "0")
              return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(
                d.getMinutes(),
              )}:${pad(d.getSeconds())}`
            }
            const bidEndTime = biddingEnd ? new Date(biddingEnd * 1000) : null
            const revealEndTime = revealEnd ? new Date(revealEnd * 1000) : null

            const shouldUpdateContractAddr = !!contractAddr
            await query(
              `UPDATE auctions
               SET chain_auction_id = ?
               ${shouldUpdateContractAddr ? ", contract_address = COALESCE(NULLIF(contract_address,''), ?)" : ""}
                   ${bidEndTime ? ", bid_period_end = COALESCE(bid_period_end, ?)" : ""}
                   ${revealEndTime ? ", reveal_period_end = COALESCE(reveal_period_end, ?)" : ""}
               WHERE id = ?`,
              [
                parsedNum,
                ...(shouldUpdateContractAddr ? [contractAddr] : []),
                ...(bidEndTime ? [formatDate(bidEndTime)] : []),
                ...(revealEndTime ? [formatDate(revealEndTime)] : []),
                Number(id),
              ],
            )
            ;(auction as any).chain_auction_id = parsedNum
          }
        }
      }
    } catch (e) {
      // 补链失败不影响读详情，仅打日志
      console.warn("[v0] sync chain_auction_id failed:", e)
    }

    const protectedStatuses = ["draft", "pending", "rejected"]
    if (protectedStatuses.includes(auction.status)) {
      const cookieStore = await cookies()
      const token = cookieStore.get("auth_token")?.value
      const currentUser = token ? await getUserByToken(token).catch(() => null) : null

      const isAdmin = currentUser?.role === "admin"
      const isOwner = currentUser?.id === auction.auctioneer_id

      if (!isAdmin && !isOwner) {
        return NextResponse.json({ success: false, error: "未找到该拍卖" }, { status: 404 })
      }
    }

    return NextResponse.json({
      success: true,
      data: auction,
    })
  } catch (error) {
    console.error("[v0] 获取拍卖详情失败:", error)
    return NextResponse.json({ 
      success: false, 
      error: "获取拍卖详情失败" 
    }, { status: 500 })
  }
}
