import { NextResponse } from "next/server"
import { cookies } from "next/headers"
import { getUserByToken } from "@/lib/auth-store"

/**
 * POST：兼容旧版「连接钱包」占位接口；当前主流程以 wallet_bindings + 签名为准。
 */
export async function POST(request: Request) {
  try {
    const cookieStore = await cookies()
    const token = cookieStore.get("auth_token")?.value

    if (!token) {
      return NextResponse.json(
        { success: false, error: "未登录" },
        { status: 401 }
      )
    }

    const user = await getUserByToken(token)
    if (!user) {
      return NextResponse.json(
        { success: false, error: "会话已过期" },
        { status: 401 }
      )
    }

    const { wallet_address } = await request.json()
    
    // 更新数据库中的钱包地址
    // 注意：真实盲拍系统的 users 表没有 wallet_address 字段
    // 钱包地址通过出价承诺关联到用户
    
    return NextResponse.json({ success: true, message: "钱包已连接" })
  } catch (error) {
    console.error("[v0] 更新钱包地址失败:", error)
    return NextResponse.json(
      { success: false, error: "更新钱包地址失败" },
      { status: 500 }
    )
  }
}
