"use client"

import { useEffect, useState } from "react"
import { Input } from "@/components/ui/input"
import { Button } from "@/components/ui/button"
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card"
import { Table, TableHeader, TableRow, TableHead, TableBody, TableCell } from "@/components/ui/table"
import { Badge } from "@/components/ui/badge"
import { toast } from "sonner"

type Config = {
  id: number
  fee_rate: number
  default_deposit_rate: number
  default_bid_hours: number
  updated_at: string
  updated_by: number | null
}

type ChangeRequest = {
  id: number
  proposer_id: number
  changes: any
  approvals_required: number
  approvals_count?: number
  approved_by_me?: number
  delay_hours?: number
  effective_at?: string | null
  status: "pending" | "approved" | "rejected" | "effective"
  created_at?: string
}

export default function SettingsPage() {
  const [config, setConfig] = useState<Config | null>(null)
  const [feeRate, setFeeRate] = useState("0.02")
  const [depositRate, setDepositRate] = useState("0.1")
  const [bidHours, setBidHours] = useState("72")
  const [delayHours, setDelayHours] = useState("0")
  const [pending, setPending] = useState<ChangeRequest[]>([])
  const [scheduled, setScheduled] = useState<ChangeRequest[]>([])
  const [loading, setLoading] = useState(false)

  const parseNum = (s: string) => {
    const n = Number(s)
    return Number.isFinite(n) ? n : NaN
  }

  const statusBadge = (s: string) => {
    if (s === "pending") return <Badge>待审批</Badge>
    if (s === "approved") return <Badge variant="outline">已通过待生效</Badge>
    if (s === "effective") return <Badge className="bg-green-600 hover:bg-green-600">已生效</Badge>
    if (s === "rejected") return <Badge variant="destructive">已驳回</Badge>
    return <Badge variant="secondary">{s}</Badge>
  }

  const normalizeChanges = (changes: any) => {
    let c = changes
    if (typeof c === "string") {
      try {
        c = JSON.parse(c)
      } catch {
        c = {}
      }
    }
    return c && typeof c === "object" ? c : {}
  }

  const renderChanges = (raw: any) => {
    const c = normalizeChanges(raw)
    const rows: { label: string; value: any }[] = []
    if (typeof c.fee_rate === "number") rows.push({ label: "手续费率", value: c.fee_rate })
    if (typeof c.default_deposit_rate === "number") rows.push({ label: "默认押金比例", value: c.default_deposit_rate })
    if (typeof c.default_bid_hours === "number") rows.push({ label: "投标期(小时)", value: c.default_bid_hours })
    if (rows.length === 0) return <span className="text-xs text-muted-foreground">-</span>
    return (
      <div className="space-y-1 text-xs">
        {rows.map((r) => (
          <div key={r.label} className="flex items-center justify-between gap-4">
            <span className="text-muted-foreground">{r.label}</span>
            <span className="font-mono">{String(r.value)}</span>
          </div>
        ))}
      </div>
    )
  }

  const load = async () => {
    const res = await fetch("/api/admin/config")
    const data = await res.json()
    if (data.success) {
      setConfig(data.data.config)
      setPending(data.data.pendingRequests || [])
      setScheduled(data.data.scheduledRequests || [])
      if (data.data.config) {
        setFeeRate(String(Number(data.data.config.fee_rate)))
        setDepositRate(String(Number(data.data.config.default_deposit_rate)))
        setBidHours(String(Number(data.data.config.default_bid_hours)))
      }
    } else {
      toast.error(data.error || "获取配置失败")
    }
  }

  useEffect(() => {
    load()
  }, [])

  const submitChange = async () => {
    if (!config) {
      toast.error("当前配置未加载完成")
      return
    }

    const fee = parseNum(feeRate)
    const dep = parseNum(depositRate)
    const bid = parseNum(bidHours)
    const delay = parseNum(delayHours || "0")

    if (![fee, dep, bid, delay].every((n) => Number.isFinite(n))) {
      toast.error("请填写有效的数字")
      return
    }
    if (fee < 0 || fee > 0.5) {
      toast.error("手续费率建议在 0 ~ 0.5 之间")
      return
    }
    if (dep < 0 || dep > 1) {
      toast.error("默认押金比例必须在 0 ~ 1 之间")
      return
    }
    if (bid < 1 || bid > 24 * 30) {
      toast.error("投标期时长建议在 1 ~ 720 小时之间")
      return
    }
    if (delay < 0 || delay > 24 * 30) {
      toast.error("生效延迟建议在 0 ~ 720 小时之间")
      return
    }

    const body: any = {}
    if (Number(config.fee_rate) !== fee) body.fee_rate = fee
    if (Number(config.default_deposit_rate) !== dep) body.default_deposit_rate = dep
    if (Number(config.default_bid_hours) !== bid) body.default_bid_hours = bid
    if (delay > 0) body.delay_hours = Math.floor(delay)

    if (Object.keys(body).length === 0) {
      toast.info("没有检测到变更")
      return
    }

    setLoading(true)
    try {
      const res = await fetch("/api/admin/config/request", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      })
      const data = await res.json()
      if (data.success) {
        const delayVal = Number(body.delay_hours || 0)
        toast.success(delayVal > 0 ? `已提交变更，等待多签审批（生效延迟：${delayVal}小时）` : "已提交变更，等待多签审批")
        load()
      } else {
        toast.error(data.error || "提交失败")
      }
    } finally {
      setLoading(false)
    }
  }

  const approve = async (id: number) => {
    const res = await fetch("/api/admin/config/approve", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ request_id: id }),
    })
    const data = await res.json()
    if (data.success) {
      if (data.executed) {
        toast.success("已达到阈值并生效")
      } else {
        if (data.effective_at) {
          toast.success(`已达到阈值，计划生效时间：${new Date(data.effective_at).toLocaleString()}`)
        } else {
          toast.success("已审批，等待其他管理员确认")
        }
      }
      load()
    } else {
      toast.error(data.error || "审批失败")
    }
  }

  const reject = async (id: number) => {
    const res = await fetch("/api/admin/config/reject", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ request_id: id }),
    })
    const data = await res.json()
    if (data.success) {
      toast.success("已驳回")
      load()
    } else {
      toast.error(data.error || "操作失败")
    }
  }

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <CardTitle>平台参数（需多签审批）</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="text-sm text-muted-foreground space-y-1">
            <div>这些参数会影响“新创建拍卖”的默认规则，以及平台结算时的手续费计算。</div>
            <div>变更需要至少 2 名管理员同意（多签），可选设置“延迟生效”用于风控与公告期。</div>
            {config?.updated_at && (
              <div>
                当前配置更新时间：{new Date(config.updated_at).toLocaleString()}
              </div>
            )}
          </div>
          <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
            <div>
              <label className="block mb-2 text-sm text-muted-foreground">手续费率</label>
              <Input value={feeRate} onChange={(e) => setFeeRate(e.target.value)} placeholder="0.02" />
              <div className="mt-1 text-xs text-muted-foreground">平台抽成比例（例如 0.02 = 2%）。</div>
            </div>
            <div>
              <label className="block mb-2 text-sm text-muted-foreground">默认押金比例</label>
              <Input value={depositRate} onChange={(e) => setDepositRate(e.target.value)} placeholder="0.1" />
              <div className="mt-1 text-xs text-muted-foreground">新拍卖默认押金占起拍价比例（例如 0.1 = 10%）。</div>
            </div>
            <div>
              <label className="block mb-2 text-sm text-muted-foreground">投标期时长(小时)</label>
              <Input value={bidHours} onChange={(e) => setBidHours(e.target.value)} placeholder="72" />
              <div className="mt-1 text-xs text-muted-foreground">新拍卖默认投标期长度（小时）。</div>
            </div>
            <div>
              <label className="block mb-2 text-sm text-muted-foreground">生效延迟(小时)</label>
              <Input value={delayHours} onChange={(e) => setDelayHours(e.target.value)} placeholder="0" />
              <div className="mt-1 text-xs text-muted-foreground">达到多签阈值后延迟生效的时间（0 为立即生效）。</div>
            </div>
          </div>
          <div className="flex gap-3">
            <Button onClick={submitChange} disabled={loading}>
              提交变更(多签)
            </Button>
            <Button variant="secondary" onClick={load}>
              刷新
            </Button>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>待审批变更</CardTitle>
        </CardHeader>
        <CardContent>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>ID</TableHead>
                <TableHead>变更内容</TableHead>
                <TableHead>审批进度</TableHead>
                <TableHead>状态</TableHead>
                <TableHead>操作</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {pending.map((p) => (
                <TableRow key={p.id}>
                  <TableCell>{p.id}</TableCell>
                  <TableCell>
                    {renderChanges(p.changes)}
                  </TableCell>
                  <TableCell className="text-sm">
                    <span className="font-mono">
                      {Number(p.approvals_count || 0)}/{Number(p.approvals_required || 2)}
                    </span>
                    {Number(p.approved_by_me || 0) > 0 && (
                      <span className="ml-2 text-xs text-muted-foreground">你已同意</span>
                    )}
                  </TableCell>
                  <TableCell>{statusBadge(p.status)}</TableCell>
                  <TableCell className="space-x-2">
                    <Button size="sm" onClick={() => approve(p.id)} disabled={Number(p.approved_by_me || 0) > 0}>
                      同意
                    </Button>
                    <Button size="sm" variant="destructive" onClick={() => reject(p.id)}>
                      驳回
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
              {pending.length === 0 && (
                <TableRow>
                  <TableCell colSpan={5} className="text-muted-foreground">
                    暂无待审批
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>已审批待生效</CardTitle>
        </CardHeader>
        <CardContent>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>ID</TableHead>
                <TableHead>变更内容</TableHead>
                <TableHead>生效时间</TableHead>
                <TableHead>审批进度</TableHead>
                <TableHead>状态</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {scheduled.map((p) => (
                <TableRow key={p.id}>
                  <TableCell>{p.id}</TableCell>
                  <TableCell>
                    {renderChanges(p.changes)}
                  </TableCell>
                  <TableCell>{p.effective_at ? new Date(p.effective_at).toLocaleString() : "-"}</TableCell>
                  <TableCell className="text-sm">
                    <span className="font-mono">
                      {Number(p.approvals_count || 0)}/{Number(p.approvals_required || 2)}
                    </span>
                    {Number(p.approved_by_me || 0) > 0 && (
                      <span className="ml-2 text-xs text-muted-foreground">你已同意</span>
                    )}
                  </TableCell>
                  <TableCell>{statusBadge(p.status)}</TableCell>
                </TableRow>
              ))}
              {scheduled.length === 0 && (
                <TableRow>
                  <TableCell colSpan={5} className="text-muted-foreground">
                    暂无
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </div>
  )
}
