"use client"

import { use, useState, useEffect, useMemo } from "react"
import Image from "next/image"
import Link from "next/link"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Separator } from "@/components/ui/separator"
import { useToast } from "@/hooks/use-toast"
import { useWeb3, TOKEN_SYMBOL } from "@/lib/web3-context"
import { CountdownTimer } from "@/components/countdown-timer"
import { ErrorMessage, InlineError } from "@/components/error-message"
import { validateBidAmount } from "@/lib/form-validation"
import { useAuth } from "@/lib/auth-context"
import { User, Hammer, Loader2, ChevronLeft, ExternalLink, Trophy, AlertCircle, LogIn } from "lucide-react"
import type { AuctionWithUser, BidDB } from "@/lib/db-types"
import { getExplorerTxUrl, getIpfsUrl } from "@/lib/utils"
import { hasSyncedChainAuctionId } from "@/lib/chain-auction-id"
import { MSG_BIND_WALLET_FIRST, userHasBoundWallet } from "@/lib/bound-wallet"
import { ethers } from "ethers"

export default function AuctionDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const resolvedParams = use(params)
  const [auction, setAuction] = useState<AuctionWithUser | null>(null)
  const [bids, setBids] = useState<BidDB[]>([])
  const [settlement, setSettlement] = useState<any>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string>("")
  const [winner, setWinner] = useState<string>("")
  const { toast } = useToast()
  const { address, isConnected, connect, commitBidOnChain, revealBidOnChain, getAuctionWinnerOnChain } = useWeb3()
  const { user, isLoggedIn } = useAuth()

  const isCurrentUserWinner =
    !!user &&
    !!(
      (settlement?.winner_id != null && Number(settlement.winner_id) === user.id) ||
        (user.wallet_address &&
          settlement?.winner_address &&
          user.wallet_address.toLowerCase() === String(settlement.winner_address).toLowerCase()) ||
        (address &&
          settlement?.winner_address &&
          address.toLowerCase() === String(settlement.winner_address).toLowerCase()) ||
        (user.wallet_address && winner && user.wallet_address.toLowerCase() === winner.toLowerCase()) ||
        (address && winner && address.toLowerCase() === winner.toLowerCase())
    )

  const [bidAmount, setBidAmount] = useState("")
  const [depositAmount, setDepositAmount] = useState("")
  const [bidError, setBidError] = useState("")
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [txStatus, setTxStatus] = useState<"idle" | "pending" | "success" | "failed">("idle")
  const [txHash, setTxHash] = useState("")
  const [commitmentId, setCommitmentId] = useState<number | null>(null)
  const [generatedSalt, setGeneratedSalt] = useState("")

  // Reveal phase states
  const [revealAmount, setRevealAmount] = useState("")
  const [revealSalt, setRevealSalt] = useState("")
  const [revealTxStatus, setRevealTxStatus] = useState<"idle" | "pending" | "success" | "failed">("idle")

  const normalizedZeroAddress = ethers.ZeroAddress.toLowerCase()

  const bestRevealedBid = useMemo(() => {
    let best: BidDB | null = null
    for (const b of bids) {
      if (b.status !== "revealed") continue
      const amount = Number(b.bid_amount ?? 0)
      if (!Number.isFinite(amount)) continue
      if (!best || amount > Number(best.bid_amount ?? 0)) {
        best = b
      }
    }
    return best
  }, [bids])

  const displayWinner = useMemo(() => {
    const winnerAddressFromSettlement = String(settlement?.winner_address || "").trim()
    if (winnerAddressFromSettlement && winnerAddressFromSettlement.toLowerCase() !== normalizedZeroAddress) {
      return winnerAddressFromSettlement
    }
    const winnerNameFromSettlement = String(settlement?.winner_username || "").trim()
    if (winnerNameFromSettlement) return winnerNameFromSettlement

    const winnerFromChain = String(winner || "").trim()
    if (winnerFromChain && winnerFromChain.toLowerCase() !== normalizedZeroAddress) {
      return winnerFromChain
    }

    return bestRevealedBid?.bidder_username || ""
  }, [settlement, winner, bestRevealedBid, normalizedZeroAddress])

  const displayWinningBid = useMemo(() => {
    const settlementPrice = settlement?.winning_bid
    if (settlementPrice != null && String(settlementPrice) !== "") {
      return String(settlementPrice)
    }
    if (bestRevealedBid?.bid_amount != null && String(bestRevealedBid.bid_amount) !== "") {
      return String(bestRevealedBid.bid_amount)
    }
    return ""
  }, [settlement, bestRevealedBid])

  const fetchAuctionData = async (opts?: { silent?: boolean }) => {
    const silent = Boolean(opts?.silent)
    if (!silent) {
      setLoading(true)
      setError("")
    }
    try {
      const [auctionRes, bidsRes] = await Promise.all([
        fetch(`/api/auctions/${resolvedParams.id}`),
        fetch(`/api/bids/${resolvedParams.id}`),
      ])

      if (!auctionRes.ok || !bidsRes.ok) {
        throw new Error("获取数据失败")
      }

      const auctionData = await auctionRes.json()
      const bidsData = await bidsRes.json()

      if (auctionData.success) {
        setAuction(auctionData.data)

        if (auctionData.data.status === "ended" || auctionData.data.status === "settled") {
          try {
            if (hasSyncedChainAuctionId(auctionData.data.chain_auction_id)) {
              const winnerAddress = await getAuctionWinnerOnChain(Number(auctionData.data.chain_auction_id))
              setWinner(winnerAddress)
            }
          } catch (error) {
            console.error("Error fetching winner:", error)
          }
        }
      } else {
        throw new Error(auctionData.error || "获取拍卖信息失败")
      }

      if (bidsData.success) {
        setBids(bidsData.data)
      }
    } catch (error: any) {
      console.error("Error fetching auction data:", error)
      if (!silent) setError(error.message || "加载数据时出现错误，请稍后重试")
    } finally {
      if (!silent) setLoading(false)
    }
  }

  useEffect(() => {
    fetchAuctionData()
  }, [resolvedParams.id])

  // 结算信息用于展示“我的藏品”
  useEffect(() => {
    if (!auction) return
    if (auction.status !== "ended" && auction.status !== "settled") return

    let cancelled = false
    ;(async () => {
      try {
        const res = await fetch(`/api/settlements?auction_id=${auction.id}`)
        const data = await res.json()
        if (cancelled) return
        if (data?.success) setSettlement(data.data)
        else setSettlement(null)
      } catch {
        if (!cancelled) setSettlement(null)
      }
    })()

    return () => {
      cancelled = true
    }
  }, [auction?.id, auction?.status])

  const handleCommitBid = async () => {
    if (!user) {
      toast({
        title: "请先登录",
        description: "登录后即可参与竞拍",
        variant: "destructive",
      })
      return
    }
    if (!userHasBoundWallet(user)) {
      toast({
        title: "请先绑定钱包",
        description: MSG_BIND_WALLET_FIRST,
        variant: "destructive",
      })
      return
    }
    if (!isConnected) {
      toast({
        title: "未连接钱包",
        description: "请先连接您的钱包",
        variant: "destructive",
      })
      return
    }
    const bound = user.wallet_address!.trim()
    if (!address || bound.toLowerCase() !== address.toLowerCase()) {
      toast({
        title: "请使用已绑定的钱包",
        description: "当前连接的钱包与账号绑定不一致，请切换为绑定钱包后再出价。",
        variant: "destructive",
      })
      return
    }

    if (!auction) return

    // In blind auction, we validate against starting price only
    const validation = validateBidAmount(bidAmount, auction.starting_price)
    // validation is currently unused but kept for reference
    
    if (Number(bidAmount) <= 0) {
      setBidError("出价金额必须大于0")
      return
    }
    
    if (Number(depositAmount) < Number(bidAmount)) {
      setBidError("押金必须大于或等于出价金额")
      return
    }

    setBidError("")
    setIsSubmitting(true)
    setTxStatus("pending")
    setGeneratedSalt("")

    try {
      toast({
        title: "正在提交承诺...",
        description: "系统将自动生成盐值并计算哈希，请在钱包中确认交易",
      })

      const chainAuctionIdRaw: any = (auction as any).chain_auction_id
      if (!hasSyncedChainAuctionId(chainAuctionIdRaw)) {
        // 链上发布与链下同步可能存在延迟：此处强制刷新拍卖详情再判断一次
        try {
          const refreshRes = await fetch(`/api/auctions/${(auction as any).id}`)
          const refreshData = await refreshRes.json()
          if (refreshData?.success && refreshData?.data) {
            const refreshedRaw = (refreshData.data as any).chain_auction_id
            setAuction(refreshData.data)
            if (hasSyncedChainAuctionId(refreshedRaw)) {
              const auctionId = Number(refreshedRaw).toString()
              // Generate salt proactively
              const salt = ethers.hexlify(ethers.randomBytes(32))
              setGeneratedSalt(salt)

              const savedSalts = JSON.parse(localStorage.getItem("auction_salts") || "{}")
              savedSalts[auctionId] = {
                amount: bidAmount,
                salt: salt,
                commitmentId: 0,
                status: "pending",
              }
              localStorage.setItem("auction_salts", JSON.stringify(savedSalts))

              const { txHash, commitment, blockNumber } = await commitBidOnChain(auctionId, bidAmount, depositAmount, salt)
              setTxHash(txHash)

              toast({
                title: "交易已提交",
                description: "正在保存记录...",
              })

              let commitmentId: number | null = null
              try {
                const response = await fetch("/api/commitments", {
                  method: "POST",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({
                    auction_id: (auction as any).id,
                    commitment_hash: commitment,
                    deposit_amount: depositAmount,
                    tx_hash: txHash,
                    block_number: blockNumber,
                  }),
                })
                const data = await response.json().catch(() => ({}))
                if (data?.success) {
                  commitmentId = data.data?.id ?? null
                } else {
                  throw new Error(data?.error || "保存出价失败")
                }
              } catch (e: any) {
                const msg = String(e?.message || e || "")
                const isAbort = e?.name === "AbortError" || msg.includes("signal is aborted")
                toast({
                  title: "链上已提交，但保存失败",
                  description: isAbort
                    ? "请求被中断（常见于开发热更新/网络抖动）。链上交易可能已成功，请刷新页面或稍后在个人中心查看。"
                    : msg || "链下保存失败，请稍后重试",
                  variant: "destructive",
                  duration: 8000,
                })
              }

              setTxStatus("success")
              toast({
                title: "出价承诺成功!",
                description: `请务必保存您的盐值以用于后续揭示：${salt.substring(0, 10)}...`,
                duration: 10000,
              })

              if (commitmentId != null) {
                setCommitmentId(commitmentId)
              }
              setBidError("")
              return
            }
          }
        } catch (e) {
          console.warn("refresh auction for commitBid failed:", e)
        }
        throw new Error("拍卖尚未完成链上存证或链下同步，无法提交承诺")
      }
      const auctionId = Number(chainAuctionIdRaw).toString()
      
      console.log("Using Auction ID for Chain:", auctionId)
      
      // Generate salt proactively
      const salt = ethers.hexlify(ethers.randomBytes(32))
      setGeneratedSalt(salt)
      
      // Save salt to local storage immediately (pending state)
      // This ensures we have the salt even if the API call fails later
      const savedSalts = JSON.parse(localStorage.getItem("auction_salts") || "{}")
      savedSalts[auctionId] = { 
        amount: bidAmount, 
        salt: salt, 
        commitmentId: 0, // Pending
        status: "pending"
      }
      localStorage.setItem("auction_salts", JSON.stringify(savedSalts))

      const { txHash, commitment, blockNumber } = await commitBidOnChain(auctionId, bidAmount, depositAmount, salt)
      
      setTxHash(txHash)

      toast({
        title: "交易已提交",
        description: "正在保存记录...",
      })

      // Use the dedicated commitments API (链下保存失败不应覆盖链上已成功提交的事实)
      let commitmentId: number | null = null
      try {
        const response = await fetch("/api/commitments", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            auction_id: auction.id,
            commitment_hash: commitment,
            deposit_amount: depositAmount,
            tx_hash: txHash,
            block_number: blockNumber,
          }),
        })
        const data = await response.json().catch(() => ({}))
        if (data?.success) {
          commitmentId = data.data?.id ?? null
        } else {
          throw new Error(data?.error || "保存出价失败")
        }
      } catch (e: any) {
        const msg = String(e?.message || e || "")
        const isAbort = e?.name === "AbortError" || msg.includes("signal is aborted")
        toast({
          title: "链上已提交，但保存失败",
          description: isAbort
            ? "请求被中断（常见于开发热更新/网络抖动）。链上交易可能已成功，请刷新页面或稍后在个人中心查看。"
            : msg || "链下保存失败，请稍后重试",
          variant: "destructive",
          duration: 8000,
        })
      }

      setTxStatus("success")
      toast({
        title: "出价承诺成功!",
        description: `请务必保存您的盐值以用于后续揭示：${salt.substring(0, 10)}...`,
        duration: 10000,
      })

      // Update LocalStorage (confirmed if we saved to DB, else keep pending)
      if (commitmentId != null) {
        savedSalts[auctionId].commitmentId = commitmentId
        savedSalts[auctionId].status = "confirmed"
        localStorage.setItem("auction_salts", JSON.stringify(savedSalts))
        setCommitmentId(commitmentId)
      }

      await fetchAuctionData()
      setBidAmount("")
      setDepositAmount("")
    } catch (error: any) {
      const readable =
        error?.message ||
        error?.shortMessage ||
        (typeof error === "string" ? error : "") ||
        (() => {
          try {
            return JSON.stringify(error)
          } catch {
            return ""
          }
        })()
      // Next dev 会把 console.error 显示为红色覆盖层，可能触发热刷新/重载，进而中断 MetaMask RPC（signal aborted）
      console.warn("Bidding error:", readable, error)

      let errorMessage = "交易失败，请重试"
      if (error.code === 4001) {
        errorMessage = "您已拒绝交易"
      } else if (error.code === -32603) {
        const msg = String(readable).toLowerCase()
        if (msg.includes("failed to fetch") || msg.includes("fetch"))
          errorMessage = "无法连接链上节点（RPC 不可达）。请确认本地链（如 Hardhat）已启动且 MetaMask 网络与 RPC 地址正确，然后重试。"
        else
          errorMessage = "MetaMask 请求被中断（开发热更新/页面重载常见）。请刷新页面后重试。"
      } else if (String(error?.message || "").includes("无法提交承诺")) {
        errorMessage =
          "该拍卖尚未完成链上发布或链下未同步 chain_auction_id（注意：链上 ID 为 0 是合法的）。请刷新页面或联系管理员检查发布交易。"
      } else if (String(readable).includes("signal is aborted")) {
        errorMessage = "MetaMask 请求被中断（常见于开发热更新/网络抖动）。请刷新页面后重试；若链上已提交，请以钱包记录为准。"
      } else if (readable) {
        errorMessage = readable
      }

      // 对 -32603 等可重试错误，不锁死为 failed，方便用户直接重试
      const retryable =
        error?.code === -32603 ||
        String(readable).includes("signal is aborted") ||
        String(readable).toLowerCase().includes("failed to fetch")
      setTxStatus(retryable ? "idle" : "failed")

      toast({
        title: "出价失败",
        description: errorMessage,
        variant: "destructive",
      })
    } finally {
      setIsSubmitting(false)
    }
  }

  const handleRevealBid = async () => {
    if (!user) {
      toast({ title: "请先登录", description: "登录后即可揭示出价", variant: "destructive" })
      return
    }
    if (!userHasBoundWallet(user)) {
      toast({ title: "请先绑定钱包", description: MSG_BIND_WALLET_FIRST, variant: "destructive" })
      return
    }
    if (!isConnected) {
      toast({ title: "未连接钱包", description: "请先连接钱包", variant: "destructive" })
      return
    }
    const boundReveal = user.wallet_address!.trim()
    if (!address || boundReveal.toLowerCase() !== address.toLowerCase()) {
      toast({
        title: "请使用已绑定的钱包",
        description: "当前连接的钱包与账号绑定不一致，请切换为绑定钱包后再揭示。",
        variant: "destructive",
      })
      return
    }
    if (!revealAmount || !revealSalt) {
      toast({ title: "输入缺失", description: "请输入原始出价金额和盐值", variant: "destructive" })
      return
    }

    setRevealTxStatus("pending")
    try {
      let auctionIdRaw: any = auction?.chain_auction_id
      if (!hasSyncedChainAuctionId(auctionIdRaw)) {
        // 揭示也可能遇到同步延迟：刷新一次拍卖详情再判断
        try {
          const refreshRes = await fetch(`/api/auctions/${(auction as any).id}`)
          const refreshData = await refreshRes.json()
          if (refreshData?.success && refreshData?.data) {
            setAuction(refreshData.data)
            auctionIdRaw = (refreshData.data as any).chain_auction_id
          }
        } catch (e) {
          console.warn("refresh auction for reveal failed:", e)
        }
      }
      if (!hasSyncedChainAuctionId(auctionIdRaw)) {
        throw new Error("拍卖尚未完成链上存证或链下同步，无法揭示出价")
      }
      const auctionId = Number(auctionIdRaw).toString()
 
        const txHash = await revealBidOnChain(auctionId, revealAmount, revealSalt)
        
        toast({
          title: "揭示交易已提交",
          description: "正在等待链上确认...",
        })

        // Sync to backend：承诺 ID 可能因换设备、清缓存、或出价后未写回 localStorage 而缺失，需多路解析
        let commitmentId: number | undefined

        const savedSalts = JSON.parse(localStorage.getItem("auction_salts") || "{}")
        const saved = savedSalts[auctionId]
        const fromStorage = saved?.commitmentId != null ? Number(saved.commitmentId) : NaN
        if (Number.isFinite(fromStorage) && fromStorage > 0) {
          commitmentId = fromStorage
        }

        if (!commitmentId && user && auction) {
          try {
            const freshBidsRes = await fetch(`/api/bids/${auction.id}`, { cache: "no-store" })
            const freshBidsJson = await freshBidsRes.json()
            const list: BidDB[] = freshBidsJson?.success && Array.isArray(freshBidsJson.data) ? freshBidsJson.data : bids
            const myBid = list.find((b) => b.bidder_id === user.id && b.status === "committed")
            if (myBid) commitmentId = myBid.id
          } catch (e) {
            console.warn("refresh bids for reveal sync failed:", e)
          }
        }

        if (!commitmentId && user && auction) {
          try {
            const crRes = await fetch(`/api/user/commitment-for-reveal?auction_id=${auction.id}`, {
              cache: "no-store",
            })
            const crJson = await crRes.json()
            const cid = crJson?.data?.commitment_id
            if (crJson?.success && cid != null && Number(cid) > 0) {
              commitmentId = Number(cid)
            }
          } catch (e) {
            console.warn("commitment-for-reveal fetch failed:", e)
          }
        }

        if (!commitmentId && user) {
          const myBid = bids.find((b) => b.bidder_id === user.id && b.status === "committed")
          if (myBid) commitmentId = myBid.id
        }

        const revealBody: Record<string, unknown> = {
          auction_id: auction.id,
          bid_amount: revealAmount,
          salt: revealSalt,
          tx_hash: txHash,
        }
        if (Number.isFinite(commitmentId) && (commitmentId as number) > 0) {
          revealBody.commitment_id = commitmentId
        }

        const res = await fetch("/api/reveals", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(revealBody),
        })
        const data = await res.json()
        if (!data.success) {
          console.error("Backend sync failed:", data.error)
          toast({
            title: "警告",
            description: "链上揭示成功，但同步数据库失败: " + (data.error || "未知错误"),
            variant: "default",
          })
        } else if (data.data?.already_synced) {
          toast({
            title: "链下已同步",
            description: "该揭示记录此前已写入，无需重复提交。",
            variant: "default",
          })
        } else {
          toast({
            title: "揭示成功!",
            description: "您的出价已成功同步到平台",
          })
        }
        
        setRevealTxStatus("success")
        await fetchAuctionData()
     } catch (error: any) {
      console.error("Reveal error:", error)
      setRevealTxStatus("failed")
      toast({
        title: "揭示失败",
        description: error.message || "交易失败",
        variant: "destructive",
      })
    } finally {
      setRevealTxStatus("idle")
    }
  }

  // Load saved salt if available for reveal
  useEffect(() => {
    if (auction && auction.status === "revealing" && hasSyncedChainAuctionId(auction.chain_auction_id)) {
      const auctionId = Number(auction.chain_auction_id).toString()
      const savedSalts = JSON.parse(localStorage.getItem("auction_salts") || "{}")
      const saved = savedSalts[auctionId]
      if (saved) {
        setRevealAmount(saved.amount)
        setRevealSalt(saved.salt)
      }
    }
  }, [auction])


  if (loading) {
    return (
      <div className="min-h-screen py-8">
        <div className="container mx-auto px-3 md:px-4">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
            <div className="space-y-4">
              <div className="aspect-square bg-muted rounded-lg animate-pulse" />
            </div>
            <div className="space-y-4">
              <div className="h-8 bg-muted rounded animate-pulse w-3/4" />
              <div className="h-4 bg-muted rounded animate-pulse w-full" />
              <div className="h-4 bg-muted rounded animate-pulse w-5/6" />
              <div className="grid grid-cols-2 gap-4 mt-6">
                <div className="h-24 bg-muted rounded animate-pulse" />
                <div className="h-24 bg-muted rounded animate-pulse" />
              </div>
            </div>
          </div>
        </div>
      </div>
    )
  }

  if (error || !auction) {
    return (
      <div className="min-h-screen py-8">
        <div className="container mx-auto px-3 md:px-4 max-w-2xl">
          <ErrorMessage message={error || "未找到该拍卖项目"} onRetry={fetchAuctionData} />
        </div>
      </div>
    )
  }

  return (
    <div className="min-h-screen py-8 animate-in fade-in duration-500">
      <div className="container mx-auto px-3 md:px-4">
        <Button asChild variant="ghost" className="mb-6 gap-2 hover:bg-muted transition-colors">
          <Link href="/auctions">
            <ChevronLeft className="h-4 w-4" />
            返回拍卖列表
          </Link>
        </Button>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
          <div>
            <Card className="overflow-hidden border-border bg-card hover:shadow-lg transition-shadow">
              <div className="relative aspect-square">
                <Image 
                  src={getIpfsUrl(auction.ipfs_hash)} 
                  alt={auction.title} 
                  fill 
                  className="object-cover" 
                  unoptimized
                />
                <div className="absolute top-4 right-4">
                  <Badge
                    variant={["bidding", "revealing"].includes(auction.status) ? "default" : "secondary"}
                    className={["bidding", "revealing"].includes(auction.status) ? "bg-accent text-accent-foreground" : ""}
                  >
                    {auction.status === "bidding"
                      ? "进行中"
                      : auction.status === "revealing"
                      ? "揭示期"
                      : auction.status === "pending"
                      ? "即将开始"
                      : "已结束"}
                  </Badge>
                </div>
              </div>
            </Card>
          </div>

          <div className="space-y-6">
            <div>
              <div className="flex items-center gap-2 mb-2">
                <Badge variant="outline">Blind Auction</Badge>
              </div>
              <h1 className="text-3xl md:text-4xl font-bold mb-4 text-balance">{auction.title}</h1>
              <p className="text-muted-foreground leading-relaxed text-pretty">{auction.description}</p>
            </div>

            <Separator />

            <div className="grid grid-cols-1 gap-4">
              <Card className="border-border bg-muted/50 hover:bg-muted/70 transition-colors">
                <CardContent className="p-4">
                  <p className="text-sm text-muted-foreground mb-1">起拍价</p>
                  <div className="flex items-center gap-1">
                    <span className="text-2xl font-bold">{auction.starting_price}</span>
                    <span className="text-muted-foreground">{TOKEN_SYMBOL}</span>
                  </div>
                </CardContent>
              </Card>
            </div>

            {auction.status === "bidding" && (
              <Card className="border-border bg-muted/50">
                <CardContent className="p-4">
                  <p className="text-sm text-muted-foreground mb-2">剩余时间</p>
                  <CountdownTimer
                    endTime={auction.bid_period_end}
                    onExpire={() => {
                      setAuction((prev) => (prev ? { ...prev, status: "revealing" } : prev))
                      void fetchAuctionData({ silent: true })
                    }}
                    className="text-lg"
                  />
                </CardContent>
              </Card>
            )}

            {auction.status === "revealing" && (
              <Card className="border-border bg-muted/50">
                <CardContent className="p-4">
                  <p className="text-sm text-muted-foreground mb-2">揭示期剩余时间</p>
                  <CountdownTimer
                    endTime={auction.reveal_period_end}
                    onExpire={() => {
                      setAuction((prev) => (prev ? { ...prev, status: "ended" } : prev))
                      void fetchAuctionData({ silent: true })
                    }}
                    className="text-lg"
                  />
                </CardContent>
              </Card>
            )}

            <Separator />

            {auction.status === "bidding" && (
              <Card className="border-accent/50 bg-accent/5">
                <CardHeader>
                  <CardTitle className="flex items-center gap-2">
                    <Hammer className="h-5 w-5 text-accent" />
                    参与竞拍
                  </CardTitle>
                </CardHeader>
                <CardContent className="space-y-4">
                  {!isLoggedIn ? (
                    <div className="text-center py-4">
                      <LogIn className="h-10 w-10 text-accent mx-auto mb-3" />
                      <p className="text-muted-foreground mb-4">请先登录以参与竞拍</p>
                      <Button asChild className="gap-2 bg-accent hover:bg-accent/90">
                        <a href="/login">前往登录</a>
                      </Button>
                    </div>
                  ) : !userHasBoundWallet(user) ? (
                    <div className="text-center py-4 space-y-3">
                      <p className="text-muted-foreground text-sm px-2">{MSG_BIND_WALLET_FIRST}</p>
                      <Button asChild className="gap-2 bg-accent hover:bg-accent/90">
                        <Link href="/profile">前往个人中心绑定钱包</Link>
                      </Button>
                    </div>
                  ) : !isConnected ? (
                    <div className="text-center py-4">
                      <p className="text-muted-foreground mb-4">请先连接钱包以参与竞拍</p>
                      <Button onClick={connect} className="gap-2 bg-accent hover:bg-accent/90">
                        连接钱包
                      </Button>
                    </div>
                  ) : user.wallet_address &&
                    address?.toLowerCase() !== user.wallet_address.toLowerCase() ? (
                    <div className="text-center py-4 space-y-3">
                      <p className="text-muted-foreground text-sm">
                        当前连接的钱包与账号绑定不一致。请切换为已绑定钱包：
                      </p>
                      <p className="font-mono text-xs bg-muted px-2 py-1 rounded inline-block">
                        {user.wallet_address.slice(0, 6)}…{user.wallet_address.slice(-4)}
                      </p>
                      <Button onClick={connect} variant="outline" className="gap-2">
                        重新连接钱包
                      </Button>
                    </div>
                  ) : (
                    <>
                      <div className="space-y-4">
                        <div className="space-y-2">
                          <Label htmlFor="bid-amount">出价金额 ({TOKEN_SYMBOL})</Label>
                          <Input
                            id="bid-amount"
                            type="number"
                            step="0.01"
                            placeholder="输入您的真实出价"
                            value={bidAmount}
                            onChange={(e) => {
                              setBidAmount(e.target.value)
                              setBidError("")
                            }}
                            disabled={isSubmitting}
                            className={`bg-background ${bidError ? "border-destructive" : ""}`}
                          />
                        </div>
                        
                        <div className="space-y-2">
                          <Label htmlFor="deposit-amount">押金金额 ({TOKEN_SYMBOL})</Label>
                          <Input
                            id="deposit-amount"
                            type="number"
                            step="0.01"
                            placeholder="必须 >= 出价金额"
                            value={depositAmount}
                            onChange={(e) => {
                              setDepositAmount(e.target.value)
                            }}
                            disabled={isSubmitting}
                            className="bg-background"
                          />
                          <p className="text-xs text-muted-foreground">
                            盲拍机制：押金需覆盖出价，多余部分将在揭示后退还。
                          </p>
                        </div>

                        {bidError && <InlineError message={bidError} />}
                      </div>

                      {txStatus !== "idle" && (
                        <div className="p-3 rounded-lg bg-muted animate-in fade-in duration-300">
                          <div className="flex items-center gap-2">
                            {txStatus === "pending" && (
                              <>
                                <Loader2 className="h-4 w-4 animate-spin text-accent" />
                                <span className="text-sm">交易处理中...</span>
                              </>
                            )}
                            {txStatus === "success" && (
                              <>
                                <Trophy className="h-4 w-4 text-accent" />
                                <span className="text-sm text-accent">承诺提交成功!</span>
                              </>
                            )}
                            {txStatus === "failed" && (
                              <>
                                <AlertCircle className="h-4 w-4 text-destructive" />
                                <span className="text-sm text-destructive">交易失败</span>
                              </>
                            )}
                          </div>
                          {generatedSalt && (
                             <div className="mt-2 p-2 bg-background border border-accent/20 rounded text-xs break-all">
                               <p className="font-bold mb-1 text-accent">请保存您的盐值 (Salt):</p>
                               {generatedSalt}
                               <p className="mt-1 text-muted-foreground">揭示阶段需要此盐值验证出价!</p>
                             </div>
                          )}
                          {txHash && (
                            <a
                              href={getExplorerTxUrl(txHash) || `https://etherscan.io/tx/${txHash}`}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="text-xs text-accent hover:underline flex items-center gap-1 mt-1"
                            >
                              查看交易
                              <ExternalLink className="h-3 w-3" />
                            </a>
                          )}
                        </div>
                      )}

                      <Button
                        onClick={handleCommitBid}
                        disabled={isSubmitting || !bidAmount || !depositAmount}
                        className="w-full gap-2 bg-accent hover:bg-accent/90 transition-all hover:scale-[1.02]"
                      >
                        {isSubmitting ? (
                          <>
                            <Loader2 className="h-4 w-4 animate-spin" />
                            处理中...
                          </>
                        ) : (
                          <>
                            <Hammer className="h-4 w-4" />
                            提交承诺 (Commit)
                          </>
                        )}
                      </Button>
                    </>
                  )}

                </CardContent>
              </Card>
            )}

            {auction.status === "revealing" && (
              <Card className="border-accent/50 bg-accent/5">
                <CardHeader>
                  <CardTitle className="flex items-center gap-2">
                    <ExternalLink className="h-5 w-5 text-accent" />
                    揭示出价
                  </CardTitle>
                </CardHeader>
                <CardContent className="space-y-4">
                  <p className="text-sm text-muted-foreground">竞价阶段已结束，请在揭示期内揭示您的出价。</p>

                  {!isLoggedIn ? (
                    <div className="text-center py-4">
                      <p className="text-muted-foreground mb-4">请先登录以揭示出价</p>
                      <Button asChild className="gap-2 bg-accent hover:bg-accent/90">
                        <a href="/login">前往登录</a>
                      </Button>
                    </div>
                  ) : !userHasBoundWallet(user) ? (
                    <div className="text-center py-4 space-y-3">
                      <p className="text-muted-foreground text-sm px-2">{MSG_BIND_WALLET_FIRST}</p>
                      <Button asChild className="gap-2 bg-accent hover:bg-accent/90">
                        <Link href="/profile">前往个人中心绑定钱包</Link>
                      </Button>
                    </div>
                  ) : !isConnected ? (
                    <div className="text-center py-4">
                      <p className="text-muted-foreground mb-4">请先连接钱包</p>
                      <Button onClick={connect} className="gap-2 bg-accent hover:bg-accent/90">
                        连接钱包
                      </Button>
                    </div>
                  ) : user?.wallet_address &&
                    address?.toLowerCase() !== user.wallet_address.toLowerCase() ? (
                    <div className="text-center py-4 space-y-3">
                      <p className="text-muted-foreground text-sm">请切换为已绑定钱包后再揭示。</p>
                      <p className="font-mono text-xs bg-muted px-2 py-1 rounded inline-block">
                        {user.wallet_address.slice(0, 6)}…{user.wallet_address.slice(-4)}
                      </p>
                      <Button onClick={connect} variant="outline" className="gap-2">
                        重新连接钱包
                      </Button>
                    </div>
                  ) : (
                    <>
                      <div className="space-y-2">
                        <Label htmlFor="reveal-amount">原始出价金额</Label>
                        <Input
                          id="reveal-amount"
                          value={revealAmount}
                          onChange={(e) => setRevealAmount(e.target.value)}
                          placeholder="输入您承诺时的出价"
                        />
                      </div>

                      <div className="space-y-2">
                        <Label htmlFor="reveal-salt">盐值 (Salt)</Label>
                        <Input
                          id="reveal-salt"
                          value={revealSalt}
                          onChange={(e) => setRevealSalt(e.target.value)}
                          placeholder="输入承诺时生成的盐值"
                        />
                      </div>

                      <Button
                        onClick={handleRevealBid}
                        disabled={revealTxStatus === "pending" || !revealAmount || !revealSalt}
                        className="w-full bg-accent hover:bg-accent/90"
                      >
                        {revealTxStatus === "pending" ? <Loader2 className="animate-spin" /> : "揭示出价 (Reveal)"}
                      </Button>
                    </>
                  )}
                </CardContent>
              </Card>
            )}

            <Card className="border-border bg-card">
              <CardHeader>
                <CardTitle>链上存证</CardTitle>
              </CardHeader>
              <CardContent className="space-y-3 text-sm">
                <div className="grid grid-cols-4 gap-2 items-start">
                  <span className="text-right font-medium text-muted-foreground">合约地址:</span>
                  <div className="col-span-3 font-mono break-all">{auction.contract_address || "-"}</div>
                </div>
                <div className="grid grid-cols-4 gap-2 items-start">
                  <span className="text-right font-medium text-muted-foreground">链上拍卖ID:</span>
                  <div className="col-span-3 font-mono break-all">{auction.chain_auction_id ?? "-"}</div>
                </div>
                <div className="grid grid-cols-4 gap-2 items-start">
                  <span className="text-right font-medium text-muted-foreground">交易哈希:</span>
                  <div className="col-span-3 font-mono break-all">
                    {auction.chain_tx_hash ? (
                      <a
                        href={getExplorerTxUrl(auction.chain_tx_hash) || `https://etherscan.io/tx/${auction.chain_tx_hash}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-accent hover:underline inline-flex items-center gap-1"
                      >
                        {auction.chain_tx_hash}
                        <ExternalLink className="h-3 w-3" />
                      </a>
                    ) : (
                      "-"
                    )}
                  </div>
                </div>
                <div className="grid grid-cols-4 gap-2 items-start">
                  <span className="text-right font-medium text-muted-foreground">规则摘要:</span>
                  <div className="col-span-3 font-mono break-all">{auction.rule_hash || "-"}</div>
                </div>
                <div className="grid grid-cols-4 gap-2 items-start">
                  <span className="text-right font-medium text-muted-foreground">IPFS CID:</span>
                  <div className="col-span-3 font-mono break-all">{auction.ipfs_proof_cid || "-"}</div>
                </div>
              </CardContent>
            </Card>

            {(auction.status === "ended" || auction.status === "settled") && (
              <Card className="border-border bg-card">
                <CardContent className="p-6 text-center">
                  <Trophy className="h-12 w-12 text-accent mx-auto mb-3" />
                  <h3 className="text-xl font-semibold mb-2">拍卖已结束</h3>
                  {(displayWinner || displayWinningBid) && (
                    <div className="space-y-2">
                      <p className="text-muted-foreground">获胜者</p>
                      <p className="font-mono text-sm bg-muted px-3 py-2 rounded-lg inline-block">
                        {displayWinner || "无人出价"}
                      </p>
                      {displayWinningBid && (
                        <>
                          <p className="text-muted-foreground mt-3">成交价</p>
                          <div className="flex items-center justify-center gap-2">
                            <span className="text-2xl font-bold">{displayWinningBid}</span>
                            <span className="text-muted-foreground">ETH</span>
                          </div>
                        </>
                      )}

                      {isCurrentUserWinner && (
                        <div className="mt-4 rounded-lg border border-border/60 bg-muted/20 p-3">
                          <p className="text-muted-foreground text-sm">我的藏品</p>
                          <p className="font-medium mt-1 text-sm">{auction.title}</p>
                          <p className="text-xs text-muted-foreground mt-1">
                            以您当前登录账号或已绑定钱包为准，该拍品归您所有
                          </p>
                        </div>
                      )}
                    </div>
                  )}
                </CardContent>
              </Card>
            )}

            <Separator />

            <Card className="border-border bg-card">
              <CardContent className="p-4">
                <div className="flex items-center gap-3">
                  <div className="h-10 w-10 rounded-full bg-accent/10 flex items-center justify-center">
                    <User className="h-5 w-5 text-accent" />
                  </div>
                  <div>
                    <p className="text-sm text-muted-foreground">创建者</p>
                    <p className="font-mono text-sm">{auction.auctioneer_username || "Unknown"}</p>
                  </div>
                </div>
              </CardContent>
            </Card>
          </div>
        </div>
      </div>
    </div>
  )
}
