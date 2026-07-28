import { NextResponse } from "next/server"
import { MSG_BIND_WALLET_FIRST, userHasBoundWallet } from "@/lib/bound-wallet"

export { MSG_BIND_WALLET_FIRST, userHasBoundWallet }

/** 返回统一的「须先绑定钱包」JSON 响应，供出价等 API 复用 */
export function jsonWalletNotBound() {
  return NextResponse.json({ success: false, error: MSG_BIND_WALLET_FIRST }, { status: 400 })
}
