import { NextResponse } from "next/server"
import { cookies } from "next/headers"
import { query } from "@/lib/db"
import { getUserByToken } from "@/lib/auth-store"

async function ensureTables() {
  await query(
    `CREATE TABLE IF NOT EXISTS auctioneer_requests (
      id INT AUTO_INCREMENT PRIMARY KEY,
      user_id INT NOT NULL,
      status ENUM('pending','approved','rejected') NOT NULL DEFAULT 'pending',
      review_reason TEXT NULL,
      reviewed_by INT NULL,
      reviewed_at DATETIME NULL,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      INDEX idx_user (user_id),
      INDEX idx_status (status),
      INDEX idx_created_at (created_at)
    )`
  )
}

/** POST：批准拍卖师申请并将用户角色更新为 auctioneer */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    await ensureTables()
    const { id } = await params
    const reqId = Number(id)
    if (!reqId || Number.isNaN(reqId)) {
      return NextResponse.json({ success: false, error: "Invalid id" }, { status: 400 })
    }

    const cookieStore = await cookies()
    const token = cookieStore.get("auth_token")?.value
    if (!token) {
      return NextResponse.json({ success: false, error: "未登录" }, { status: 401 })
    }
    const admin = await getUserByToken(token)
    if (!admin || admin.role !== "admin") {
      return NextResponse.json({ success: false, error: "无权限" }, { status: 403 })
    }

    const rows = await query<any[]>("SELECT * FROM auctioneer_requests WHERE id = ? LIMIT 1", [reqId])
    if (rows.length === 0) {
      return NextResponse.json({ success: false, error: "申请不存在" }, { status: 404 })
    }
    const reqRow = rows[0]
    if (reqRow.status !== "pending") {
      return NextResponse.json({ success: false, error: "仅支持审批pending请求" }, { status: 400 })
    }

    await query(
      `UPDATE auctioneer_requests
       SET status = 'approved', reviewed_by = ?, reviewed_at = NOW(), review_reason = NULL
       WHERE id = ?`,
      [admin.id, reqId]
    )

    await query(`UPDATE users SET role = 'auctioneer' WHERE id = ? AND role = 'user'`, [reqRow.user_id]).catch(
      () => null
    )

    await query(
      `INSERT INTO notifications (user_id, type, title, content, link, created_at)
       VALUES (?, ?, ?, ?, ?, NOW())`,
      [
        reqRow.user_id,
        "auctioneer_approved",
        "拍卖师申请已通过",
        "您的拍卖师申请已通过审核，现在可以创建并管理拍卖。",
        "/profile",
      ]
    ).catch(() => null)

    await import("@/lib/logger").then(({ logSystemEvent }) =>
      logSystemEvent("AUTH", "AUCTIONEER_APPROVE", { auctioneer_request_id: reqId, user_id: reqRow.user_id }, admin.id)
    )

    return NextResponse.json({ success: true })
  } catch (e: any) {
    return NextResponse.json({ success: false, error: e.message || "审批失败" }, { status: 500 })
  }
}

