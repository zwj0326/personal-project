import { NextResponse } from "next/server"
import { bindWallet } from "@/lib/auth-store"
import { headers } from "next/headers"

/**
 * POST：将钱包地址绑定到当前用户（依赖上游中间件注入 x-user-id，服务端校验签名）
 */
export async function POST(request: Request) {
  try {
    const body = await request.json()
    const { address, signature, message } = body

    if (!address || !signature || !message) {
      return NextResponse.json(
        { success: false, error: "Missing required fields" },
        { status: 400 }
      )
    }

    const headersList = await headers()
    // 由中间件从 Cookie 解析用户后注入，避免客户端伪造 body 中的 userId
    const userId = headersList.get("x-user-id")

    if (!userId) {
      return NextResponse.json(
        { success: false, error: "Unauthorized" },
        { status: 401 }
      )
    }

    await bindWallet(Number(userId), address, signature, message)

    return NextResponse.json({ success: true })
  } catch (error: any) {
    console.error("Bind wallet error:", error)
    return NextResponse.json(
      { success: false, error: error.message || "绑定钱包失败" },
      { status: 400 }
    )
  }
}
