"use client"

import { useEffect, useMemo, useState } from "react"
import Link from "next/link"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Badge } from "@/components/ui/badge"
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog"
import { Label } from "@/components/ui/label"
import { toast } from "sonner"

type AdminAuction = {
  id: number
  auctioneer_id: number
  auctioneer_username: string | null
  auctioneer_email: string | null
  title: string
  description: string | null
  category: string | null
  starting_price: string
  deposit_rate: string
  min_increment: string
  fee_rate: string
  bid_hours: number
  reveal_hours: number
  status: string
  ipfs_hash: string | null
  ipfs_proof_cid: string | null
  rule_hash: string | null
  review_reason: string | null
  created_at: string
}

export default function AdminAuctionsPage() {
  const [auctions, setAuctions] = useState<AdminAuction[]>([])
  const [status, setStatus] = useState("pending")
  const [search, setSearch] = useState("")
  const [loading, setLoading] = useState(false)

  const [rejectOpen, setRejectOpen] = useState(false)
  const [rejectId, setRejectId] = useState<number | null>(null)
  const [rejectReason, setRejectReason] = useState("")

  const load = async () => {
    setLoading(true)
    try {
      const params = new URLSearchParams()
      if (status) params.set("status", status)
      if (search) params.set("search", search)
      const res = await fetch(`/api/admin/auctions?${params.toString()}`)
      const data = await res.json()
      if (data.success) {
        setAuctions(data.data || [])
      } else {
        toast.error(data.error || "加载审核队列失败")
      }
    } catch (e: any) {
      toast.error(e.message || "加载失败")
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    load()
  }, [status])

  const statusBadge = (s: string) => {
    if (s === "pending") return <Badge>待审核</Badge>
    if (s === "rejected") return <Badge variant="destructive">已驳回</Badge>
    if (s === "draft") return <Badge variant="secondary">草稿</Badge>
    if (s === "bidding") return <Badge variant="outline">投标中</Badge>
    if (s === "revealing") return <Badge variant="outline">揭示中</Badge>
    if (s === "ended") return <Badge variant="outline">已结束</Badge>
    if (s === "settled") return <Badge variant="outline">已结算</Badge>
    return <Badge variant="secondary">{s}</Badge>
  }

  const approve = async (id: number) => {
    setLoading(true)
    try {
      const res = await fetch(`/api/admin/auctions/${id}/approve`, { method: "POST" })
      const data = await res.json()
      if (data.success) {
        toast.success("已审核通过并上链发布")
        load()
      } else {
        toast.error(data.error || "审核通过失败")
      }
    } finally {
      setLoading(false)
    }
  }

  const rollback = async (id: number) => {
    setLoading(true)
    try {
      const res = await fetch(`/api/admin/auctions/${id}/rollback`, { method: "POST" })
      const data = await res.json()
      if (data.success) {
        toast.success("已回退到未审核状态")
        load()
      } else {
        toast.error(data.error || "回退失败")
      }
    } finally {
      setLoading(false)
    }
  }

  const openReject = (id: number) => {
    setRejectId(id)
    setRejectReason("")
    setRejectOpen(true)
  }

  const reject = async () => {
    if (!rejectId) return
    if (!rejectReason.trim()) {
      toast.error("请输入驳回理由")
      return
    }
    setLoading(true)
    try {
      const res = await fetch(`/api/admin/auctions/${rejectId}/reject`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reason: rejectReason }),
      })
      const data = await res.json()
      if (data.success) {
        toast.success("已驳回")
        setRejectOpen(false)
        load()
      } else {
        toast.error(data.error || "驳回失败")
      }
    } finally {
      setLoading(false)
    }
  }

  const rows = useMemo(() => auctions, [auctions])

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <CardTitle>标的审核与发布</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <Select value={status} onValueChange={setStatus}>
              <SelectTrigger>
                <SelectValue placeholder="状态" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="pending">待审核</SelectItem>
                <SelectItem value="rejected">已驳回</SelectItem>
                <SelectItem value="draft">草稿</SelectItem>
                <SelectItem value="bidding">投标中</SelectItem>
                <SelectItem value="revealing">揭示中</SelectItem>
                <SelectItem value="ended">已结束</SelectItem>
                <SelectItem value="settled">已结算</SelectItem>
                <SelectItem value="all">全部</SelectItem>
              </SelectContent>
            </Select>
            <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="关键词/拍卖者邮箱/用户名" />
            <Button onClick={load} disabled={loading}>
              查询
            </Button>
          </div>

          <div className="rounded-md border overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>ID</TableHead>
                  <TableHead>标题</TableHead>
                  <TableHead>拍卖者</TableHead>
                  <TableHead>状态</TableHead>
                  <TableHead>凭证CID</TableHead>
                  <TableHead>提交时间</TableHead>
                  <TableHead className="text-right">操作</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={7} className="text-center text-muted-foreground h-24">
                      暂无数据
                    </TableCell>
                  </TableRow>
                ) : (
                  rows.map((a) => (
                    <TableRow key={a.id}>
                      <TableCell>{a.id}</TableCell>
                      <TableCell className="font-medium">
                        <Link href={`/auctions/${a.id}`} className="hover:underline">
                          {a.title}
                        </Link>
                        {a.review_reason && (
                          <div className="text-xs text-muted-foreground mt-1 line-clamp-1">驳回原因：{a.review_reason}</div>
                        )}
                      </TableCell>
                      <TableCell>
                        <div className="text-sm">{a.auctioneer_username || "-"}</div>
                        <div className="text-xs text-muted-foreground">{a.auctioneer_email || "-"}</div>
                      </TableCell>
                      <TableCell>{statusBadge(a.status)}</TableCell>
                      <TableCell className="font-mono text-xs">{a.ipfs_proof_cid || "-"}</TableCell>
                      <TableCell>{new Date(a.created_at).toLocaleString()}</TableCell>
                      <TableCell className="text-right space-x-2">
                        {a.status === "pending" ? (
                          <>
                            <Button size="sm" onClick={() => approve(a.id)} disabled={loading}>
                              通过并发布
                            </Button>
                            <Button size="sm" variant="outline" onClick={() => openReject(a.id)} disabled={loading}>
                              驳回
                            </Button>
                            <Button size="sm" variant="secondary" onClick={() => rollback(a.id)} disabled={loading}>
                              回退
                            </Button>
                          </>
                        ) : (
                          <>
                            <Button size="sm" variant="outline" asChild>
                              <Link href={`/auctions/${a.id}`}>查看</Link>
                            </Button>
                            <Button size="sm" variant="secondary" onClick={() => rollback(a.id)} disabled={loading}>
                              回退
                            </Button>
                          </>
                        )}
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </div>
        </CardContent>
      </Card>

      <Dialog open={rejectOpen} onOpenChange={setRejectOpen}>
        <DialogTrigger asChild>
          <span />
        </DialogTrigger>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>驳回理由</DialogTitle>
          </DialogHeader>
          <div className="space-y-2">
            <Label htmlFor="reason">请填写驳回原因</Label>
            <Input id="reason" value={rejectReason} onChange={(e) => setRejectReason(e.target.value)} placeholder="例如：权属凭证不完整/描述不真实/信息缺失" />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setRejectOpen(false)}>
              取消
            </Button>
            <Button onClick={reject} disabled={loading}>
              确认驳回
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
