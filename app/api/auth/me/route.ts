import { NextResponse } from "next/server"
import { cookies } from "next/headers"
import { getUserByToken } from "@/lib/auth-store"

/** GET：根据 Cookie 中的 JWT 返回当前用户（不含密码） */
export async function GET() {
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

    return NextResponse.json({ success: true, user })
  } catch {
    return NextResponse.json(
      { success: false, error: "获取用户信息失败" },
      { status: 500 }
    )
  }
}
