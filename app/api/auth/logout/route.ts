import { NextResponse } from "next/server"
import { cookies } from "next/headers"

/** POST：清除 httpOnly 登录 Cookie（auth_token） */
export async function POST() {
  try {
    const cookieStore = await cookies()

    cookieStore.delete("auth_token")

    return NextResponse.json({ success: true })
  } catch {
    return NextResponse.json(
      { success: false, error: "登出失败" },
      { status: 500 }
    )
  }
}
