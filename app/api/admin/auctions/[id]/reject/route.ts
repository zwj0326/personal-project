import { type NextRequest, NextResponse } from "next/server"
import { cookies } from "next/headers"
import { query } from "@/lib/db"
import { getUserByToken } from "@/lib/auth-store"

/** POST：驳回 pending 状态的拍卖申请并通知创建者 */
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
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

    const body = await request.json().catch(() => ({}))
    const reason = String(body.reason ?? "").trim()
    if (!reason) {
      return NextResponse.json({ success: false, error: "缺少驳回理由" }, { status: 400 })
    }

    const rows = await query<any[]>(`SELECT id, title, status, auctioneer_id FROM auctions WHERE id = ?`, [auctionId])
    if (rows.length === 0) {
      return NextResponse.json({ success: false, error: "拍卖不存在" }, { status: 404 })
    }
    const auction = rows[0]
    if (auction.status !== "pending") {
      return NextResponse.json({ success: false, error: "仅支持驳回 pending 状态拍卖" }, { status: 400 })
    }

    await query(
      `UPDATE auctions SET 
        status = 'rejected',
        review_reason = ?,
        reviewed_by = ?,
        reviewed_at = NOW()
       WHERE id = ?`,
      [reason, admin.id, auctionId]
    )

    await query(
      `INSERT INTO notifications (user_id, type, title, content, link, created_at)
       VALUES (?, ?, ?, ?, ?, NOW())`,
      [
        auction.auctioneer_id,
        "auction_rejected",
        "拍卖审核驳回",
        `您的拍卖「${auction.title}」审核未通过：${reason}`,
        `/create?edit=${auctionId}`,
      ]
    ).catch(() => null)

    await import("@/lib/logger").then(({ logSystemEvent }) =>
      logSystemEvent("AUCTION", "REJECT", { auction_id: auctionId, reason }, admin.id)
    )

    return NextResponse.json({ success: true })
  } catch (e: any) {
    return NextResponse.json({ success: false, error: e.message || "驳回失败" }, { status: 500 })
  }
}

