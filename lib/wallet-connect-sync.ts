import { ethers } from "ethers"

/**
 * 浏览器端：连接钱包后与账号绑定关系同步（调用后端 /api/users/bind-wallet）。
 * bindSignedWalletToUser：使用当前 MetaMask 账户对绑定消息签名并提交绑定请求。
 */
export async function bindSignedWalletToUser(
  userId: number,
  address: string
): Promise<{ success: true } | { success: false; error: string }> {
  if (typeof window === "undefined" || !window.ethereum) {
    return { success: false, error: "未检测到 MetaMask" }
  }
  const provider = new ethers.BrowserProvider(window.ethereum)
  const signer = await provider.getSigner()
  const signerAddr = await signer.getAddress()
  if (signerAddr.toLowerCase() !== address.toLowerCase()) {
    return { success: false, error: "签名账户与当前连接地址不一致" }
  }
  const message = `Bind wallet ${address} to user ${userId}`
  const signature = await signer.signMessage(message)
  const res = await fetch("/api/users/bind-wallet", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ address, signature, message }),
    credentials: "same-origin",
  })
  const data = await res.json().catch(() => ({}))
  if (data.success) return { success: true }
  return { success: false, error: data.error || "绑定失败" }
}

export type ConnectWalletSyncResult =
  | { ok: true; mode: "bound_new" | "matched" }
  | { ok: false; error: string; code?: "mismatch" | "bind_failed" }

/**
 * 连接钱包后：若账号未绑定钱包则签名绑定；若已绑定则比对地址，不一致则断开并返回错误。
 */
export async function connectWalletAndSyncToAccount(params: {
  user: { id: number; wallet_address: string | null }
  connect: () => Promise<string>
  disconnect: () => void
  updateWalletAddress: (a: string) => void
}): Promise<ConnectWalletSyncResult> {
  const { user, connect, disconnect, updateWalletAddress } = params
  let checksummed: string
  try {
    const connected = await connect()
    checksummed = ethers.getAddress(connected)
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : "连接钱包失败"
    return { ok: false, error: msg }
  }

  const bound = user.wallet_address?.trim()
  if (!bound) {
    const result = await bindSignedWalletToUser(user.id, checksummed)
    if (!result.success) {
      return { ok: false, error: result.error, code: "bind_failed" }
    }
    updateWalletAddress(checksummed)
    return { ok: true, mode: "bound_new" }
  }

  let boundNorm: string
  try {
    boundNorm = ethers.getAddress(bound)
  } catch {
    boundNorm = bound
  }
  if (boundNorm.toLowerCase() !== checksummed.toLowerCase()) {
    disconnect()
    return {
      ok: false,
      error:
        "当前连接的钱包与账号已绑定地址不一致，请在 MetaMask 中切换为绑定账户后再连接。",
      code: "mismatch",
    }
  }
  return { ok: true, mode: "matched" }
}
