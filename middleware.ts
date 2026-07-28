import { NextResponse } from "next/server"
import type { NextRequest } from "next/server"
import { jwtVerify } from "jose"

/**
 * Edge 中间件：对受保护页面与 API 校验 JWT，为通过请求的 Headers 注入 x-user-id / x-user-role。
 * 与 lib/auth-store 使用同一 JWT_SECRET；管理员与创建拍卖路由额外校验角色。
 */
const JWT_SECRET = process.env.JWT_SECRET || "your-secret-key-change-in-production"

export async function middleware(request: NextRequest) {
  const protectedPaths = [
    "/api/auctions/create",
    "/api/users/bind-wallet",
    "/api/admin",
    "/profile",
    "/create"
  ]

  const path = request.nextUrl.pathname
  const isProtected = protectedPaths.some((p) => path.startsWith(p))

  if (!isProtected) {
    return NextResponse.next()
  }

  const token =
    request.cookies.get("auth_token")?.value ||
    request.headers.get("Authorization")?.replace("Bearer ", "")

  if (!token) {
    if (path.startsWith("/api")) {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 })
    }
    return NextResponse.redirect(new URL("/login", request.url))
  }

  try {
    const secret = new TextEncoder().encode(JWT_SECRET)
    const { payload } = await jwtVerify(token, secret)
    
    if (path.startsWith("/api/admin") || path.startsWith("/admin")) {
      if (payload.role !== "admin") {
        if (path.startsWith("/api")) {
          return NextResponse.json({ success: false, error: "Forbidden" }, { status: 403 })
        }
        return NextResponse.redirect(new URL("/", request.url))
      }
    }

    if (path.startsWith("/api/auctions/create") || path.startsWith("/create")) {
      if (payload.role !== "admin" && payload.role !== "auctioneer") {
        if (path.startsWith("/api")) {
          return NextResponse.json({ success: false, error: "Forbidden: Only auctioneers can create auctions" }, { status: 403 })
        }
        return NextResponse.redirect(new URL("/profile", request.url))
      }
    }

    const requestHeaders = new Headers(request.headers)
    requestHeaders.set("x-user-id", payload.userId as string)
    requestHeaders.set("x-user-role", payload.role as string)

    return NextResponse.next({
      request: {
        headers: requestHeaders,
      },
    })
  } catch (error) {
    if (path.startsWith("/api")) {
      return NextResponse.json({ success: false, error: "Invalid Token" }, { status: 401 })
    }
    return NextResponse.redirect(new URL("/login", request.url))
  }
}

export const config = {
  matcher: [
    "/api/auctions/create",
    "/api/users/bind-wallet",
    "/api/admin/:path*",
    "/admin/:path*",
    "/profile",
    "/create"
  ],
}
