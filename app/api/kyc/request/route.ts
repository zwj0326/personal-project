import { NextResponse } from "next/server"
import { cookies } from "next/headers"
import { query } from "@/lib/db"
import { getUserByToken } from "@/lib/auth-store"

/** 确保 kyc_requests 与 users 上 KYC/冻结相关列存在 */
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
    await query(`ALTER TABLE users ADD COLUMN is_frozen TINYINT(1) NOT NULL DEFAULT 0 AFTER role`)
  } catch {}
  try {
    await query(`ALTER TABLE users ADD COLUMN frozen_reason TEXT NULL AFTER is_frozen`)
  } catch {}
  try {
    await query(`ALTER TABLE users ADD COLUMN kyc_status ENUM('none','pending','approved','rejected') NOT NULL DEFAULT 'none' AFTER frozen_reason`)
  } catch {}
}

/** POST：提交 KYC 材料；GET：当前用户最近一次 KYC 记录 */
export async function POST(request: Request) {
  try {
    await ensureTables()

    const cookieStore = await cookies()
    const token = cookieStore.get("auth_token")?.value
    if (!token) {
      return NextResponse.json({ success: false, error: "未登录" }, { status: 401 })
    }

    const user = await getUserByToken(token)
    if (!user) {
      return NextResponse.json({ success: false, error: "未登录" }, { status: 401 })
    }

    const body = await request.json()
    const idDocCid = String(body?.id_doc_cid || "").trim()
    const selfieCid = String(body?.selfie_cid || "").trim()
    const assetSourceStatement = body?.asset_source_statement != null ? String(body.asset_source_statement) : null

    if (!idDocCid || !selfieCid) {
      return NextResponse.json({ success: false, error: "缺少必填字段" }, { status: 400 })
    }

    const existing = await query<any[]>(
      `SELECT id, status FROM kyc_requests WHERE user_id = ? ORDER BY id DESC LIMIT 1`,
      [user.id]
    )
    if (existing.length > 0 && existing[0].status === "pending") {
      return NextResponse.json({ success: false, error: "已存在待审核的KYC请求" }, { status: 400 })
    }

    const result = await query<any>(
      `INSERT INTO kyc_requests (user_id, id_doc_cid, selfie_cid, asset_source_statement, status)
       VALUES (?, ?, ?, ?, 'pending')`,
      [user.id, idDocCid, selfieCid, assetSourceStatement]
    )

    await query(`UPDATE users SET kyc_status = 'pending' WHERE id = ?`, [user.id]).catch(() => null)

    await import("@/lib/logger").then(({ logSystemEvent }) =>
      logSystemEvent("AUTH", "KYC_SUBMIT", { kyc_request_id: result.insertId, user_id: user.id }, user.id)
    )

    return NextResponse.json({ success: true, data: { id: result.insertId } })
  } catch (e: any) {
    return NextResponse.json({ success: false, error: e.message || "提交失败" }, { status: 500 })
  }
}

export async function GET() {
  try {
    await ensureTables()

    const cookieStore = await cookies()
    const token = cookieStore.get("auth_token")?.value
    if (!token) {
      return NextResponse.json({ success: false, error: "未登录" }, { status: 401 })
    }

    const user = await getUserByToken(token)
    if (!user) {
      return NextResponse.json({ success: false, error: "未登录" }, { status: 401 })
    }

    const rows = await query<any[]>(
      `SELECT id, user_id, id_doc_cid, selfie_cid, asset_source_statement, status, review_reason, reviewed_by, reviewed_at, created_at
       FROM kyc_requests
       WHERE user_id = ?
       ORDER BY id DESC
       LIMIT 1`,
      [user.id],
    )

    return NextResponse.json({ success: true, data: rows[0] || null })
  } catch (e: any) {
    return NextResponse.json({ success: false, error: e.message || "获取KYC状态失败" }, { status: 500 })
  }
}

