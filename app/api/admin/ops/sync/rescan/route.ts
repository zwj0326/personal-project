import { NextResponse } from "next/server"
import { cookies } from "next/headers"
import deployment from "@/lib/contract-deployment.localhost.json"
import { query } from "@/lib/db"
import { getUserByToken } from "@/lib/auth-store"

const DEFAULT_CONTRACT_ADDRESS = process.env.NEXT_PUBLIC_AUCTION_ADDRESS || (deployment as any).auctionHouse || ""

/** 确保 chain_sync_state 表存在，供 chain-listener 记录扫描进度 */
async function ensureTables() {
  await query(
    `CREATE TABLE IF NOT EXISTS chain_sync_state (
      id INT AUTO_INCREMENT PRIMARY KEY,
      contract_address VARCHAR(42) NOT NULL,
      last_block BIGINT NOT NULL DEFAULT 0,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      UNIQUE KEY uniq_contract (contract_address)
    )`
  )
}

/**
 * POST：将某合约的「已处理区块」回拨到 from_block-1，触发下游监听从指定高度重新扫事件
 */
export async function POST(request: Request) {
  try {
    await ensureTables()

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
    const contractAddress = String(body?.contract_address || DEFAULT_CONTRACT_ADDRESS || "").trim()
    const fromBlock = Number(body?.from_block)

    if (!contractAddress) {
      return NextResponse.json({ success: false, error: "缺少 contract_address" }, { status: 400 })
    }
    if (!fromBlock || Number.isNaN(fromBlock) || fromBlock < 0) {
      return NextResponse.json({ success: false, error: "缺少 from_block" }, { status: 400 })
    }

    // listener 通常从 last_block+1 开始扫，因此存 from_block-1 表示下次从 from_block 扫起
    const lastBlock = Math.max(0, fromBlock - 1)
    await query(
      `INSERT INTO chain_sync_state (contract_address, last_block)
       VALUES (?, ?)
       ON DUPLICATE KEY UPDATE last_block = VALUES(last_block)`,
      [contractAddress, String(lastBlock)]
    )

    await import("@/lib/logger").then(({ logSystemEvent }) =>
      logSystemEvent("OPS", "RESCAN_SYNC", { contract_address: contractAddress, from_block: fromBlock }, admin.id)
    )

    return NextResponse.json({ success: true, data: { contract_address: contractAddress, from_block: fromBlock } })
  } catch (e: any) {
    return NextResponse.json({ success: false, error: e.message || "重同步触发失败" }, { status: 500 })
  }
}

