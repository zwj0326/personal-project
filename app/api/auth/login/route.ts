import { NextResponse } from "next/server"
import { cookies } from "next/headers"
import { authenticateUser } from "@/lib/auth-store"

/** POST：邮箱密码登录，成功则写入 httpOnly Cookie auth_token */
export async function POST(request: Request) {
  try {
    const body = await request.json()
    const { email, password } = body

    if (!email || !password) {
      return NextResponse.json(
        { success: false, error: "邮箱和密码为必填项" },
        { status: 400 }
      )
    }

    const { user, token } = await authenticateUser(email, password)

    if (user.role === 'admin') {
      await import("@/lib/logger").then(({ logSystemEvent }) => 
        logSystemEvent("AUTH", "LOGIN", { email }, user.id)
      )
    }

    const cookieStore = await cookies()
    cookieStore.set("auth_token", token, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      maxAge: 60 * 60 * 24 * 7,
      path: "/",
    })

    return NextResponse.json({ success: true, user })
  } catch (error: any) {
    return NextResponse.json(
      { success: false, error: error.message || "登录失败" },
      { status: 401 }
    )
  }
}
