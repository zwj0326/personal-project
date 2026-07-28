"use client"

import { useEffect, useMemo, useState } from "react"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Badge } from "@/components/ui/badge"
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import { toast } from "sonner"
import { getIpfsUrl } from "@/lib/utils"

type KycItem = {
  id: number
  user_id: number
  username: string
  email: string
  wallet_address: string | null
  id_doc_cid: string
  selfie_cid: string
  asset_source_statement: string | null
  status: "pending" | "approved" | "rejected"
  review_reason: string | null
  reviewed_by: number | null
  reviewed_at: string | null
  created_at: string
}

export default function AdminKycPage() {
  const [items, setItems] = useState<KycItem[]>([])
  const [status, setStatus] = useState("pending")
  const [search, setSearch] = useState("")
  const [loading, setLoading] = useState(false)
  const [page, setPage] = useState(1)
  const [totalPages, setTotalPages] = useState(1)

  const [rejectOpen, setRejectOpen] = useState(false)
  const [rejectId, setRejectId] = useState<number | null>(null)
  const [rejectReason, setRejectReason] = useState("")
  const [rejectEnabled, setRejectEnabled] = useState(true)

  const load = async (p = 1) => {
    setLoading(true)
    try {
      const params = new URLSearchParams()
      params.set("page", String(p))
      params.set("limit", "20")
      if (status) params.set("status", status)
      if (search) params.set("search", search)
      const res = await fetch(`/api/admin/kyc?${params.toString()}`)
      const data = await res.json()
      if (data.success) {
        setItems(data.data.items || [])
        setPage(data.data.pagination.page || 1)
        setTotalPages(data.data.pagination.pages || 1)
      } else {
        toast.error(data.error || "加载KYC队列失败")
      }
    } catch (e: any) {
      toast.error(e.message || "加载失败")
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    load(1)
  }, [status])

  const statusBadge = (s: string) => {
    if (s === "pending") return <Badge>待审核</Badge>
    if (s === "approved") return <Badge variant="outline">已通过</Badge>
    if (s === "rejected") return <Badge variant="destructive">已驳回</Badge>
    return <Badge variant="secondary">{s}</Badge>
  }

  const approve = async (id: number) => {
    setLoading(true)
    try {
      const res = await fetch(`/api/admin/kyc/${id}/approve`, { method: "POST" })
      const data = await res.json()
      if (data.success) {
        toast.success("已通过KYC")
        load(page)
      } else {
        toast.error(data.error || "审批失败")
      }
    } finally {
      setLoading(false)
    }
  }

  const openReject = (item: KycItem) => {
    setRejectId(item.id)
    if (item.status === "pending") {
      setRejectEnabled(true)
      setRejectReason("")
    } else {
      setRejectEnabled(false)
      setRejectReason(item.review_reason || "")
    }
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
      const res = await fetch(`/api/admin/kyc/${rejectId}/reject`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reason: rejectReason }),
      })
      const data = await res.json()
      if (data.success) {
        toast.success("已驳回")
        setRejectOpen(false)
        load(page)
      } else {
        toast.error(data.error || "驳回失败")
      }
    } finally {
      setLoading(false)
    }
  }

  const rows = useMemo(() => items, [items])

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <CardTitle>KYC 审核</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
            <Select value={status} onValueChange={setStatus}>
              <SelectTrigger>
                <SelectValue placeholder="状态" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="pending">待审核</SelectItem>
                <SelectItem value="approved">已通过</SelectItem>
                <SelectItem value="rejected">已驳回</SelectItem>
                <SelectItem value="all">全部</SelectItem>
              </SelectContent>
            </Select>
            <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="用户名/邮箱" />
            <Button onClick={() => load(1)} disabled={loading}>
              查询
            </Button>
          </div>

          <div className="rounded-md border overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>ID</TableHead>
                  <TableHead>用户</TableHead>
                  <TableHead>状态</TableHead>
                  <TableHead>材料</TableHead>
                  <TableHead>提交时间</TableHead>
                  <TableHead className="text-right">操作</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={6} className="text-center text-muted-foreground h-24">
                      暂无数据
                    </TableCell>
                  </TableRow>
                ) : (
                  rows.map((k) => (
                    <TableRow key={k.id}>
                      <TableCell>{k.id}</TableCell>
                      <TableCell>
                        <div className="text-sm font-medium">{k.username}</div>
                        <div className="text-xs text-muted-foreground">{k.email}</div>
                        {k.wallet_address && <div className="text-xs text-muted-foreground">{k.wallet_address}</div>}
                        {k.review_reason && <div className="text-xs text-muted-foreground mt-1">驳回原因：{k.review_reason}</div>}
                      </TableCell>
                      <TableCell>{statusBadge(k.status)}</TableCell>
                      <TableCell>
                        <div className="space-y-1 text-xs">
                          <a className="text-primary hover:underline" href={getIpfsUrl(k.id_doc_cid)} target="_blank" rel="noreferrer">
                            身份证件
                          </a>
                          <div />
                          <a className="text-primary hover:underline" href={getIpfsUrl(k.selfie_cid)} target="_blank" rel="noreferrer">
                            手持自拍
                          </a>
                          {k.asset_source_statement && (
                            <div className="text-muted-foreground line-clamp-2">{k.asset_source_statement}</div>
                          )}
                        </div>
                      </TableCell>
                      <TableCell>{new Date(k.created_at).toLocaleString()}</TableCell>
                      <TableCell className="text-right space-x-2">
                        {k.status === "pending" ? (
                          <>
                            <Button size="sm" onClick={() => approve(k.id)} disabled={loading}>
                              通过
                            </Button>
                            <Button size="sm" variant="outline" onClick={() => openReject(k)} disabled={loading}>
                              驳回
                            </Button>
                          </>
                        ) : (
                          <Button size="sm" variant="outline" onClick={() => openReject(k)} disabled={loading}>
                            查看
                          </Button>
                        )}
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </div>

          <div className="flex items-center justify-end space-x-2 py-2">
            <Button variant="outline" size="sm" onClick={() => load(page - 1)} disabled={page <= 1 || loading}>
              上一页
            </Button>
            <div className="text-sm text-muted-foreground">
              第 {page} 页 / 共 {totalPages} 页
            </div>
            <Button variant="outline" size="sm" onClick={() => load(page + 1)} disabled={page >= totalPages || loading}>
              下一页
            </Button>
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
            <Textarea
              id="reason"
              value={rejectReason}
              onChange={(e) => setRejectReason(e.target.value)}
              placeholder="例如：照片不清晰/证件信息不完整/需要补充材料"
              disabled={!rejectEnabled}
            />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setRejectOpen(false)}>
              取消
            </Button>
            {rejectEnabled && (
              <Button onClick={reject} disabled={loading}>
                确认驳回
              </Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
