import jwt from "jsonwebtoken"
import bcrypt from "bcryptjs"
import { query } from "./db"
import type { UserDB } from "./db-types"
import { ethers } from "ethers"
import { assertWalletAvailableForUser, upsertWalletBinding } from "./wallet-bindings"
import { ensureWalletBindingsTable } from "./ensure-wallet-bindings-schema"

/**
 * 用户注册、登录、JWT 签发与校验、钱包签名绑定、按 token 查询用户。
 * 读取用户时钱包地址以 wallet_bindings 为准，并回退 users.wallet_address。
 */
const USER_ROW_SELECT = `
  SELECT u.id, u.username, u.email,
         COALESCE(wb.wallet_address, u.wallet_address) AS wallet_address,
         u.password_hash, u.role, u.is_frozen, u.frozen_reason, u.kyc_status, u.created_at, u.updated_at
  FROM users u
  LEFT JOIN wallet_bindings wb ON wb.user_id = u.id
`

export interface StoredUser {
  id: number
  username: string
  email: string
  wallet_address: string | null
  password_hash: string
  role: "user" | "admin" | "auctioneer"
  is_frozen?: 0 | 1
  frozen_reason?: string | null
  kyc_status?: "none" | "pending" | "approved" | "rejected"
  created_at: Date
  updated_at: Date
}

const JWT_SECRET = process.env.JWT_SECRET || "your-secret-key-change-in-production"

/** 签发短期 JWT（默认 24h，与部分路由 Cookie 7 天并存时注意口径） */
export function generateToken(user: { id: number; role: string }): string {
  return jwt.sign({ userId: user.id, role: user.role }, JWT_SECRET, {
    expiresIn: "24h",
  })
}

/** 校验 JWT，失败返回 null */
export function verifyToken(token: string): { userId: number; role: string } | null {
  try {
    const decoded = jwt.verify(token, JWT_SECRET) as { userId: number; role: string }
    return decoded
  } catch (error) {
    return null
  }
}

/** 注册新用户：校验邮箱/用户名唯一，bcrypt 存密码，返回 JWT */
export async function createUser(
  username: string,
  email: string,
  password: string,
  role: "user" | "admin" | "auctioneer" = "user"
): Promise<{ user: Omit<StoredUser, "password_hash">; token: string }> {
  const existingEmail = await query<UserDB[]>(
    "SELECT id FROM users WHERE email = ?",
    [email]
  )
  if (existingEmail.length > 0) {
    throw new Error("该邮箱已被注册")
  }

  const existingUsername = await query<UserDB[]>(
    "SELECT id FROM users WHERE username = ?",
    [username]
  )
  if (existingUsername.length > 0) {
    throw new Error("该用户名已被使用")
  }

  const password_hash = await bcrypt.hash(password, 10)
  const result = await query<any>(
    "INSERT INTO users (username, email, password_hash, role) VALUES (?, ?, ?, ?)",
    [username, email, password_hash, role]
  )

  const userId = result.insertId

  await ensureWalletBindingsTable()
  const users = await query<UserDB[]>(`${USER_ROW_SELECT} WHERE u.id = ?`, [userId])
  const user = users[0]

  const token = generateToken({ id: user.id, role: user.role })

  const { password_hash: _, ...safeUser } = user
  return { user: safeUser, token }
}

/** 邮箱密码登录：校验冻结状态与密码哈希，返回用户与 JWT */
export async function authenticateUser(
  email: string,
  password: string
): Promise<{ user: Omit<StoredUser, "password_hash">; token: string }> {
  await ensureWalletBindingsTable()
  const users = await query<UserDB[]>(`${USER_ROW_SELECT} WHERE u.email = ?`, [email])

  if (users.length === 0) {
    throw new Error("邮箱或密码错误")
  }

  const user = users[0]
  if ((user as any).is_frozen) {
    throw new Error("账户已被冻结")
  }
  const valid = await bcrypt.compare(password, user.password_hash)
  if (!valid) {
    throw new Error("邮箱或密码错误")
  }

  const token = generateToken({ id: user.id, role: user.role })

  const { password_hash: _, ...safeUser } = user
  return { user: safeUser, token }
}

/** EIP-55 校验并规范化，保证库内同一链上地址只存一种写法，便于 UNIQUE 约束 */
export function normalizeWalletAddressForStorage(raw: string): string {
  const trimmed = String(raw).trim()
  if (!trimmed) {
    throw new Error("钱包地址无效")
  }
  try {
    return ethers.getAddress(trimmed)
  } catch {
    throw new Error("钱包地址格式无效（请输入合法以太坊地址）")
  }
}

/** 验证 EIP-191 签名后写入 wallet_bindings，并同步 users.wallet_address */
export async function bindWallet(
  userId: number,
  address: string,
  signature: string,
  message: string
): Promise<{ success: boolean }> {
  await ensureWalletBindingsTable()
  const normalized = normalizeWalletAddressForStorage(address)

  const recoveredAddress = ethers.verifyMessage(message, signature)
  if (recoveredAddress.toLowerCase() !== normalized.toLowerCase()) {
    throw new Error("签名验证失败：签名者与提供的地址不匹配")
  }

  await assertWalletAvailableForUser(userId, normalized)

  try {
    await upsertWalletBinding(userId, normalized)
    await query("UPDATE users SET wallet_address = ? WHERE id = ?", [normalized, userId])
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e)
    if (/ER_DUP_ENTRY|Duplicate entry/i.test(msg)) {
      throw new Error("该钱包已被使用")
    }
    throw e
  }

  return { success: true }
}

/** 从 Cookie token 解析用户；冻结用户返回 null */
export async function getUserByToken(token: string): Promise<Omit<StoredUser, "password_hash"> | null> {
  const decoded = verifyToken(token)
  if (!decoded) {
    return null
  }

  await ensureWalletBindingsTable()
  const users = await query<UserDB[]>(`${USER_ROW_SELECT} WHERE u.id = ?`, [decoded.userId])

  if (users.length === 0) {
    return null
  }

  if ((users[0] as any).is_frozen) {
    return null
  }

  const { password_hash: _, ...safeUser } = users[0]
  return safeUser
}
