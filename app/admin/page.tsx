"use client"

import { useState, useEffect } from "react"
import ReactECharts from "echarts-for-react"
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Loader2, DollarSign, Activity, Users, Percent, TrendingUp } from "lucide-react"
import { useToast } from "@/components/ui/use-toast"
import { Badge } from "@/components/ui/badge"

interface AdminStats {
  totalVolume: number
  clearanceRate: number
  activeUsers: number
  popularCategories: { name: string; value: number }[]
  trendData: { date: string; volume: number; auctions: number }[]
}

export default function AdminDashboard() {
  const [period, setPeriod] = useState<"day" | "week" | "month">("week")
  const [stats, setStats] = useState<AdminStats | null>(null)
  const [loading, setLoading] = useState(true)
  const { toast } = useToast()

  useEffect(() => {
    async function fetchStats() {
      setLoading(true)
      try {
        const res = await fetch(`/api/admin/stats?period=${period}`)
        const data = await res.json()
        if (data.success) {
          setStats(data.data)
        } else {
          throw new Error(data.error || "Failed to fetch stats")
        }
      } catch (error) {
        console.error("Fetch stats error:", error)
        toast({
          title: "获取数据失败",
          description: "无法加载后台统计数据，请稍后重试",
          variant: "destructive",
        })
      } finally {
        setLoading(false)
      }
    }

    fetchStats()
  }, [period, toast])

  // Chart Options
  const getVolumeTrendOption = () => {
    if (!stats) return {}
    return {
      title: { text: '交易总额趋势', left: 'center' },
      tooltip: { trigger: 'axis' },
      xAxis: {
        type: 'category',
        data: stats.trendData.map(d => d.date),
      },
      yAxis: { type: 'value' },
      series: [
        {
          data: stats.trendData.map(d => d.volume),
          type: 'line',
          smooth: true,
          areaStyle: {},
          itemStyle: { color: '#8884d8' },
        },
      ],
      grid: { left: '3%', right: '4%', bottom: '3%', containLabel: true },
    }
  }

  const getAuctionTrendOption = () => {
    if (!stats) return {}
    return {
      title: { text: '拍卖活动趋势', left: 'center' },
      tooltip: { trigger: 'axis' },
      xAxis: {
        type: 'category',
        data: stats.trendData.map(d => d.date),
      },
      yAxis: { type: 'value' },
      series: [
        {
          data: stats.trendData.map(d => d.auctions),
          type: 'bar',
          itemStyle: { color: '#82ca9d' },
        },
      ],
      grid: { left: '3%', right: '4%', bottom: '3%', containLabel: true },
    }
  }

  const getCategoryOption = () => {
    if (!stats) return {}
    return {
      title: { text: '热门标的品类', left: 'center' },
      tooltip: { trigger: 'item' },
      legend: { orient: 'vertical', left: 'left' },
      series: [
        {
          name: 'Category',
          type: 'pie',
          radius: '50%',
          data: stats.popularCategories,
          emphasis: {
            itemStyle: {
              shadowBlur: 10,
              shadowOffsetX: 0,
              shadowColor: 'rgba(0, 0, 0, 0.5)',
            },
          },
        },
      ],
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
        <div>
          <h2 className="text-3xl font-bold tracking-tight">仪表盘</h2>
          <p className="text-muted-foreground">
            实时监控平台核心指标与运营数据
          </p>
        </div>
        <div className="flex items-center space-x-2">
          <span className="text-sm text-muted-foreground">时间范围:</span>
          <Select value={period} onValueChange={(val: any) => setPeriod(val)}>
            <SelectTrigger className="w-[120px]">
              <SelectValue placeholder="Select period" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="day">今日 (24h)</SelectItem>
              <SelectItem value="week">本周 (7d)</SelectItem>
              <SelectItem value="month">本月 (30d)</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </div>

      {loading ? (
        <div className="flex h-[400px] items-center justify-center">
          <Loader2 className="h-8 w-8 animate-spin text-primary" />
        </div>
      ) : stats ? (
        <>
          {/* Stats Cards */}
          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
            <Card>
              <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                <CardTitle className="text-sm font-medium">平台交易总额</CardTitle>
                <DollarSign className="h-4 w-4 text-muted-foreground" />
              </CardHeader>
              <CardContent>
                <div className="text-2xl font-bold">{stats.totalVolume.toLocaleString()} ETH</div>
                <p className="text-xs text-muted-foreground">
                  +20.1% from last {period} (Mock)
                </p>
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                <CardTitle className="text-sm font-medium">拍卖成交率</CardTitle>
                <Percent className="h-4 w-4 text-muted-foreground" />
              </CardHeader>
              <CardContent>
                <div className="text-2xl font-bold">{stats.clearanceRate}%</div>
                <p className="text-xs text-muted-foreground">
                  +2.5% from last {period} (Mock)
                </p>
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                <CardTitle className="text-sm font-medium">活跃用户数</CardTitle>
                <Users className="h-4 w-4 text-muted-foreground" />
              </CardHeader>
              <CardContent>
                <div className="text-2xl font-bold">{stats.activeUsers}</div>
                <p className="text-xs text-muted-foreground">
                  +12 since last {period} (Mock)
                </p>
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                <CardTitle className="text-sm font-medium">系统状态</CardTitle>
                <Activity className="h-4 w-4 text-muted-foreground" />
              </CardHeader>
              <CardContent>
                <div className="text-2xl font-bold text-green-500">正常运行</div>
                <p className="text-xs text-muted-foreground">
                  所有服务在线
                </p>
              </CardContent>
            </Card>
          </div>

          {/* Charts */}
          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-7">
            <Card className="col-span-4">
              <CardHeader>
                <CardTitle>交易趋势分析</CardTitle>
                <CardDescription>
                   展示过去 {period === 'day' ? '24小时' : period === 'week' ? '7天' : '30天'} 的交易额走势
                </CardDescription>
              </CardHeader>
              <CardContent className="pl-2">
                <ReactECharts option={getVolumeTrendOption()} style={{ height: '350px' }} />
              </CardContent>
            </Card>
            <Card className="col-span-3">
              <CardHeader>
                <CardTitle>热门标的品类</CardTitle>
                <CardDescription>
                  各类拍卖品的占比分布
                </CardDescription>
              </CardHeader>
              <CardContent>
                <ReactECharts option={getCategoryOption()} style={{ height: '350px' }} />
              </CardContent>
            </Card>
          </div>
          
          <div className="grid gap-4 md:grid-cols-1">
            <Card>
                <CardHeader>
                    <CardTitle>活跃度概览</CardTitle>
                    <CardDescription>
                        每日新增拍卖数量统计
                    </CardDescription>
                </CardHeader>
                <CardContent>
                    <ReactECharts option={getAuctionTrendOption()} style={{ height: '300px' }} />
                </CardContent>
            </Card>
          </div>
        </>
      ) : (
        <div className="text-center py-10">暂无数据</div>
      )}
    </div>
  )
}
