import { clsx, type ClassValue } from 'clsx'
import { twMerge } from 'tailwind-merge'

/** Tailwind 类名合并（服务端组件与客户端共用） */
export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}

/** 将 IPFS CID 转为网关 URL；已是 http(s) 或相对路径则原样返回 */
export function getIpfsUrl(hash: string | null | undefined): string {
  if (!hash) return "/placeholder.svg"
  if (hash.startsWith("http") || hash.startsWith("/")) return hash
  return `https://gateway.pinata.cloud/ipfs/${hash}`
}

/** 区块浏览器交易链接（由 NEXT_PUBLIC_EXPLORER_BASE_URL 配置） */
export function getExplorerTxUrl(hash: string | null | undefined): string | null {
  if (!hash) return null
  const base = process.env.NEXT_PUBLIC_EXPLORER_BASE_URL || "https://etherscan.io"
  return `${base.replace(/\/$/, "")}/tx/${hash}`
}

/** 区块浏览器地址链接 */
export function getExplorerAddressUrl(address: string | null | undefined): string | null {
  if (!address) return null
  const base = process.env.NEXT_PUBLIC_EXPLORER_BASE_URL || "https://etherscan.io"
  return `${base.replace(/\/$/, "")}/address/${address}`
}
