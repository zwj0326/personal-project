"use client"

import Link from "next/link"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { useWeb3 } from "@/lib/web3-context"
import { useAuth } from "@/lib/auth-context"
import { connectWalletAndSyncToAccount } from "@/lib/wallet-connect-sync"
import {
  Wallet,
  Shield,
  CheckCircle2,
  ExternalLink,
  Download,
  Chrome,
  LogIn,
  Loader2,
} from "lucide-react"
import { useToast } from "@/hooks/use-toast"

export default function ConnectPage() {
  const { isConnected, connect, disconnect, address, balance } = useWeb3()
  const { isLoggedIn, isLoading, user, updateWalletAddress } = useAuth()
  const { toast } = useToast()

  const handleConnect = async () => {
    if (!user) {
      toast({
        title: "请先登录",
        description: "登录后再连接钱包",
        variant: "destructive",
      })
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

  const steps = [
    {
      icon: Download,
      title: "安装 MetaMask",
      description: "从官方网站下载并安装 MetaMask 浏览器扩展",
      link: "https://metamask.io/download/",
    },
    {
      icon: Shield,
      title: "创建钱包",
      description: "按照指引创建新钱包并安全保存助记词",
    },
    {
      icon: Wallet,
      title: "连接钱包",
      description: "登录 BlindBid 账户后，点击连接钱包按钮",
    },
  ]

  const features = [
    {
      title: "安全可靠",
      description: "所有交易通过智能合约执行，资产完全由您控制",
    },
    {
      title: "透明公开",
      description: "所有拍卖记录和交易历史在区块链上公开可查",
    },
    {
      title: "即时结算",
      description: "拍卖结束后自动执行智能合约，无需人工干预",
    },
  ]

  if (isLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center py-8">
        <Loader2 className="h-8 w-8 animate-spin text-accent" />
      </div>
    )
  }

  return (
    <div className="min-h-screen py-8">
      <div className="container mx-auto px-4 max-w-4xl">
        {/* Header */}
        <div className="text-center mb-12">
          <Badge variant="secondary" className="mb-4 px-4 py-1.5">
            钱包管理
          </Badge>
          <h1 className="text-3xl md:text-4xl font-bold mb-4 text-balance">
            连接您的钱包
          </h1>
          <p className="text-muted-foreground text-lg leading-relaxed text-pretty">
            登录账户后连接 MetaMask 钱包，开始使用 BlindBid 去中心化拍卖平台
          </p>
        </div>

        {/* Login Required Banner */}
        {!isLoggedIn ? (
          <Card className="mb-12 border-accent/50 bg-accent/5">
            <CardContent className="p-8 text-center">
              <div className="h-16 w-16 rounded-full bg-accent/10 flex items-center justify-center mx-auto mb-4">
                <LogIn className="h-8 w-8 text-accent" />
              </div>
              <h3 className="text-xl font-semibold mb-2">请先登录</h3>
              <p className="text-muted-foreground mb-6">
                您需要先登录账户才能连接钱包
              </p>
              <div className="flex flex-col sm:flex-row gap-3 justify-center">
                <Button
                  asChild
                  className="gap-2 bg-accent hover:bg-accent/90"
                >
                  <Link href="/login">
                    <LogIn className="h-4 w-4" />
                    登录
                  </Link>
                </Button>
                <Button asChild variant="outline" className="gap-2 bg-transparent">
                  <Link href="/register">注册新账户</Link>
                </Button>
              </div>
            </CardContent>
          </Card>
        ) : isConnected ? (
          <Card className="mb-12 border-accent/50 bg-accent/5">
            <CardContent className="p-6">
              <div className="flex flex-col sm:flex-row items-start sm:items-center gap-4">
                <div className="h-12 w-12 rounded-full bg-accent/10 flex items-center justify-center flex-shrink-0">
                  <CheckCircle2 className="h-6 w-6 text-accent" />
                </div>
                <div className="flex-1">
                  <h3 className="font-semibold mb-1">
                    钱包已连接 - {user?.username}
                  </h3>
                  <code className="text-sm text-muted-foreground font-mono">
                    {address}
                  </code>
                  <p className="text-sm text-muted-foreground mt-1">
                    余额: {Number.parseFloat(balance).toFixed(4)} ETH
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <Badge className="bg-accent text-accent-foreground">
                    已连接
                  </Badge>
                  <Button
                    onClick={disconnect}
                    variant="outline"
                    size="sm"
                    className="bg-transparent"
                  >
                    断开
                  </Button>
                </div>
              </div>
            </CardContent>
          </Card>
        ) : (
          <Card className="mb-12 border-border bg-card">
            <CardContent className="p-8 text-center">
              <div className="h-16 w-16 rounded-full bg-accent/10 flex items-center justify-center mx-auto mb-4">
                <Wallet className="h-8 w-8 text-accent" />
              </div>
              <h3 className="text-xl font-semibold mb-1">
                欢迎，{user?.username}
              </h3>
              <p className="text-muted-foreground mb-6">
                您已登录，现在可以连接钱包参与拍卖
              </p>
              <Button
                onClick={handleConnect}
                size="lg"
                className="gap-2 bg-accent hover:bg-accent/90"
              >
                <Wallet className="h-5 w-5" />
                连接 MetaMask 钱包
              </Button>
            </CardContent>
          </Card>
        )}

        {/* Setup Steps */}
        <div className="mb-12">
          <h2 className="text-2xl font-bold mb-6">如何开始</h2>
          <div className="space-y-4">
            {steps.map((step, index) => (
              <Card
                key={index}
                className="border-border bg-card hover:shadow-lg transition-shadow"
              >
                <CardContent className="p-6">
                  <div className="flex items-start gap-4">
                    <div className="h-12 w-12 rounded-full bg-accent/10 flex items-center justify-center flex-shrink-0">
                      <step.icon className="h-6 w-6 text-accent" />
                    </div>
                    <div className="flex-1">
                      <div className="flex items-center gap-2 mb-2">
                        <Badge variant="outline" className="text-xs">
                          步骤 {index + 1}
                        </Badge>
                        <h3 className="font-semibold text-lg">{step.title}</h3>
                      </div>
                      <p className="text-muted-foreground leading-relaxed">
                        {step.description}
                      </p>
                      {step.link && (
                        <Button
                          asChild
                          variant="link"
                          className="px-0 mt-2 gap-2 text-accent"
                        >
                          <a
                            href={step.link}
                            target="_blank"
                            rel="noopener noreferrer"
                          >
                            访问官网
                            <ExternalLink className="h-3 w-3" />
                          </a>
                        </Button>
                      )}
                    </div>
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
        </div>

        {/* Supported Wallets */}
        <div className="mb-12">
          <h2 className="text-2xl font-bold mb-6">支持的钱包</h2>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <Card className="border-border bg-card">
              <CardContent className="p-6">
                <div className="flex items-center gap-4">
                  <div className="h-12 w-12 rounded-lg bg-orange-500/10 flex items-center justify-center">
                    <Chrome className="h-6 w-6 text-orange-500" />
                  </div>
                  <div>
                    <h3 className="font-semibold mb-1">MetaMask</h3>
                    <p className="text-sm text-muted-foreground">推荐使用</p>
                  </div>
                </div>
              </CardContent>
            </Card>
            <Card className="border-border bg-card">
              <CardContent className="p-6">
                <div className="flex items-center gap-4">
                  <div className="h-12 w-12 rounded-lg bg-accent/10 flex items-center justify-center">
                    <Wallet className="h-6 w-6 text-accent" />
                  </div>
                  <div>
                    <h3 className="font-semibold mb-1">其他钱包</h3>
                    <p className="text-sm text-muted-foreground">
                      支持 WalletConnect
                    </p>
                  </div>
                </div>
              </CardContent>
            </Card>
          </div>
        </div>

        {/* Features */}
        <div>
          <h2 className="text-2xl font-bold mb-6">平台特色</h2>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            {features.map((feature, index) => (
              <Card key={index} className="border-border bg-card">
                <CardHeader>
                  <CardTitle className="text-lg">{feature.title}</CardTitle>
                </CardHeader>
                <CardContent>
                  <p className="text-sm text-muted-foreground leading-relaxed">
                    {feature.description}
                  </p>
                </CardContent>
              </Card>
            ))}
          </div>
        </div>
      </div>
    </div>
  )
}
