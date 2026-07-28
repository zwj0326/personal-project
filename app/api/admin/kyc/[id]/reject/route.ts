import { NextResponse } from "next/server"
import { cookies } from "next/headers"
import { query } from "@/lib/db"
import { getUserByToken } from "@/lib/auth-store"

async function ensureTables() {
  await query(
    `CREATE TABLE IF NOT EXISTS kyc_requests (
      id INT AUTO_INCREMENT PRIMARY KEY,
      user_id INT NOT NULL,
      id_doc_cid VARCHAR(255) NOT NULL,
      selfie_cid VARCHAR(255) NOT NULL,
      asset_source_statement TEXT NULL,
      status ENUM('pending','approved','rejected') NOT NULL DEFAULT 'pending',
      review_reason TEXT NULL,
      reviewed_by INT NULL,
      reviewed_at DATETIME NULL,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      INDEX idx_user (user_id),
      INDEX idx_status (status),
      INDEX idx_created_at (created_at)
    )`
  )

  try {
    await query(`ALTER TABLE users ADD COLUMN kyc_status ENUM('none','pending','approved','rejected') NOT NULL DEFAULT 'none'`)
  } catch {}
}

/** POST：管理员驳回 KYC 申请并记录原因 */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    await ensureTables()

    const { id } = await params
    const kycId = Number(id)
    if (!kycId || Number.isNaN(kycId)) {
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

    const body = await request.json().catch(() => ({}))
    const reason = String(body?.reason || "").trim()
    if (!reason) {
      return NextResponse.json({ success: false, error: "请填写驳回理由" }, { status: 400 })
    }

    const rows = await query<any[]>("SELECT * FROM kyc_requests WHERE id = ? LIMIT 1", [kycId])
    if (rows.length === 0) {
      return NextResponse.json({ success: false, error: "KYC请求不存在" }, { status: 404 })
    }
    const req = rows[0]
    if (req.status !== "pending") {
      return NextResponse.json({ success: false, error: "仅支持驳回pending请求" }, { status: 400 })
    }

    await query(
      `UPDATE kyc_requests
       SET status = 'rejected', reviewed_by = ?, reviewed_at = NOW(), review_reason = ?
       WHERE id = ?`,
      [admin.id, reason, kycId]
    )

    await query(`UPDATE users SET kyc_status = 'rejected' WHERE id = ?`, [req.user_id]).catch(() => null)

    await query(
      `INSERT INTO notifications (user_id, type, title, content, link, created_at)
       VALUES (?, ?, ?, ?, ?, NOW())`,
      [
        req.user_id,
        "kyc_rejected",
        "KYC审核驳回",
        `您的KYC认证未通过：${reason}`,
        "/profile",
      ]
    ).catch(() => null)

    await import("@/lib/logger").then(({ logSystemEvent }) =>
      logSystemEvent("AUTH", "KYC_REJECT", { kyc_request_id: kycId, user_id: req.user_id, reason }, admin.id)
    )

    return NextResponse.json({ success: true })
  } catch (e: any) {
    return NextResponse.json({ success: false, error: e.message || "驳回失败" }, { status: 500 })
  }
}

