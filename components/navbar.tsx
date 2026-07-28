"use client"

import { useState } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { Button } from "@/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { Wallet, Menu, X, Hammer, User, LogOut, LogIn, UserPlus, LayoutDashboard, Sun, Moon } from "lucide-react"
import { useWeb3, TOKEN_SYMBOL } from "@/lib/web3-context"
import { useAuth } from "@/lib/auth-context"
import { connectWalletAndSyncToAccount } from "@/lib/wallet-connect-sync"
import { useToast } from "@/hooks/use-toast"
import { useTheme } from "next-themes"

export function Navbar() {
  const [isMenuOpen, setIsMenuOpen] = useState(false)
  const { address, balance, nativeBalance, isConnected, connect, disconnect } = useWeb3()
  const { user, isLoggedIn, isLoading, logout, updateWalletAddress } = useAuth()
  const { toast } = useToast()
  const router = useRouter()
  const isAdmin = user?.role === "admin"
  const { theme, setTheme } = useTheme()

  const formatAddress = (addr: string) => `${addr.slice(0, 6)}...${addr.slice(-4)}`
  const formatBalance = (bal: string) => {
    if (!bal) return "0.0000"
    const [i, d = ""] = bal.split(".")
    const firstNonZero = d.search(/[1-9]/)
    if (i === "0" && firstNonZero !== -1 && firstNonZero >= 4) {
      return "<0.0001"
    }
    const padded = (d + "0000").slice(0, 4)
    return `${i}.${padded}`
  }

  const handleConnectWallet = async () => {
    if (!isLoggedIn || !user) {
      toast({
        title: "请先登录",
        description: "您需要登录后才能连接钱包",
        variant: "destructive",
      })
      router.push("/login")
      return
    }
    try {
      const result = await connectWalletAndSyncToAccount({
        user,
        connect,
        disconnect,
        updateWalletAddress,
      })
      if (!result.ok) {
        toast({
          title: result.code === "mismatch" ? "钱包不一致" : "连接或绑定失败",
          description: result.error,
          variant: "destructive",
        })
        return
      }
      toast({
        title: "钱包已连接",
        description:
          result.mode === "bound_new" ? "已签名并绑定到当前账号" : "与账号已绑定地址一致",
      })
    } catch (error: unknown) {
      const msg = error instanceof Error ? error.message : "无法连接钱包"
      toast({
        title: "连接失败",
        description: msg,
        variant: "destructive",
      })
    }
  }

  const handleLogout = async () => {
    disconnect()
    await logout()
    toast({ title: "已退出登录" })
    router.push("/")
  }

  return (
    <nav className="border-b border-border bg-card/50 backdrop-blur-sm sticky top-0 z-50">
      <div className="container mx-auto px-4">
        <div className="flex items-center justify-between h-16">
          {/* Logo */}
          <Link href="/" className="flex items-center gap-2 font-bold text-xl">
            <Hammer className="h-6 w-6 text-accent" />
            <span className="bg-gradient-to-r from-primary to-accent bg-clip-text text-transparent">
              BlindBid
            </span>
          </Link>

          {/* Desktop Navigation */}
          <div className="hidden md:flex items-center gap-6">
            {isAdmin ? (
              <>
                <Link href="/admin" className="text-sm font-medium text-foreground hover:text-accent transition-colors">
                  仪表盘
                </Link>
                <Link href="/admin/auctions" className="text-sm font-medium text-foreground hover:text-accent transition-colors">
                  标的审核
                </Link>
                <Link href="/admin/kyc" className="text-sm font-medium text-foreground hover:text-accent transition-colors">
                  KYC审核
                </Link>
                <Link href="/admin/auctioneers" className="text-sm font-medium text-foreground hover:text-accent transition-colors">
                  拍卖师审核
                </Link>
                <Link href="/admin/ops" className="text-sm font-medium text-foreground hover:text-accent transition-colors">
                  异常处理
                </Link>
                <Link href="/admin/settings" className="text-sm font-medium text-foreground hover:text-accent transition-colors">
                  系统配置
                </Link>
                <Link href="/admin/logs" className="text-sm font-medium text-foreground hover:text-accent transition-colors">
                  操作日志
                </Link>
              </>
            ) : (
              <>
                <Link href="/auctions" className="text-sm font-medium text-foreground hover:text-accent transition-colors">
                  拍卖列表
                </Link>
                {isLoggedIn && (
                  <>
                    {user?.role === "auctioneer" ? (
                      <Link href="/create" className="text-sm font-medium text-foreground hover:text-accent transition-colors">
                        创建拍卖
                      </Link>
                    ) : null}
                    <Link href="/profile" className="text-sm font-medium text-foreground hover:text-accent transition-colors">
                      个人中心
                    </Link>
                  </>
                )}
                <Link href="/connect" className="text-sm font-medium text-foreground hover:text-accent transition-colors">
                  钱包管理
                </Link>
              </>
            )}
          </div>

          {/* Right side: Auth + Wallet */}
          <div className="hidden md:flex items-center gap-3">
            <Button
              variant="outline"
              size="icon"
              className="h-9 w-9"
              onClick={() => setTheme(theme === "dark" ? "light" : "dark")}
              aria-label="切换主题"
              title="切换浅色/深色"
            >
              {theme === "dark" ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </Button>
            {isLoading ? (
              <div className="h-9 w-24 bg-muted rounded-md animate-pulse" />
            ) : isLoggedIn ? (
              <>
                {/* Wallet Section (hidden for admin) */}
                {!isAdmin && (
                  <>
                    {isConnected ? (
                      <div className="flex flex-col items-end gap-0.5">
                        <div className="px-3 py-1 bg-accent/10 text-accent rounded-lg text-sm font-mono">
                          {formatAddress(address)}
                        </div>
                        <div className="text-[11px] text-muted-foreground px-3 flex flex-col items-end">
                          <span>
                            拍卖余额: {formatBalance(balance)} {TOKEN_SYMBOL}
                          </span>
                          <span>Gas余额: {formatBalance(nativeBalance)}</span>
                        </div>
                      </div>
                    ) : (
                      <Button
                        onClick={handleConnectWallet}
                        variant="outline"
                        size="sm"
                        className="gap-2 bg-transparent"
                      >
                        <Wallet className="h-4 w-4" />
                        连接钱包
                      </Button>
                    )}
                  </>
                )}

                {/* User Menu */}
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button
                      variant="ghost"
                      size="sm"
                      className="gap-2 hover:bg-muted"
                    >
                      <div className="h-7 w-7 rounded-full bg-accent/20 flex items-center justify-center">
                        <User className="h-4 w-4 text-accent" />
                      </div>
                      <span className="text-sm font-medium max-w-[100px] truncate">
                        {user?.username}
                      </span>
                      {isAdmin && (
                        <span className="ml-1 text-[11px] px-2 py-0.5 rounded-full bg-accent/15 text-accent">
                          管理员
                        </span>
                      )}
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="w-48">
                    <div className="px-2 py-1.5">
                      <p className="text-sm font-medium">{user?.username}</p>
                      <p className="text-xs text-muted-foreground">
                        {user?.email}
                      </p>
                    </div>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem asChild className="cursor-pointer">
                      <Link href="/profile">
                        <User className="mr-2 h-4 w-4" />
                        个人中心
                      </Link>
                    </DropdownMenuItem>
                    {user?.role === "admin" && (
                      <DropdownMenuItem asChild className="cursor-pointer">
                        <Link href="/admin">
                          <LayoutDashboard className="mr-2 h-4 w-4" />
                          后台管理
                        </Link>
                      </DropdownMenuItem>
                    )}
                    {user?.role === "admin" && (
                      <DropdownMenuItem asChild className="cursor-pointer">
                        <Link href="/admin/logs">
                          <LayoutDashboard className="mr-2 h-4 w-4" />
                          操作日志
                        </Link>
                      </DropdownMenuItem>
                    )}
                    <DropdownMenuSeparator />
                    {!isAdmin && isConnected && (
                      <DropdownMenuItem onClick={disconnect} className="cursor-pointer">
                        <Wallet className="mr-2 h-4 w-4" />
                        断开钱包
                      </DropdownMenuItem>
                    )}
                    <DropdownMenuItem
                      onClick={handleLogout}
                      className="cursor-pointer text-destructive focus:text-destructive"
                    >
                      <LogOut className="mr-2 h-4 w-4" />
                      退出登录
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </>
            ) : (
              <div className="flex items-center gap-2">
                <Button
                  asChild
                  variant="ghost"
                  size="sm"
                  className="gap-2"
                >
                  <Link href="/login">
                    <LogIn className="h-4 w-4" />
                    登录
                  </Link>
                </Button>
                <Button
                  asChild
                  size="sm"
                  className="gap-2 bg-accent hover:bg-accent/90"
                >
                  <Link href="/register">
                    <UserPlus className="h-4 w-4" />
                    注册
                  </Link>
                </Button>
              </div>
            )}
          </div>

          {/* Mobile Menu Button */}
          <button
            onClick={() => setIsMenuOpen(!isMenuOpen)}
            className="md:hidden p-2 hover:bg-muted rounded-lg transition-colors"
            aria-label={isMenuOpen ? "关闭菜单" : "打开菜单"}
          >
            {isMenuOpen ? (
              <X className="h-6 w-6" />
            ) : (
              <Menu className="h-6 w-6" />
            )}
          </button>
        </div>

        {/* Mobile Menu */}
        {isMenuOpen && (
          <div className="md:hidden py-4 border-t border-border">
            <div className="flex flex-col gap-1">
              <div className="px-4 pb-2">
                <Button
                  variant="outline"
                  size="sm"
                  className="w-full gap-2 bg-transparent"
                  onClick={() => setTheme(theme === "dark" ? "light" : "dark")}
                >
                  {theme === "dark" ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
                  切换主题
                </Button>
              </div>
              {isAdmin ? (
                <>
                  <Link href="/admin" className="px-4 py-2.5 text-sm font-medium hover:bg-muted rounded-lg transition-colors" onClick={() => setIsMenuOpen(false)}>
                    仪表盘
                  </Link>
                  <Link href="/admin/auctions" className="px-4 py-2.5 text-sm font-medium hover:bg-muted rounded-lg transition-colors" onClick={() => setIsMenuOpen(false)}>
                    标的审核
                  </Link>
                  <Link href="/admin/kyc" className="px-4 py-2.5 text-sm font-medium hover:bg-muted rounded-lg transition-colors" onClick={() => setIsMenuOpen(false)}>
                    KYC审核
                  </Link>
                  <Link href="/admin/auctioneers" className="px-4 py-2.5 text-sm font-medium hover:bg-muted rounded-lg transition-colors" onClick={() => setIsMenuOpen(false)}>
                    拍卖师审核
                  </Link>
                  <Link href="/admin/ops" className="px-4 py-2.5 text-sm font-medium hover:bg-muted rounded-lg transition-colors" onClick={() => setIsMenuOpen(false)}>
                    异常处理
                  </Link>
                  <Link href="/admin/settings" className="px-4 py-2.5 text-sm font-medium hover:bg-muted rounded-lg transition-colors" onClick={() => setIsMenuOpen(false)}>
                    系统配置
                  </Link>
                  <Link href="/admin/logs" className="px-4 py-2.5 text-sm font-medium hover:bg-muted rounded-lg transition-colors" onClick={() => setIsMenuOpen(false)}>
                    操作日志
                  </Link>
                </>
              ) : (
                <>
                  <Link
                    href="/auctions"
                    className="px-4 py-2.5 text-sm font-medium hover:bg-muted rounded-lg transition-colors"
                    onClick={() => setIsMenuOpen(false)}
                  >
                    拍卖列表
                  </Link>
                  {isLoggedIn && (
                    <>
                      {user?.role === "auctioneer" && (
                        <Link
                          href="/create"
                          className="px-4 py-2.5 text-sm font-medium hover:bg-muted rounded-lg transition-colors"
                          onClick={() => setIsMenuOpen(false)}
                        >
                          创建拍卖
                        </Link>
                      )}
                      <Link
                        href="/profile"
                        className="px-4 py-2.5 text-sm font-medium hover:bg-muted rounded-lg transition-colors"
                        onClick={() => setIsMenuOpen(false)}
                      >
                        个人中心
                      </Link>
                    </>
                  )}
                  <Link
                    href="/connect"
                    className="px-4 py-2.5 text-sm font-medium hover:bg-muted rounded-lg transition-colors"
                    onClick={() => setIsMenuOpen(false)}
                  >
                    钱包管理
                  </Link>
                </>
              )}

              <div className="my-2 border-t border-border" />

              {isLoggedIn ? (
                <>
                  {/* User info */}
                  <div className="px-4 py-2 flex items-center gap-3">
                    <div className="h-8 w-8 rounded-full bg-accent/20 flex items-center justify-center">
                      <User className="h-4 w-4 text-accent" />
                    </div>
                    <div>
                      <p className="text-sm font-medium">{user?.username}</p>
                      <p className="text-xs text-muted-foreground">
                        {user?.email}
                      </p>
                    </div>
                  </div>

                  {/* Wallet (hidden for admin) */}
                  {!isAdmin && (
                    <div className="px-4 pt-2">
                      {isConnected ? (
                        <div className="space-y-2">
                          <div className="px-3 py-1.5 bg-accent/10 text-accent rounded-lg text-sm font-mono">
                            {formatAddress(address)}
                          </div>
                          <p className="text-sm text-muted-foreground px-1">
                            余额: {formatBalance(balance)} {TOKEN_SYMBOL}
                          </p>
                          <Button
                            onClick={() => {
                              disconnect()
                              setIsMenuOpen(false)
                            }}
                            variant="outline"
                            className="w-full bg-transparent"
                            size="sm"
                          >
                            断开钱包
                          </Button>
                        </div>
                      ) : (
                        <Button
                          onClick={() => {
                            handleConnectWallet()
                            setIsMenuOpen(false)
                          }}
                          variant="outline"
                          className="w-full gap-2 bg-transparent"
                          size="sm"
                        >
                          <Wallet className="h-4 w-4" />
                          连接钱包
                        </Button>
                      )}
                    </div>
                  )}

                  <div className="px-4 pt-3">
                    <Button
                      onClick={() => {
                        handleLogout()
                        setIsMenuOpen(false)
                      }}
                      variant="outline"
                      className="w-full gap-2 bg-transparent text-destructive border-destructive/30 hover:bg-destructive/10"
                      size="sm"
                    >
                      <LogOut className="h-4 w-4" />
                      退出登录
                    </Button>
                  </div>
                </>
              ) : (
                <div className="px-4 flex flex-col gap-2">
                  <Button
                    asChild
                    variant="outline"
                    className="w-full gap-2 bg-transparent"
                  >
                    <Link
                      href="/login"
                      onClick={() => setIsMenuOpen(false)}
                    >
                      <LogIn className="h-4 w-4" />
                      登录
                    </Link>
                  </Button>
                  <Button
                    asChild
                    className="w-full gap-2 bg-accent hover:bg-accent/90"
                  >
                    <Link
                      href="/register"
                      onClick={() => setIsMenuOpen(false)}
                    >
                      <UserPlus className="h-4 w-4" />
                      注册
                    </Link>
                  </Button>
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </nav>
  )
}
