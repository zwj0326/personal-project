"use client"

import { useState } from "react"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Button } from "@/components/ui/button"
import { Textarea } from "@/components/ui/textarea"
import { toast } from "sonner"

export default function AdminOpsPage() {
  const [loading, setLoading] = useState(false)

  const [settlementAuctionId, setSettlementAuctionId] = useState("")
  const [fastForwardAuctionId, setFastForwardAuctionId] = useState("")

  const [rescanContract, setRescanContract] = useState("")
  const [rescanFromBlock, setRescanFromBlock] = useState("")

  const [freezeUserId, setFreezeUserId] = useState("")
  const [freezeReason, setFreezeReason] = useState("")

  const [unfreezeUserId, setUnfreezeUserId] = useState("")

  const retrySettlement = async () => {
    const auctionId = Number(settlementAuctionId)
    if (!auctionId || Number.isNaN(auctionId)) {
      toast.error("请输入有效的 auction_id")
      return
    }

    setLoading(true)
    try {
      const res = await fetch("/api/admin/ops/settlement/retry", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ auction_id: auctionId }),
      })
      const data = await res.json()
      if (data.success) {
        toast.success("已触发结算重试")
      } else {
        toast.error(data.error || "触发失败")
      }
    } finally {
      setLoading(false)
    }
  }

  const fastForward = async (target: "bidding" | "reveal") => {
    const auctionId = Number(fastForwardAuctionId)
    if (!auctionId || Number.isNaN(auctionId)) {
      toast.error("请输入有效的 auction_id")
      return
    }

    setLoading(true)
    try {
      const res = await fetch("/api/admin/ops/time/fast-forward", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ auction_id: auctionId, target }),
      })
      const data = await res.json()
      if (data.success) {
        const jumped = Number(data?.data?.jumped_seconds || 0)
        toast.success(jumped > 0 ? `已快进 ${jumped} 秒` : "当前阶段已结束（无需快进）")
      } else {
        toast.error(data.error || "触发失败")
      }
    } finally {
      setLoading(false)
    }
  }

  const rescan = async () => {
    const fromBlock = Number(rescanFromBlock)
    if (!rescanFromBlock || Number.isNaN(fromBlock) || fromBlock < 0) {
      toast.error("请输入有效的 from_block")
      return
    }

    setLoading(true)
    try {
      const body: any = { from_block: fromBlock }
      if (rescanContract.trim()) body.contract_address = rescanContract.trim()
      const res = await fetch("/api/admin/ops/sync/rescan", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      })
      const data = await res.json()
      if (data.success) {
        toast.success("已触发链下重同步")
      } else {
        toast.error(data.error || "触发失败")
      }
    } finally {
      setLoading(false)
    }
  }

  const freeze = async () => {
    const userId = Number(freezeUserId)
    if (!userId || Number.isNaN(userId)) {
      toast.error("请输入有效的 user_id")
      return
    }
    if (!freezeReason.trim()) {
      toast.error("请输入冻结原因")
      return
    }

    setLoading(true)
    try {
      const res = await fetch("/api/admin/ops/users/freeze", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ user_id: userId, reason: freezeReason }),
      })
      const data = await res.json()
      if (data.success) {
        toast.success("已冻结用户")
        setFreezeReason("")
      } else {
        toast.error(data.error || "冻结失败")
      }
    } finally {
      setLoading(false)
    }
  }

  const unfreeze = async () => {
    const userId = Number(unfreezeUserId)
    if (!userId || Number.isNaN(userId)) {
      toast.error("请输入有效的 user_id")
      return
    }

    setLoading(true)
    try {
      const res = await fetch("/api/admin/ops/users/unfreeze", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ user_id: userId }),
      })
      const data = await res.json()
      if (data.success) {
        toast.success("已解冻用户")
      } else {
        toast.error(data.error || "解冻失败")
      }
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <CardTitle>演示：提前结束阶段（仅本地 Hardhat 可用）</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <Input
              value={fastForwardAuctionId}
              onChange={(e) => setFastForwardAuctionId(e.target.value)}
              placeholder="auction_id (数据库ID)"
            />
            <Button onClick={() => fastForward("bidding")} disabled={loading}>
              提前结束投标期
            </Button>
            <Button onClick={() => fastForward("reveal")} disabled={loading}>
              提前结束揭示期
            </Button>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>结算重试</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <Input value={settlementAuctionId} onChange={(e) => setSettlementAuctionId(e.target.value)} placeholder="auction_id (数据库ID)" />
            <Button onClick={retrySettlement} disabled={loading}>
              触发 endAuction
            </Button>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>链下重同步</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <Input value={rescanContract} onChange={(e) => setRescanContract(e.target.value)} placeholder="contract_address (可选，默认当前合约)" />
            <Input value={rescanFromBlock} onChange={(e) => setRescanFromBlock(e.target.value)} placeholder="from_block" />
            <Button onClick={rescan} disabled={loading}>
              触发重扫
            </Button>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>冻结用户</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <Input value={freezeUserId} onChange={(e) => setFreezeUserId(e.target.value)} placeholder="user_id" />
            <Button onClick={freeze} disabled={loading}>
              冻结
            </Button>
          </div>
          <Textarea value={freezeReason} onChange={(e) => setFreezeReason(e.target.value)} placeholder="冻结原因" />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>解冻用户</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <Input value={unfreezeUserId} onChange={(e) => setUnfreezeUserId(e.target.value)} placeholder="user_id" />
            <Button onClick={unfreeze} disabled={loading}>
              解冻
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  )
}

