"use client"

import { useState, useEffect } from "react"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
// import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs" // Removed to fix hydration error
import { AuctionCard } from "@/components/auction-card"
import { Search, SlidersHorizontal } from "lucide-react"
import { Input } from "@/components/ui/input"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import type { AuctionDB } from "@/lib/db-types"

export default function AuctionsPage() {
  const [statusFilter, setStatusFilter] = useState<"all" | "active" | "ended">("all")
  const [searchQuery, setSearchQuery] = useState("")
  const [categoryFilter, setCategoryFilter] = useState("all")
  const [minPrice, setMinPrice] = useState("")
  const [maxPrice, setMaxPrice] = useState("")
  const [endingWithinHours, setEndingWithinHours] = useState("all")
  const [auctions, setAuctions] = useState<AuctionDB[]>([])
  const [loading, setLoading] = useState(true)

  const categories = ["all", "NFT", "虚拟地产", "艺术品", "收藏品", "其他"]

  useEffect(() => {
    async function fetchAuctions() {
      setLoading(true)
      try {
        const params = new URLSearchParams()
        if (statusFilter !== "all") params.append("status", statusFilter)
        if (searchQuery) params.append("search", searchQuery)
        if (categoryFilter !== "all") params.append("category", categoryFilter)
        if (minPrice) params.append("min_price", minPrice)
        if (maxPrice) params.append("max_price", maxPrice)
        if (endingWithinHours !== "all") params.append("ending_within_hours", endingWithinHours)

        const response = await fetch(`/api/auctions?${params.toString()}`)
        const data = await response.json()
        if (data.success) {
          setAuctions(data.data)
        }
      } catch (error) {
        console.error("[v0] Error fetching auctions:", error)
      } finally {
        setLoading(false)
      }
    }
    fetchAuctions()
  }, [statusFilter, searchQuery, categoryFilter, minPrice, maxPrice, endingWithinHours])

  return (
    <div className="min-h-screen py-8">
      <div className="container mx-auto px-4">
        {/* Header */}
        <div className="mb-8">
          <h1 className="text-3xl md:text-4xl font-bold mb-2">拍卖列表</h1>
          <p className="text-muted-foreground text-lg">发现并参与正在进行的拍卖</p>
        </div>

        {/* Filters */}
        <Card className="mb-8 border-border bg-card">
          <CardContent className="p-6">
            <div className="flex flex-col gap-6">
              {/* Search */}
              <div className="relative">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-5 w-5 text-muted-foreground" />
                <Input
                  placeholder="搜索拍卖项目..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="pl-10 bg-background"
                />
              </div>

              {/* Status Filter */}
              <div>
                <div className="flex items-center gap-2 mb-3">
                  <SlidersHorizontal className="h-4 w-4 text-muted-foreground" />
                  <label className="text-sm font-medium">拍卖状态</label>
                </div>
                <div className="grid w-full grid-cols-3 bg-muted/50 p-1 rounded-lg">
                  <button
                    onClick={() => setStatusFilter("all")}
                    className={`inline-flex items-center justify-center whitespace-nowrap rounded-md px-3 py-1.5 text-sm font-medium ring-offset-background transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:pointer-events-none disabled:opacity-50 ${
                      statusFilter === "all" ? "bg-background text-foreground shadow-sm" : "text-muted-foreground hover:bg-background/50 hover:text-foreground"
                    }`}
                  >
                    全部
                  </button>
                  <button
                    onClick={() => setStatusFilter("active")}
                    className={`inline-flex items-center justify-center whitespace-nowrap rounded-md px-3 py-1.5 text-sm font-medium ring-offset-background transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:pointer-events-none disabled:opacity-50 ${
                      statusFilter === "active" ? "bg-background text-foreground shadow-sm" : "text-muted-foreground hover:bg-background/50 hover:text-foreground"
                    }`}
                  >
                    进行中
                  </button>
                  <button
                    onClick={() => setStatusFilter("ended")}
                    className={`inline-flex items-center justify-center whitespace-nowrap rounded-md px-3 py-1.5 text-sm font-medium ring-offset-background transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:pointer-events-none disabled:opacity-50 ${
                      statusFilter === "ended" ? "bg-background text-foreground shadow-sm" : "text-muted-foreground hover:bg-background/50 hover:text-foreground"
                    }`}
                  >
                    已结束
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
                <div className="space-y-2">
                  <label className="text-sm font-medium">拍品类别</label>
                  <Select value={categoryFilter} onValueChange={setCategoryFilter}>
                    <SelectTrigger className="bg-background">
                      <SelectValue placeholder="选择类别" />
                    </SelectTrigger>
                    <SelectContent>
                      {categories.map((c) => (
                        <SelectItem key={c} value={c}>
                          {c === "all" ? "全部" : c}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-2">
                  <label className="text-sm font-medium">起拍价下限</label>
                  <Input
                    value={minPrice}
                    onChange={(e) => setMinPrice(e.target.value)}
                    placeholder="0"
                    className="bg-background"
                  />
                </div>

                <div className="space-y-2">
                  <label className="text-sm font-medium">起拍价上限</label>
                  <Input
                    value={maxPrice}
                    onChange={(e) => setMaxPrice(e.target.value)}
                    placeholder="不限"
                    className="bg-background"
                  />
                </div>

                <div className="space-y-2">
                  <label className="text-sm font-medium">剩余时间</label>
                  <Select value={endingWithinHours} onValueChange={setEndingWithinHours}>
                    <SelectTrigger className="bg-background">
                      <SelectValue placeholder="不限" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">不限</SelectItem>
                      <SelectItem value="1">1小时内</SelectItem>
                      <SelectItem value="6">6小时内</SelectItem>
                      <SelectItem value="24">24小时内</SelectItem>
                      <SelectItem value="72">3天内</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>
            </div>
          </CardContent>
        </Card>

        {/* Results */}
        <div className="mb-4 flex items-center justify-between">
          <p className="text-sm text-muted-foreground">
            找到 <span className="font-semibold text-foreground">{auctions.length}</span> 个拍卖项目
          </p>
        </div>

        {/* Auction Grid */}
        {loading ? (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {[1, 2, 3, 4, 5, 6].map((i) => (
              <Card key={i} className="border-border bg-card">
                <CardContent className="p-6">
                  <div className="aspect-square bg-muted rounded-lg mb-4 animate-pulse" />
                  <div className="h-4 bg-muted rounded mb-2 animate-pulse" />
                  <div className="h-4 bg-muted rounded w-2/3 animate-pulse" />
                </CardContent>
              </Card>
            ))}
          </div>
        ) : auctions.length > 0 ? (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {auctions.map((auction) => (
              <AuctionCard key={auction.id} auction={auction} />
            ))}
          </div>
        ) : (
          <Card className="border-border bg-card">
            <CardContent className="p-12 text-center">
              <div className="max-w-md mx-auto">
                <div className="h-16 w-16 rounded-full bg-muted flex items-center justify-center mx-auto mb-4">
                  <Search className="h-8 w-8 text-muted-foreground" />
                </div>
                <h3 className="text-xl font-semibold mb-2">未找到拍卖项目</h3>
                <p className="text-muted-foreground mb-4">尝试调整筛选条件或搜索关键词</p>
                <Button
                  variant="outline"
                  onClick={() => {
                    setStatusFilter("all")
                    setSearchQuery("")
                    setCategoryFilter("all")
                    setMinPrice("")
                    setMaxPrice("")
                    setEndingWithinHours("all")
                  }}
                  className="bg-transparent"
                >
                  清除筛选
                </Button>
              </div>
            </CardContent>
          </Card>
        )}
      </div>
    </div>
  )
}
