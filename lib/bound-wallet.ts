/** 出价/揭示等链上操作前：账号须已绑定钱包（与 API 错误文案一致） */
export const MSG_BIND_WALLET_FIRST = "参与拍卖前请先在个人中心绑定钱包"

export function userHasBoundWallet(
  user: { wallet_address: string | null | undefined } | null | undefined,
): boolean {
  if (!user) return false
  return Boolean(user.wallet_address?.trim())
}
