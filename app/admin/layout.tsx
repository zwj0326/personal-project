"use client"

import { useEffect, useState } from "react"
import { useRouter, usePathname } from "next/navigation"
import Link from "next/link"
import { useAuth } from "@/lib/auth-context"
import { Loader2 } from "lucide-react"
import { Menu } from "lucide-react"
import { Button } from "@/components/ui/button"
import { LogOut } from "lucide-react"
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
} from "@/components/ui/dropdown-menu"

export default function AdminLayout({
  children,
}: {
  children: React.ReactNode
}) {
  const { user, isLoading, logout } = useAuth()
  const router = useRouter()
  const pathname = usePathname()
  const [isAuthorized, setIsAuthorized] = useState(false)

  useEffect(() => {
    if (isLoading) return

    if (!user) {
      // 用户退出/未登录：回到首页，避免落到不存在的 /auth/login 路由导致 404
      router.replace("/")
      return
    }

    if (user.role !== "admin") {
      router.push("/") // Redirect non-admins to home
      return
    }

    setIsAuthorized(true)
  }, [user, isLoading, router, pathname])

  if (isLoading || !isAuthorized) {
    return (
      <div className="flex h-screen w-full items-center justify-center">
        <Loader2 className="h-8 w-8 animate-spin text-primary" />
        <span className="ml-2 text-muted-foreground">正在验证管理员权限...</span>
      </div>
    )
  }

  return (
    <div className="flex min-h-screen flex-col">
      {/* Admin specific header or sidebar could go here */}
      <div className="bg-muted/30 border-b px-4 md:px-6 py-3 flex items-center justify-between">
        <div className="flex items-center gap-3 md:gap-4">
          <h1 className="font-semibold text-lg">BlindBid 后台管理系统</h1>
          {/* Desktop nav */}
          <nav className="hidden md:flex items-center gap-3 text-sm">
            <Link className={pathname === "/admin" ? "text-foreground" : "text-muted-foreground hover:text-foreground"} href="/admin">
              仪表盘
            </Link>
            <Link
              className={pathname.startsWith("/admin/auctions") ? "text-foreground" : "text-muted-foreground hover:text-foreground"}
              href="/admin/auctions"
            >
              标的审核
            </Link>
            <Link className={pathname.startsWith("/admin/kyc") ? "text-foreground" : "text-muted-foreground hover:text-foreground"} href="/admin/kyc">
              KYC审核
            </Link>
            <Link
              className={pathname.startsWith("/admin/auctioneers") ? "text-foreground" : "text-muted-foreground hover:text-foreground"}
              href="/admin/auctioneers"
            >
              拍卖师审核
            </Link>
            <Link className={pathname.startsWith("/admin/ops") ? "text-foreground" : "text-muted-foreground hover:text-foreground"} href="/admin/ops">
              异常处理
            </Link>
            <Link
              className={pathname.startsWith("/admin/settings") ? "text-foreground" : "text-muted-foreground hover:text-foreground"}
              href="/admin/settings"
            >
              系统配置
            </Link>
            <Link className={pathname.startsWith("/admin/logs") ? "text-foreground" : "text-muted-foreground hover:text-foreground"} href="/admin/logs">
              操作日志
            </Link>
          </nav>
          {/* Mobile nav */}
          <div className="md:hidden">
            <DropdownMenu>
              <DropdownMenuTrigger className="inline-flex items-center gap-2 rounded-md border px-2.5 py-1.5 text-sm">
                <Menu className="h-4 w-4" />
                菜单
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start">
                <DropdownMenuItem asChild>
                  <Link href="/admin">仪表盘</Link>
                </DropdownMenuItem>
                <DropdownMenuItem asChild>
                  <Link href="/admin/auctions">标的审核</Link>
                </DropdownMenuItem>
                <DropdownMenuItem asChild>
                  <Link href="/admin/kyc">KYC审核</Link>
                </DropdownMenuItem>
                <DropdownMenuItem asChild>
                  <Link href="/admin/auctioneers">拍卖师审核</Link>
                </DropdownMenuItem>
                <DropdownMenuItem asChild>
                  <Link href="/admin/ops">异常处理</Link>
                </DropdownMenuItem>
                <DropdownMenuItem asChild>
                  <Link href="/admin/settings">系统配置</Link>
                </DropdownMenuItem>
                <DropdownMenuItem asChild>
                  <Link href="/admin/logs">操作日志</Link>
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </div>
        <div className="flex items-center gap-3">
          <div className="text-sm text-muted-foreground">管理员: {user?.username}</div>
          <Button
            variant="outline"
            size="sm"
            className="gap-2"
            onClick={async () => {
              await logout()
              router.push("/")
            }}
          >
            <LogOut className="h-4 w-4" />
            退出
          </Button>
        </div>
      </div>
      <main className="flex-1 p-4 md:p-6">
        {children}
      </main>
    </div>
  )
}
