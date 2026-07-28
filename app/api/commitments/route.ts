import { type NextRequest, NextResponse } from "next/server"
import { cookies } from "next/headers"
import { query } from "@/lib/db"
import { getUserByToken } from "@/lib/auth-store"
import { jsonWalletNotBound, userHasBoundWallet } from "@/lib/require-bound-wallet"
import type { BidCommitmentDB } from "@/lib/db-types"

/** POST：链下持久化盲拍承诺（须已登录且已绑定钱包，且拍卖处于 bidding） */
export async function POST(request: NextRequest) {
  try {
    const cookieStore = await cookies()
    const token = cookieStore.get("auth_token")?.value

    if (!token) {
      return NextResponse.json({ 
        success: false, 
        error: "未登录" 
      }, { status: 401 })
    }

    const user = await getUserByToken(token)
    if (!user) {
      return NextResponse.json({ 
        success: false, 
        error: "会话已过期" 
      }, { status: 401 })
    }

    if (!userHasBoundWallet(user)) {
      return jsonWalletNotBound()
    }

    const body = await request.json()
    // 与链上 commitBid 对应：承诺哈希、押金额、交易哈希与区块号用于审计与展示
    const { auction_id, commitment_hash, deposit_amount, tx_hash, block_number } = body

    if (!auction_id || !commitment_hash || !deposit_amount || !tx_hash || block_number === undefined || block_number === null) {
      return NextResponse.json({ 
        success: false, 
        error: "缺少必填字段" 
      }, { status: 400 })
    }

    // 检查拍卖是否处于竞价期
    const auctions = await query<any[]>(
      "SELECT status FROM auctions WHERE id = ?",
      [auction_id]
    )

    if (auctions.length === 0) {
      return NextResponse.json({ 
        success: false, 
        error: "拍卖不存在" 
      }, { status: 404 })
    }

    if (auctions[0].status !== "bidding") {
      return NextResponse.json({ 
        success: false, 
        error: "拍卖不在竞价期" 
      }, { status: 400 })
    }

    // 同一投标者可多次提交新承诺：仅保留最后一次（删除未揭示的历史承诺记录）
    // 说明：链上押金退还由合约逻辑处理；这里仅保证数据库视图“最后一次”为准。
    await query(
      `DELETE c
       FROM bid_commitments c
       LEFT JOIN bid_reveals r ON r.commitment_id = c.id
       WHERE c.auction_id = ? AND c.bidder_id = ? AND r.id IS NULL`,
      [auction_id, user.id]
    )

    // 插入出价承诺
    const result = await query<any>(
      `INSERT INTO bid_commitments 
       (auction_id, bidder_id, commitment_hash, deposit_amount, tx_hash, block_number) 
       VALUES (?, ?, ?, ?, ?, ?)`,
      [auction_id, user.id, commitment_hash, deposit_amount, tx_hash, block_number]
    )

    return NextResponse.json({
      success: true,
      data: { id: result.insertId },
    })
  } catch (error) {
    console.error("[v0] 提交出价承诺失败:", error)
    return NextResponse.json({ 
      success: false, 
      error: "提交出价承诺失败" 
    }, { status: 500 })
  }
}

/** GET：按 auction_id 列出该场拍卖的出价承诺（含出价者用户名） */
export async function GET(request: NextRequest) {
  try {
    const searchParams = request.nextUrl.searchParams
    const auction_id = searchParams.get("auction_id")

    if (!auction_id) {
      return NextResponse.json({ 
        success: false, 
        error: "缺少 auction_id 参数" 
      }, { status: 400 })
    }

    const commitments = await query<BidCommitmentDB[]>(
      `SELECT 
        bc.*,
        u.username as bidder_username
      FROM bid_commitments bc
      LEFT JOIN users u ON bc.bidder_id = u.id
      WHERE bc.auction_id = ?
      ORDER BY bc.created_at DESC`,
      [auction_id]
    )

    return NextResponse.json({
      success: true,
      data: commitments,
    })
  } catch (error) {
    console.error("[v0] 获取出价承诺失败:", error)
    return NextResponse.json({ 
      success: false, 
      error: "获取出价承诺失败" 
    }, { status: 500 })
  }
}
