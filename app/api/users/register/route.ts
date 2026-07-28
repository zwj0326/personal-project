import { NextResponse } from "next/server"
import { createUser } from "@/lib/auth-store"
import { cookies } from "next/headers"

/** POST：注册并下发 Cookie 与 token（供部分客户端同时存 localStorage） */
export async function POST(request: Request) {
  try {
    const body = await request.json()
    const { username, email, password } = body

    if (!username || !email || !password) {
      return NextResponse.json(
        { success: false, error: "用户名、邮箱和密码为必填项" },
        { status: 400 }
      )
    }

    if (username.length < 2 || username.length > 50) {
      return NextResponse.json(
        { success: false, error: "用户名长度需在 2-50 个字符之间" },
        { status: 400 }
      )
    }

    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
    if (!emailRegex.test(email)) {
      return NextResponse.json(
        { success: false, error: "邮箱格式不正确" },
        { status: 400 }
      )
    }

    if (password.length < 6) {
      return NextResponse.json(
        { success: false, error: "密码长度至少为 6 个字符" },
        { status: 400 }
      )
    }

    const { user, token } = await createUser(username, email, password)

    // Set cookie for convenience, but also return token for localStorage
    const cookieStore = await cookies()
    cookieStore.set("auth_token", token, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      maxAge: 60 * 60 * 24, // 24 hours
      path: "/",
    })

    return NextResponse.json({ success: true, user, token })
  } catch (error: any) {
    return NextResponse.json(
      { success: false, error: error.message || "注册失败" },
      { status: 400 }
    )
  }
}
