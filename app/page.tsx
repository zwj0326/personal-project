"use client"

import Link from "next/link"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { ArrowRight, Hammer, Shield, Zap, TrendingUp } from "lucide-react"
import { AuctionCard } from "@/components/auction-card"
import { useEffect, useState } from "react"
import type { AuctionDB } from "@/lib/db-types"

export default function HomePage() {
  const [auctions, setAuctions] = useState<AuctionDB[]>([])
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    async function fetchAuctions() {
      try {
        const response = await fetch("/api/auctions?status=active")
        const data = await response.json()
        if (data.success) {
          setAuctions(data.data.slice(0, 3))
        }
      } catch (error) {
        console.error("[v0] Error fetching auctions:", error)
      } finally {
        setLoading(false)
      }
    }
    fetchAuctions()
  }, [])

  return (
    <div className="min-h-screen">
      {/* Hero Section */}
      <section className="relative overflow-hidden border-b border-border">
        <div className="absolute inset-0 bg-gradient-to-br from-primary/5 via-transparent to-accent/5" />
        <div className="container mx-auto px-4 py-24 md:py-32 relative">
          <div className="max-w-3xl mx-auto text-center">
            <Badge variant="secondary" className="mb-6 px-4 py-1.5 text-sm font-medium">
              基于区块链的透明拍卖
            </Badge>
            <h1 className="text-4xl md:text-6xl font-bold mb-6 bg-gradient-to-r from-foreground via-foreground to-muted-foreground bg-clip-text text-transparent leading-tight">
              去中心化盲拍平台
            </h1>
            <p className="text-lg md:text-xl text-muted-foreground mb-8 leading-relaxed">
              安全、透明、公平的区块链拍卖体验。通过智能合约确保每次出价的不可篡改性。
            </p>
            <div className="flex flex-col sm:flex-row gap-4 justify-center">
              <Button asChild size="lg" className="gap-2 bg-accent hover:bg-accent/90 text-lg px-8">
                <Link href="/auctions">
                  浏览拍卖
                  <ArrowRight className="h-5 w-5" />
                </Link>
              </Button>
              <Button asChild size="lg" variant="outline" className="text-lg px-8 bg-transparent">
                <Link href="/create">创建拍卖</Link>
              </Button>
            </div>
          </div>
        </div>
      </section>

      {/* Features Section */}
      <section className="py-16 md:py-24 border-b border-border bg-muted/20">
        <div className="container mx-auto px-4">
          <div className="text-center mb-12">
            <h2 className="text-3xl md:text-4xl font-bold mb-4">为什么选择 BlindBid</h2>
            <p className="text-muted-foreground text-lg">区块链技术保障的安全拍卖体验</p>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6 max-w-5xl mx-auto">
            <Card className="border-border bg-card hover:shadow-lg transition-all duration-300 hover:-translate-y-1">
              <CardContent className="p-6">
                <div className="h-12 w-12 rounded-lg bg-accent/10 flex items-center justify-center mb-4">
                  <Shield className="h-6 w-6 text-accent" />
                </div>
                <h3 className="text-xl font-semibold mb-2">安全可靠</h3>
                <p className="text-muted-foreground leading-relaxed">
                  所有交易通过智能合约执行，确保资金安全和交易透明
                </p>
              </CardContent>
            </Card>
            <Card className="border-border bg-card hover:shadow-lg transition-all duration-300 hover:-translate-y-1">
              <CardContent className="p-6">
                <div className="h-12 w-12 rounded-lg bg-accent/10 flex items-center justify-center mb-4">
                  <Zap className="h-6 w-6 text-accent" />
                </div>
                <h3 className="text-xl font-semibold mb-2">即时结算</h3>
                <p className="text-muted-foreground leading-relaxed">拍卖结束后自动结算，获胜者立即获得拍品所有权</p>
              </CardContent>
            </Card>
            <Card className="border-border bg-card hover:shadow-lg transition-all duration-300 hover:-translate-y-1">
              <CardContent className="p-6">
                <div className="h-12 w-12 rounded-lg bg-accent/10 flex items-center justify-center mb-4">
                  <TrendingUp className="h-6 w-6 text-accent" />
                </div>
                <h3 className="text-xl font-semibold mb-2">公平透明</h3>
                <p className="text-muted-foreground leading-relaxed">所有出价记录在链上，公开透明，无法被篡改或作假</p>
              </CardContent>
            </Card>
          </div>
        </div>
      </section>

      {/* Hot Auctions Section */}
      <section className="py-16 md:py-24">
        <div className="container mx-auto px-4">
          <div className="flex items-center justify-between mb-8">
            <div>
              <h2 className="text-3xl md:text-4xl font-bold mb-2">热门拍卖</h2>
              <p className="text-muted-foreground">当前进行中的精选拍卖项目</p>
            </div>
            <Button asChild variant="outline" className="gap-2 bg-transparent hidden sm:flex">
              <Link href="/auctions">
                查看全部
                <ArrowRight className="h-4 w-4" />
              </Link>
            </Button>
          </div>
          {loading ? (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
              {[1, 2, 3].map((i) => (
                <Card key={i} className="border-border bg-card">
                  <CardContent className="p-6">
                    <div className="aspect-square bg-muted rounded-lg mb-4 animate-pulse" />
                    <div className="h-4 bg-muted rounded mb-2 animate-pulse" />
                    <div className="h-4 bg-muted rounded w-2/3 animate-pulse" />
                  </CardContent>
                </Card>
              ))}
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
              {auctions.map((auction) => (
                <AuctionCard key={auction.id} auction={auction} />
              ))}
            </div>
          )}
          <div className="mt-8 text-center sm:hidden">
            <Button asChild variant="outline" className="gap-2 bg-transparent">
              <Link href="/auctions">
                查看全部拍卖
                <ArrowRight className="h-4 w-4" />
              </Link>
            </Button>
          </div>
        </div>
      </section>

      {/* CTA Section */}
      <section className="py-16 md:py-24 border-t border-border bg-muted/20">
        <div className="container mx-auto px-4">
          <Card className="border-border bg-gradient-to-br from-primary/10 to-accent/10 overflow-hidden">
            <CardContent className="p-8 md:p-12">
              <div className="max-w-2xl mx-auto text-center">
                <Hammer className="h-12 w-12 text-accent mx-auto mb-4" />
                <h2 className="text-3xl md:text-4xl font-bold mb-4">开始您的拍卖之旅</h2>
                <p className="text-muted-foreground text-lg mb-8 leading-relaxed">
                  注册账户并连接钱包，立即参与拍卖或创建您自己的拍卖项目
                </p>
                <div className="flex flex-col sm:flex-row gap-4 justify-center">
                  <Button asChild size="lg" className="gap-2 bg-accent hover:bg-accent/90">
                    <Link href="/register">
                      立即注册
                      <ArrowRight className="h-5 w-5" />
                    </Link>
                  </Button>
                  <Button asChild size="lg" variant="outline" className="bg-transparent">
                    <Link href="/auctions">浏览拍卖</Link>
                  </Button>
                </div>
              </div>
            </CardContent>
          </Card>
        </div>
      </section>

      {/* Footer */}
      <footer className="border-t border-border py-8">
        <div className="container mx-auto px-4">
          <div className="flex flex-col md:flex-row items-center justify-between gap-4">
            <div className="flex items-center gap-2">
              <Hammer className="h-5 w-5 text-accent" />
              <span className="font-semibold">BlindBid</span>
            </div>
            <p className="text-sm text-muted-foreground">@ 2026 BlindBid. 基于区块链的去中心化拍卖平台</p>
          </div>
        </div>
      </footer>
    </div>
  )
}
