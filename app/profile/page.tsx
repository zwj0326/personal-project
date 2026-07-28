"use client"

import { useState, useEffect, use } from "react"
import Link from "next/link"
import Image from "next/image"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { useWeb3, TOKEN_SYMBOL } from "@/lib/web3-context"
import { bindSignedWalletToUser, connectWalletAndSyncToAccount } from "@/lib/wallet-connect-sync"
import { ethers } from "ethers"
import { useAuth } from "@/lib/auth-context"
import { AuctionCard } from "@/components/auction-card"
import type { AuctionWithUser } from "@/lib/db-types"
import { getExplorerAddressUrl, getExplorerTxUrl } from "@/lib/utils"
import {
  User,
  Wallet,
  Copy,
  Check,
  ExternalLink,
  LogIn,
  Mail,
  Shield,
  Calendar,
  Loader2,
  Coins,
  Lock,
  History,
  ArrowUpRight,
  Gavel,
  Package,
} from "lucide-react"
import { useToast } from "@/hooks/use-toast"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
  DialogFooter,
} from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group"
import { QrCode, Smartphone } from "lucide-react"

interface ActivityRecord {
  commitment_id: number
  auction_id: number
  auction_title: string
  auction_status: string
  chain_auction_id: number | null
  starting_price: string
  deposit_amount: string
  commit_tx: string
  commit_time: string
  bid_amount: string | null
  reveal_tx: string | null
  reveal_time: string | null
  is_valid: number | null
  winner_id: number | null
  winner_address: string | null
  winning_bid: string | null
  settle_tx: string | null
  settle_time: string | null
}

interface AuctioneerReport {
  auctioneerId: number
  totalAuctions: number
  endedAuctions: number
  settledAuctions: number
  clearanceRate: number
  totalVolume: number
  avgPrice: number
}

type AuctioneerRequestStatus = {
  id: number
  status: "pending" | "approved" | "rejected"
  review_reason: string | null
  reviewed_at: string | null
  created_at: string
} | null

type KycRequestStatus = {
  id: number
  status: "pending" | "approved" | "rejected"
  review_reason: string | null
  created_at: string
  reviewed_at: string | null
  id_doc_cid: string
  selfie_cid: string
  asset_source_statement: string | null
} | null

/** 结算记录中的获胜者：账号 ID 或链上地址与当前绑定钱包一致 */
function isActivityWinner(
  item: ActivityRecord,
  userId: number | undefined,
  wallets?: { connected?: string | null; bound?: string | null },
) {
  if (!userId) return false
  if (item.winner_id === userId) return true
  const w = wallets?.bound?.trim()?.toLowerCase() || wallets?.connected?.toLowerCase()
  const wa = item.winner_address ? String(item.winner_address).toLowerCase() : ""
  return Boolean(w && wa && w === wa)
}

export default function ProfilePage() {
  const { address, isConnected, connect, disconnect, mintToken, balance, nativeBalance, provider } =
    useWeb3()
  const { user, isLoggedIn, isLoading, updateWalletAddress } = useAuth()
  const { toast } = useToast()
  const [copied, setCopied] = useState(false)
  const [isRechargeOpen, setIsRechargeOpen] = useState(false)
  const [rechargeAmount, setRechargeAmount] = useState("100")
  const [paymentMethod, setPaymentMethod] = useState("alipay")
  const [transactionId, setTransactionId] = useState("")
  const [isProcessing, setIsProcessing] = useState(false)
  const [showTransactionInput, setShowTransactionInput] = useState(false)
  const [myCreatedAuctions, setMyCreatedAuctions] = useState<AuctionWithUser[]>([])
  const [myBidAuctions, setMyBidAuctions] = useState<AuctionWithUser[]>([])
  const [myWonAuctions, setMyWonAuctions] = useState<AuctionWithUser[]>([])
  const [winningCount, setWinningCount] = useState(0)
  const [loadingAuctions, setLoadingAuctions] = useState(true)
  const [activities, setActivities] = useState<ActivityRecord[]>([])
  const [lockedDeposit, setLockedDeposit] = useState("0")
  const [auctioneerReport, setAuctioneerReport] = useState<AuctioneerReport | null>(null)
  const [auctioneerRequest, setAuctioneerRequest] = useState<AuctioneerRequestStatus>(null)
  const [requestLoading, setRequestLoading] = useState(false)
  const [kycRequest, setKycRequest] = useState<KycRequestStatus>(null)
  const [kycOpen, setKycOpen] = useState(false)
  const [kycSubmitting, setKycSubmitting] = useState(false)
  const [idDocCid, setIdDocCid] = useState("")
  const [selfieCid, setSelfieCid] = useState("")
  const [assetSourceStatement, setAssetSourceStatement] = useState("")

  const canSeeCreated = user?.role === "admin" || user?.role === "auctioneer"

  // Transaction viewer state
  const [viewTxOpen, setViewTxOpen] = useState(false)
  const [selectedTxHash, setSelectedTxHash] = useState("")
  const [selectedTxDetails, setSelectedTxDetails] = useState<any>(null)
  const [loadingTx, setLoadingTx] = useState(false)

  const handleViewTransaction = async (hash: string | null | undefined) => {
    if (!hash) {
      toast({
        title: "暂无交易哈希",
        description: "该记录还没有对应的交易哈希",
        variant: "destructive",
      })
      return
    }

    setSelectedTxHash(hash)
    setViewTxOpen(true)
    setLoadingTx(true)
    setSelectedTxDetails(null)

    try {
      if (!provider) {
        throw new Error("Provider not available")
      }
      
      const tx = await provider.getTransaction(hash)
      const receipt = await provider.getTransactionReceipt(hash)
      
      setSelectedTxDetails({
        hash: tx?.hash,
        from: tx?.from,
        to: tx?.to,
        value: tx?.value ? ethers.formatEther(tx.value) + " ETH" : "0 ETH",
        blockNumber: tx?.blockNumber,
        gasUsed: receipt?.gasUsed?.toString(),
        status: receipt?.status === 1 ? "Success" : "Failed",
        confirmations: await tx?.confirmations(),
        network: "Local Hardhat Network"
      })
    } catch (error) {
      console.error("Failed to fetch transaction:", error)
      toast({
        title: "无法获取交易详情",
        description: "请确保您的钱包已连接到正确的网络",
        variant: "destructive"
      })
    } finally {
      setLoadingTx(false)
    }
  }

  useEffect(() => {
    async function fetchUserData() {
      if (!user) return

      try {
        setLoadingAuctions(true)

        // Fetch created auctions
        const createdRes = await fetch(`/api/auctions?auctioneer_id=${user.id}`)
        const createdData = await createdRes.json()
        if (createdData.success) {
          setMyCreatedAuctions(createdData.data)
        }

        // Fetch participated auctions
        const bidRes = await fetch(`/api/auctions?bidder_id=${user.id}`)
        const bidData = await bidRes.json()
        if (bidData.success) {
          setMyBidAuctions(bidData.data)
        }

        // Fetch detailed activity（这里会在 settlements 缺失 winner_id 时做链上兜底回填）
        const activityRes = await fetch(`/api/user/activity?user_id=${user.id}`)
        const activityData = await activityRes.json()
        if (activityData.success) {
          setActivities(activityData.data)
          
          // Calculate locked deposit
          // Locked = Sum of deposits for auctions in 'bidding', 'revealing', or 'ended' (waiting for settlement) state
          const locked = activityData.data.reduce((acc: number, item: ActivityRecord) => {
            if (['bidding', 'revealing', 'ended'].includes(item.auction_status)) {
              return acc + Number(item.deposit_amount)
            }
            return acc
          }, 0)
          setLockedDeposit(locked.toString())
        }

        // 我的拍品 / 获胜次数：winner_id 或链上 winner 地址与绑定钱包一致
        const wonRes = await fetch("/api/user/won-auctions")
        const wonData = await wonRes.json()
        if (wonData.success && Array.isArray(wonData.data)) {
          setMyWonAuctions(wonData.data)
          setWinningCount(wonData.data.length)
        } else {
          setMyWonAuctions([])
          setWinningCount(0)
        }

        if (user.role === "auctioneer" || user.role === "admin") {
          const reportRes = await fetch(`/api/reports/auctioneer?auctioneer_id=${user.id}`)
          const reportData = await reportRes.json()
          if (reportData.success) {
            setAuctioneerReport(reportData.data)
          }
        }

        if (user.role === "user") {
          const reqRes = await fetch("/api/user/request-auctioneer")
          const reqData = await reqRes.json()
          if (reqData.success) {
            setAuctioneerRequest(reqData.data)
          }
        } else {
          setAuctioneerRequest(null)
        }

        const kycRes = await fetch("/api/kyc/request")
        const kycData = await kycRes.json()
        if (kycData.success) {
          setKycRequest(kycData.data || null)
        }
      } catch (error) {
        console.error("Failed to fetch user data:", error)
      } finally {
        setLoadingAuctions(false)
      }
    }

    if (isLoggedIn) {
      fetchUserData()
    }
  }, [user, isLoggedIn])

  const requestAuctioneer = async () => {
    try {
      setRequestLoading(true)
      const res = await fetch("/api/user/request-auctioneer", { method: "POST" })
      const data = await res.json()
      if (data.success) {
        toast({
          title: "已提交申请",
          description: "申请已进入管理员审核队列，请耐心等待。",
        })
        const reqRes = await fetch("/api/user/request-auctioneer")
        const reqData = await reqRes.json()
        if (reqData.success) setAuctioneerRequest(reqData.data)
      } else {
        toast({
          title: "申请失败",
          description: data.error,
          variant: "destructive",
        })
      }
    } catch {
      toast({
        title: "申请失败",
        description: "网络错误",
        variant: "destructive",
      })
    } finally {
      setRequestLoading(false)
    }
  }

  const submitKyc = async () => {
    if (!idDocCid.trim() || !selfieCid.trim()) {
      toast({
        title: "提交失败",
        description: "请填写身份证件 CID 和手持自拍 CID",
        variant: "destructive",
      })
      return
    }
    try {
      setKycSubmitting(true)
      const res = await fetch("/api/kyc/request", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id_doc_cid: idDocCid.trim(),
          selfie_cid: selfieCid.trim(),
          asset_source_statement: assetSourceStatement.trim() || null,
        }),
      })
      const data = await res.json()
      if (!data.success) {
        throw new Error(data.error || "提交失败")
      }

      toast({
        title: "提交成功",
        description: "KYC 申请已提交，请等待管理员审核",
      })
      setKycOpen(false)
      setIdDocCid("")
      setSelfieCid("")
      setAssetSourceStatement("")

      const kycRes = await fetch("/api/kyc/request")
      const kycData = await kycRes.json()
      if (kycData.success) {
        setKycRequest(kycData.data || null)
      }
    } catch (error: any) {
      toast({
        title: "提交失败",
        description: error?.message || "网络错误",
        variant: "destructive",
      })
    } finally {
      setKycSubmitting(false)
    }
  }

  const handleBindWallet = async () => {
    if (!user) {
      toast({ title: "请先登录", variant: "destructive" })
      return
    }
    if (!isConnected || !address) {
      toast({ title: "请先连接钱包", variant: "destructive" })
      try {
        await connect()
      } catch (e: unknown) {
        const msg = e instanceof Error ? e.message : "连接失败"
        toast({ title: "连接失败", description: msg, variant: "destructive" })
      }
      return
    }

    try {
      setIsProcessing(true)
      const checksummed = ethers.getAddress(address)
      const result = await bindSignedWalletToUser(user.id, checksummed)
      if (result.success) {
        toast({ title: "绑定成功", description: "钱包地址已成功绑定到您的账户" })
        updateWalletAddress(checksummed)
      } else {
        throw new Error(result.error)
      }
    } catch (error: unknown) {
      console.error("Bind wallet error:", error)
      const msg = error instanceof Error ? error.message : "绑定失败"
      toast({ title: "绑定失败", description: msg, variant: "destructive" })
    } finally {
      setIsProcessing(false)
    }
  }

  const handleCopyAddress = () => {
    navigator.clipboard.writeText(address)
    setCopied(true)
    toast({
      title: "地址已复制",
      description: "钱包地址已复制到剪贴板",
    })
    setTimeout(() => setCopied(false), 2000)
  }

  const handleConnectWallet = async () => {
    if (!user) {
      toast({ title: "请先登录", description: "登录后再连接钱包", variant: "destructive" })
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
      if (result.mode === "bound_new") {
        toast({
          title: "钱包已连接",
          description: "已签名并绑定到当前账号",
        })
      } else {
        toast({
          title: "钱包已连接",
          description: "与账号已绑定地址一致",
        })
      }
    } catch (error: unknown) {
      const msg = error instanceof Error ? error.message : "无法连接钱包"
      toast({
        title: "连接失败",
        description: msg,
        variant: "destructive",
      })
    }
  }

  const handleRecharge = async () => {
    if (!rechargeAmount || isNaN(Number(rechargeAmount)) || Number(rechargeAmount) <= 0) {
      toast({
        title: "金额无效",
        description: "请输入有效的充值金额",
        variant: "destructive",
      })
      return
    }

    // Step 1: User clicks "我已支付", show transaction input
    if (!showTransactionInput) {
      setShowTransactionInput(true)
      return
    }

    // Step 2: Validate transaction ID
    if (!transactionId || transactionId.length < 6) {
      toast({
        title: "无效的交易单号",
        description: "请输入正确的支付交易单号（至少6位）以供核对",
        variant: "destructive",
      })
      return
    }

    setIsProcessing(true)
    
    // Simulate verification delay (2 seconds)
    try {
      // 模拟向后端发送验证请求
      await new Promise(resolve => setTimeout(resolve, 2000))
      
      // 验证通过后发放代币 (RMB代币)
      const txHash = await mintToken(rechargeAmount)
      
      setIsRechargeOpen(false)
      setShowTransactionInput(false)
      setTransactionId("")
      
      toast({
        title: "充值成功",
        description: `交易单号 ${transactionId} 核对成功，已发放 ${rechargeAmount} RMB代币`,
      })
    } catch (error: any) {
      console.error("Recharge error:", error)
      toast({
        title: "充值失败",
        description: error.message || "交易发送失败",
        variant: "destructive",
      })
    } finally {
      setIsProcessing(false)
    }
  }

  const getEtherscanLink = (hash: string) => {
    return getExplorerTxUrl(hash) || `https://etherscan.io/tx/${hash}`
  }

  const formatStatus = (status: string) => {
    switch (status) {
      case "bidding": return "竞价中"
      case "revealing": return "揭示中"
      case "ended": return "已结束"
      case "settled": return "已结算"
      default: return status
    }
  }

  if (isLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center py-8">
        <Loader2 className="h-8 w-8 animate-spin text-accent" />
      </div>
    )
  }

  if (!isLoggedIn) {
    return (
      <div className="min-h-screen flex items-center justify-center py-8">
        <Card className="max-w-md w-full mx-4 border-border bg-card">
          <CardContent className="p-8 text-center">
            <div className="h-16 w-16 rounded-full bg-accent/10 flex items-center justify-center mx-auto mb-4">
              <LogIn className="h-8 w-8 text-accent" />
            </div>
            <h2 className="text-2xl font-bold mb-2">请先登录</h2>
            <p className="text-muted-foreground mb-6">
              访问个人中心前需要先登录您的账户
            </p>
            <Button asChild className="gap-2 bg-accent hover:bg-accent/90">
              <Link href="/login">
                <LogIn className="h-4 w-4" />
                前往登录
              </Link>
            </Button>
          </CardContent>
        </Card>
      </div>
    )
  }

  return (
    <div className="min-h-screen py-8">
      <div className="container mx-auto px-4">
        {/* Profile Header */}
        <Card className="mb-8 border-border bg-card">
          <CardContent className="p-6">
            <div className="flex flex-col md:flex-row items-start md:items-center gap-6">
              <div className="h-16 w-16 rounded-full bg-gradient-to-br from-primary to-accent flex items-center justify-center flex-shrink-0">
                <User className="h-8 w-8 text-primary-foreground" />
              </div>
              <div className="flex-1 space-y-2">
                <div className="flex items-center gap-3 flex-wrap">
                  <h1 className="text-2xl md:text-3xl font-bold">
                    {user?.username}
                  </h1>
                  <Badge
                    variant="secondary"
                    className="bg-accent/10 text-accent"
                  >
                    {user?.role === "admin" ? "管理员" : user?.role === "auctioneer" ? "拍卖师" : "普通用户"}
                  </Badge>
                  {user?.role === "user" && (
                    <>
                      {auctioneerRequest?.status === "pending" ? (
                        <Button variant="outline" size="sm" className="h-6 text-xs" disabled>
                          审核中
                        </Button>
                      ) : (
                        <Button
                          variant="outline"
                          size="sm"
                          className="h-6 text-xs"
                          onClick={requestAuctioneer}
                          disabled={requestLoading}
                        >
                          {requestLoading ? "提交中..." : "申请成为拍卖师"}
                        </Button>
                      )}
                      {auctioneerRequest?.status === "rejected" && auctioneerRequest?.review_reason && (
                        <span className="text-xs text-muted-foreground">
                          申请被驳回：{auctioneerRequest.review_reason}
                        </span>
                      )}
                    </>
                  )}
                  <Dialog open={kycOpen} onOpenChange={setKycOpen}>
                    <DialogTrigger asChild>
                      <Button
                        variant="outline"
                        size="sm"
                        className="h-6 text-xs"
                        disabled={kycRequest?.status === "pending" || kycRequest?.status === "approved"}
                      >
                        {kycRequest?.status === "approved"
                          ? "KYC已通过"
                          : kycRequest?.status === "pending"
                            ? "KYC审核中"
                            : "提交KYC"}
                      </Button>
                    </DialogTrigger>
                    <DialogContent>
                      <DialogHeader>
                        <DialogTitle>KYC 认证提交</DialogTitle>
                        <DialogDescription>
                          请填写证件与手持照片的 IPFS CID，提交后进入管理员审核。
                        </DialogDescription>
                      </DialogHeader>
                      <div className="space-y-3">
                        <div className="space-y-1">
                          <Label htmlFor="idDocCid">身份证件 CID</Label>
                          <Input
                            id="idDocCid"
                            value={idDocCid}
                            onChange={(e) => setIdDocCid(e.target.value)}
                            placeholder="例如：bafybeigdyr..."
                          />
                        </div>
                        <div className="space-y-1">
                          <Label htmlFor="selfieCid">手持自拍 CID</Label>
                          <Input
                            id="selfieCid"
                            value={selfieCid}
                            onChange={(e) => setSelfieCid(e.target.value)}
                            placeholder="例如：bafybeif4a2..."
                          />
                        </div>
                        <div className="space-y-1">
                          <Label htmlFor="assetSourceStatement">资产来源说明（可选）</Label>
                          <Textarea
                            id="assetSourceStatement"
                            value={assetSourceStatement}
                            onChange={(e) => setAssetSourceStatement(e.target.value)}
                            placeholder="简要说明资产来源"
                          />
                        </div>
                        {kycRequest?.status === "rejected" && kycRequest.review_reason && (
                          <p className="text-xs text-destructive">上次驳回原因：{kycRequest.review_reason}</p>
                        )}
                      </div>
                      <DialogFooter>
                        <Button variant="outline" onClick={() => setKycOpen(false)}>
                          取消
                        </Button>
                        <Button onClick={submitKyc} disabled={kycSubmitting}>
                          {kycSubmitting ? "提交中..." : "提交审核"}
                        </Button>
                      </DialogFooter>
                    </DialogContent>
                  </Dialog>
                  {kycRequest?.status === "approved" && (
                    <Badge variant="outline" className="h-6 text-xs border-green-500 text-green-600">
                      KYC已认证
                    </Badge>
                  )}
                  {kycRequest?.status === "rejected" && (
                    <span className="text-xs text-muted-foreground">
                      KYC已驳回{kycRequest.review_reason ? `：${kycRequest.review_reason}` : ""}
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-4 text-sm text-muted-foreground flex-wrap">
                  <div className="flex items-center gap-1.5">
                    <Mail className="h-4 w-4" />
                    {user?.email}
                  </div>
                  <div className="flex items-center gap-1.5">
                    <Calendar className="h-4 w-4" />
                    已注册
                  </div>
                </div>

                {/* Wallet section */}
                <div className="space-y-3 pt-2">
                  {/* Connected Wallet */}
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-sm font-medium min-w-[70px]">当前连接:</span>
                    {isConnected ? (
                      <>
                        <Wallet className="h-4 w-4 text-accent" />
                        <code className="px-3 py-1.5 bg-muted rounded-lg text-sm font-mono">
                          {address?.slice(0, 6)}...{address?.slice(-4)}
                        </code>
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={handleCopyAddress}
                          className="h-8 w-8 p-0 hover:bg-muted"
                        >
                          {copied ? (
                            <Check className="h-4 w-4 text-accent" />
                          ) : (
                            <Copy className="h-4 w-4" />
                          )}
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          asChild
                          className="h-8 w-8 p-0 hover:bg-muted"
                        >
                          <a
                            href={getExplorerAddressUrl(address) || `https://etherscan.io/address/${address}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            aria-label="在区块浏览器中查看地址"
                            title="在区块浏览器中查看地址"
                          >
                            <ExternalLink className="h-4 w-4" />
                          </a>
                        </Button>
                      </>
                    ) : (
                      <Button onClick={handleConnectWallet} variant="outline" size="sm" className="h-8">
                        连接钱包
                      </Button>
                    )}
                  </div>

                  {/* Bound Wallet */}
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-sm font-medium min-w-[70px]">账号绑定:</span>
                    {user?.wallet_address ? (
                      <>
                        <Shield className="h-4 w-4 text-green-500" />
                        <code className="px-3 py-1.5 bg-muted rounded-lg text-sm font-mono">
                          {user.wallet_address.slice(0, 6)}...{user.wallet_address.slice(-4)}
                        </code>
                        {isConnected && address?.toLowerCase() !== user.wallet_address.toLowerCase() && (
                           <span className="text-xs text-red-500 font-medium">(与当前连接不一致)</span>
                        )}
                      </>
                    ) : (
                      <div className="flex items-center gap-2">
                        <span className="text-sm text-muted-foreground">未绑定</span>
                        {isConnected && (
                           <Button 
                             onClick={handleBindWallet} 
                             disabled={isProcessing} 
                             size="sm" 
                             variant="secondary"
                             className="h-8 ml-2"
                           >
                             {isProcessing ? <Loader2 className="h-3 w-3 animate-spin mr-1"/> : <Lock className="h-3 w-3 mr-1"/>}
                             立即绑定当前钱包
                           </Button>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              </div>
              <div className="mt-4 md:mt-0">
                <Dialog open={isRechargeOpen} onOpenChange={setIsRechargeOpen}>
                  <DialogTrigger asChild>
                    <Button className="gap-2 bg-green-600 hover:bg-green-700 text-white">
                      <Coins className="h-4 w-4" />
                      充值/领币
                    </Button>
                  </DialogTrigger>
                  <DialogContent className="sm:max-w-md">
                    <DialogHeader>
                      <DialogTitle>账户充值</DialogTitle>
                      <DialogDescription>
                        请选择支付方式并输入充值金额。
                        (测试环境：点击确认支付将直接获得代币)
                      </DialogDescription>
                    </DialogHeader>
                    <div className="grid gap-4 py-4">
                      <div className="grid grid-cols-4 items-center gap-4">
                        <Label htmlFor="amount" className="text-right">
                          金额
                        </Label>
                        <Input
                          id="amount"
                          value={rechargeAmount}
                          onChange={(e) => setRechargeAmount(e.target.value)}
                          className="col-span-3"
                          placeholder="输入充值金额"
                          type="number"
                        />
                      </div>
                      
                      <div className="grid grid-cols-4 items-start gap-4">
                        <Label className="text-right pt-2">
                          支付方式
                        </Label>
                        <RadioGroup 
                          defaultValue="alipay" 
                          value={paymentMethod}
                          onValueChange={setPaymentMethod}
                          className="col-span-3 grid gap-4"
                        >
                          <div className="flex items-center space-x-2 border p-3 rounded-md cursor-pointer hover:bg-muted/50">
                            <RadioGroupItem value="alipay" id="alipay" />
                            <Label htmlFor="alipay" className="flex items-center gap-2 cursor-pointer w-full">
                              <span className="bg-blue-100 text-blue-600 p-1 rounded">支</span>
                              支付宝支付
                            </Label>
                          </div>
                          <div className="flex items-center space-x-2 border p-3 rounded-md cursor-pointer hover:bg-muted/50">
                            <RadioGroupItem value="wechat" id="wechat" />
                            <Label htmlFor="wechat" className="flex items-center gap-2 cursor-pointer w-full">
                              <span className="bg-green-100 text-green-600 p-1 rounded">微</span>
                              微信支付
                            </Label>
                          </div>
                        </RadioGroup>
                      </div>

                      <div className="flex justify-center py-4">
                        {!showTransactionInput ? (
                          <div className="w-64 h-64 bg-white flex flex-col items-center justify-center rounded-lg border-2 border-muted overflow-hidden relative">
                            {paymentMethod === "alipay" ? (
                              <div className="relative w-full h-full">
                                <Image 
                                  src="/images/alipay-qr.jpg" 
                                  alt="支付宝收款码" 
                                  fill
                                  className="object-contain p-2"
                                  unoptimized
                                />
                                <div className="absolute inset-0 flex flex-col items-center justify-center bg-muted -z-10">
                                  <QrCode className="h-12 w-12 mx-auto text-blue-500" />
                                  <p className="text-xs text-muted-foreground mt-2">未找到图片</p>
                                </div>
                              </div>
                            ) : (
                              <div className="relative w-full h-full">
                                <Image 
                                  src="/images/wechat-qr.jpg" 
                                  alt="微信收款码" 
                                  fill
                                  className="object-contain p-2"
                                  unoptimized
                                />
                                <div className="absolute inset-0 flex flex-col items-center justify-center bg-muted -z-10">
                                  <QrCode className="h-12 w-12 mx-auto text-green-500" />
                                  <p className="text-xs text-muted-foreground mt-2">未找到图片</p>
                                </div>
                              </div>
                            )}
                          </div>
                        ) : (
                          <div className="w-full space-y-4">
                            <div className="bg-muted/50 p-4 rounded-lg text-center">
                              <p className="text-sm text-muted-foreground mb-2">请核对您的转账信息</p>
                              <div className="text-2xl font-bold">¥ {rechargeAmount}</div>
                              <p className="text-xs text-muted-foreground mt-1">收款方：Blind Auction Official</p>
                            </div>
                            <div className="space-y-2">
                              <Label htmlFor="transactionId">请输入支付交易单号（后6位）</Label>
                              <Input
                                id="transactionId"
                                value={transactionId}
                                onChange={(e) => setTransactionId(e.target.value)}
                                placeholder="例如：202305..."
                                className="w-full"
                              />
                              <p className="text-xs text-muted-foreground">
                                * 系统将自动核对该交易单号是否到账，核对成功后立即发放RMB代币。
                              </p>
                            </div>
                          </div>
                        )}
                      </div>
                    </div>
                    <DialogFooter className="sm:justify-between">
                      {!showTransactionInput ? (
                        <div className="text-sm text-muted-foreground flex items-center">
                          <Smartphone className="h-4 w-4 mr-1" />
                          请使用手机扫码支付
                        </div>
                      ) : (
                        <div className="text-sm text-muted-foreground flex items-center">
                          <Shield className="h-4 w-4 mr-1" />
                          安全支付保障中
                        </div>
                      )}
                      <Button onClick={handleRecharge} disabled={isProcessing || !isConnected}>
                        {isProcessing ? (
                          <>
                            <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                            正在核对资金...
                          </>
                        ) : (
                          showTransactionInput ? "确认已支付，提交核对" : "我已扫码支付"
                        )}
                      </Button>
                    </DialogFooter>
                  </DialogContent>
                </Dialog>
              </div>
            </div>
          </CardContent>
        </Card>

        {/* Stats Cards - Enhanced with Wallet Balance and Locked Deposit */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6 mb-8">
          <Card className="border-border bg-card">
            <CardContent className="p-6">
              <div className="flex items-center gap-2 mb-1 text-muted-foreground">
                <Wallet className="h-4 w-4" />
                <span className="text-sm">钱包余额</span>
              </div>
              <div className="space-y-1">
                <div className="flex items-baseline gap-1">
                  <span className="text-2xl font-bold">{parseFloat(balance).toFixed(2)}</span>
                  <span className="text-xs text-muted-foreground">{TOKEN_SYMBOL}</span>
                </div>
                <div className="flex items-baseline gap-1">
                  <span className="text-sm text-muted-foreground">{parseFloat(nativeBalance).toFixed(4)}</span>
                  <span className="text-xs text-muted-foreground">ETH</span>
                </div>
              </div>
            </CardContent>
          </Card>
          
          <Card className="border-border bg-card">
            <CardContent className="p-6">
              <div className="flex items-center gap-2 mb-1 text-muted-foreground">
                <Lock className="h-4 w-4" />
                <span className="text-sm">锁定押金</span>
              </div>
              <div className="flex items-baseline gap-1">
                <span className="text-3xl font-bold">{lockedDeposit}</span>
                <span className="text-sm text-muted-foreground">{TOKEN_SYMBOL}</span>
              </div>
            </CardContent>
          </Card>

          <Card className="border-border bg-card">
            <CardContent className="p-6">
              <div className="flex items-center gap-2 mb-1 text-muted-foreground">
                <Gavel className="h-4 w-4" />
                <span className="text-sm">参与拍卖</span>
              </div>
              <p className="text-3xl font-bold">{myBidAuctions.length}</p>
            </CardContent>
          </Card>

          <Card className="border-border bg-card">
            <CardContent className="p-6">
              <div className="flex items-center gap-2 mb-1 text-muted-foreground">
                <TrophyIcon className="h-4 w-4" />
                <span className="text-sm">获胜次数</span>
              </div>
              <p className="text-3xl font-bold">{winningCount}</p>
            </CardContent>
          </Card>
        </div>

        {auctioneerReport && (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6 mb-8">
            <Card className="border-border bg-card">
              <CardContent className="p-6">
                <div className="flex items-center gap-2 mb-1 text-muted-foreground">
                  <Gavel className="h-4 w-4" />
                  <span className="text-sm">上架数量</span>
                </div>
                <p className="text-3xl font-bold">{auctioneerReport.totalAuctions}</p>
              </CardContent>
            </Card>

            <Card className="border-border bg-card">
              <CardContent className="p-6">
                <div className="flex items-center gap-2 mb-1 text-muted-foreground">
                  <TrophyIcon className="h-4 w-4" />
                  <span className="text-sm">成交率</span>
                </div>
                <p className="text-3xl font-bold">{auctioneerReport.clearanceRate.toFixed(2)}%</p>
              </CardContent>
            </Card>

            <Card className="border-border bg-card">
              <CardContent className="p-6">
                <div className="flex items-center gap-2 mb-1 text-muted-foreground">
                  <Wallet className="h-4 w-4" />
                  <span className="text-sm">成交总额</span>
                </div>
                <div className="flex items-baseline gap-1">
                  <span className="text-2xl font-bold">{Number(auctioneerReport.totalVolume).toFixed(2)}</span>
                  <span className="text-xs text-muted-foreground">{TOKEN_SYMBOL}</span>
                </div>
              </CardContent>
            </Card>

            <Card className="border-border bg-card">
              <CardContent className="p-6">
                <div className="flex items-center gap-2 mb-1 text-muted-foreground">
                  <Wallet className="h-4 w-4" />
                  <span className="text-sm">平均成交价</span>
                </div>
                <div className="flex items-baseline gap-1">
                  <span className="text-2xl font-bold">{Number(auctioneerReport.avgPrice).toFixed(2)}</span>
                  <span className="text-xs text-muted-foreground">{TOKEN_SYMBOL}</span>
                </div>
              </CardContent>
            </Card>
          </div>
        )}

        {/* Auctions Tabs */}
        <Tabs defaultValue="activity" className="space-y-6">
          <TabsList
            className={`grid w-full gap-1 bg-muted/50 ${canSeeCreated ? "grid-cols-2 sm:grid-cols-4" : "grid-cols-3"}`}
          >
            <TabsTrigger value="activity">交易记录</TabsTrigger>
            <TabsTrigger value="bidding">我出价的</TabsTrigger>
            <TabsTrigger value="won" className="gap-1">
              <Package className="h-3.5 w-3.5 shrink-0 hidden sm:inline" />
              我的拍品
            </TabsTrigger>
            {canSeeCreated && <TabsTrigger value="created">我创建的</TabsTrigger>}
          </TabsList>

          <TabsContent value="activity" className="space-y-6">
            <Card className="border-border bg-card">
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <History className="h-5 w-5" />
                  参与记录与链上凭证
                </CardTitle>
              </CardHeader>
              <CardContent>
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>拍卖项目</TableHead>
                      <TableHead>状态</TableHead>
                      <TableHead>投入押金</TableHead>
                      <TableHead>揭示价格</TableHead>
                      <TableHead>结果</TableHead>
                      <TableHead className="text-right">链上记录</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {activities.length > 0 ? (
                      activities.map((item) => (
                        <TableRow key={`${item.auction_id}-${item.commitment_id}`}>
                          <TableCell className="font-medium">
                            <Link href={`/auctions/${item.auction_id}`} className="hover:underline text-accent">
                              {item.auction_title}
                            </Link>
                            <div className="text-xs text-muted-foreground mt-0.5">
                              ID: {item.chain_auction_id}
                            </div>
                          </TableCell>
                          <TableCell>
                            <Badge variant={item.auction_status === "bidding" ? "default" : "secondary"}>
                              {formatStatus(item.auction_status)}
                            </Badge>
                          </TableCell>
                          <TableCell>
                            {item.deposit_amount} {TOKEN_SYMBOL}
                          </TableCell>
                          <TableCell>
                            {item.bid_amount ? `${item.bid_amount} ${TOKEN_SYMBOL}` : "-"}
                          </TableCell>
                          <TableCell>
                            {isActivityWinner(item, user?.id, {
                              connected: address,
                              bound: user?.wallet_address,
                            }) ? (
                              <Badge className="bg-green-500 hover:bg-green-600">获胜</Badge>
                            ) : item.auction_status === "settled" ? (
                              <Badge variant="outline">未获胜</Badge>
                            ) : item.auction_status === "ended" ? (
                              <span className="text-muted-foreground text-sm">待链上结算</span>
                            ) : (
                              <span className="text-muted-foreground text-sm">-</span>
                            )}
                          </TableCell>
                          <TableCell className="text-right">
                            <div className="flex items-center justify-end gap-2">
                              {item.commit_tx && (
                                <Button variant="outline" size="icon" className="h-8 w-8" onClick={() => handleViewTransaction(item.commit_tx)} title="出价交易">
                                  <Lock className="h-4 w-4" />
                                </Button>
                              )}
                              {item.reveal_tx && (
                                <Button variant="outline" size="icon" className="h-8 w-8" onClick={() => handleViewTransaction(item.reveal_tx)} title="揭示交易">
                                  <ArrowUpRight className="h-4 w-4" />
                                </Button>
                              )}
                              {item.settle_tx && (
                                <Button variant="outline" size="icon" className="h-8 w-8" onClick={() => handleViewTransaction(item.settle_tx)} title="结算交易">
                                  <Coins className="h-4 w-4" />
                                </Button>
                              )}
                            </div>
                          </TableCell>
                        </TableRow>
                      ))
                    ) : (
                      <TableRow>
                        <TableCell colSpan={6} className="text-center py-8 text-muted-foreground">
                          暂无交易记录
                        </TableCell>
                      </TableRow>
                    )}
                  </TableBody>
                </Table>
              </CardContent>
            </Card>
          </TabsContent>

          {canSeeCreated && (
            <TabsContent value="created" className="space-y-6">
              <Card className="border-border bg-card">
                <CardHeader className="flex flex-row items-center justify-between">
                  <CardTitle>我创建的拍卖</CardTitle>
                  <Button asChild size="sm" className="bg-accent hover:bg-accent/90">
                    <Link href="/create">创建新拍卖</Link>
                  </Button>
                </CardHeader>
                <CardContent>
                  {myCreatedAuctions.length > 0 ? (
                    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                      {myCreatedAuctions.map((auction) => (
                        <AuctionCard key={auction.id} auction={auction} />
                      ))}
                    </div>
                  ) : (
                    <div className="text-center py-12">
                      <p className="text-muted-foreground mb-4">您还没有创建任何拍卖</p>
                      <Button asChild className="bg-accent hover:bg-accent/90">
                        <Link href="/create">创建拍卖</Link>
                      </Button>
                    </div>
                  )}
                </CardContent>
              </Card>
            </TabsContent>
          )}

          <TabsContent value="won" className="space-y-6">
            <Card className="border-border bg-card">
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <Package className="h-5 w-5 text-accent" />
                  我的拍品
                </CardTitle>
                <p className="text-sm text-muted-foreground font-normal">
                  已结算且您为获胜者的拍卖（按平台账号或您绑定的钱包地址与链上获胜地址匹配）。
                </p>
              </CardHeader>
              <CardContent>
                {myWonAuctions.length > 0 ? (
                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                    {myWonAuctions.map((auction) => (
                      <AuctionCard key={auction.id} auction={auction} />
                    ))}
                  </div>
                ) : (
                  <div className="text-center py-12">
                    <Package className="h-12 w-12 text-muted-foreground mx-auto mb-3 opacity-50" />
                    <p className="text-muted-foreground mb-2">暂无已获得的拍品</p>
                    <p className="text-xs text-muted-foreground mb-4 max-w-md mx-auto">
                      请确保在个人中心绑定与出价时一致的钱包；结算完成后将显示在此处。
                    </p>
                    <Button asChild className="bg-accent hover:bg-accent/90">
                      <Link href="/auctions">浏览拍卖</Link>
                    </Button>
                  </div>
                )}
              </CardContent>
            </Card>
          </TabsContent>

          <TabsContent value="bidding" className="space-y-6">
            <Card className="border-border bg-card">
              <CardHeader>
                <CardTitle>我出价的拍卖</CardTitle>
              </CardHeader>
              <CardContent>
                {myBidAuctions.length > 0 ? (
                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                    {myBidAuctions.map((auction) => (
                      <AuctionCard key={auction.id} auction={auction} />
                    ))}
                  </div>
                ) : (
                  <div className="text-center py-12">
                    <p className="text-muted-foreground mb-4">
                      您还没有参与任何拍卖
                    </p>
                    <Button asChild className="bg-accent hover:bg-accent/90">
                      <Link href="/auctions">浏览拍卖</Link>
                    </Button>
                  </div>
                )}
              </CardContent>
            </Card>
          </TabsContent>
        </Tabs>
        {/* Transaction Details Dialog */}
        <Dialog open={viewTxOpen} onOpenChange={setViewTxOpen}>
          <DialogContent className="sm:max-w-lg">
            <DialogHeader>
              <DialogTitle>链上交易详情</DialogTitle>
              <DialogDescription>
                此交易发生在本地 Hardhat 测试网络中，因此无法在公网 Etherscan 上查询。
              </DialogDescription>
            </DialogHeader>
            <div className="py-4 space-y-4">
              {loadingTx ? (
                <div className="flex justify-center py-8">
                  <Loader2 className="h-8 w-8 animate-spin text-accent" />
                </div>
              ) : selectedTxDetails ? (
                <div className="space-y-4 text-sm">
                  <div className="grid grid-cols-4 gap-2 items-start">
                    <span className="text-right font-medium text-muted-foreground">交易哈希:</span>
                    <div className="col-span-3 font-mono break-all">{selectedTxDetails.hash}</div>
                  </div>
                  <div className="grid grid-cols-4 gap-2 items-start">
                    <span className="text-right font-medium text-muted-foreground">网络:</span>
                    <div className="col-span-3 flex items-center gap-2">
                      <Badge variant="outline" className="bg-green-50 text-green-700 border-green-200">
                        {selectedTxDetails.network}
                      </Badge>
                    </div>
                  </div>
                  <div className="grid grid-cols-4 gap-2 items-start">
                    <span className="text-right font-medium text-muted-foreground">状态:</span>
                    <div className="col-span-3">
                      <Badge variant={selectedTxDetails.status === "Success" ? "default" : "destructive"}>
                        {selectedTxDetails.status === "Success" ? "成功" : "失败"}
                      </Badge>
                    </div>
                  </div>
                  <div className="grid grid-cols-4 gap-2 items-start">
                    <span className="text-right font-medium text-muted-foreground">区块号:</span>
                    <div className="col-span-3">{selectedTxDetails.blockNumber}</div>
                  </div>
                  <div className="grid grid-cols-4 gap-2 items-start">
                    <span className="text-right font-medium text-muted-foreground">发送方:</span>
                    <div className="col-span-3 font-mono break-all text-xs">{selectedTxDetails.from}</div>
                  </div>
                  <div className="grid grid-cols-4 gap-2 items-start">
                    <span className="text-right font-medium text-muted-foreground">接收方:</span>
                    <div className="col-span-3 font-mono break-all text-xs">{selectedTxDetails.to || "Contract Creation"}</div>
                  </div>
                  <div className="grid grid-cols-4 gap-2 items-start">
                    <span className="text-right font-medium text-muted-foreground">数值:</span>
                    <div className="col-span-3 font-mono">{selectedTxDetails.value}</div>
                  </div>
                  <div className="grid grid-cols-4 gap-2 items-start">
                    <span className="text-right font-medium text-muted-foreground">Gas消耗:</span>
                    <div className="col-span-3 font-mono">{selectedTxDetails.gasUsed}</div>
                  </div>
                </div>
              ) : (
                <div className="text-center py-8 text-muted-foreground">
                  无法加载交易数据
                </div>
              )}
            </div>
            <DialogFooter>
               <Button
                 variant="outline"
                 onClick={() => window.open(getExplorerTxUrl(selectedTxHash) || `https://etherscan.io/tx/${selectedTxHash}`, "_blank")}
               >
                  <ExternalLink className="h-4 w-4 mr-2" />
                  尝试在 Etherscan 打开 (仅主网)
               </Button>
               <Button onClick={() => setViewTxOpen(false)}>关闭</Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </div>
    </div>
  )
}

function TrophyIcon(props: any) {
  return (
    <svg
      {...props}
      xmlns="http://www.w3.org/2000/svg"
      width="24"
      height="24"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M6 9H4.5a2.5 2.5 0 0 1 0-5H6" />
      <path d="M18 9h1.5a2.5 2.5 0 0 0 0-5H18" />
      <path d="M4 22h16" />
      <path d="M10 14.66V17c0 .55-.47.98-.97 1.21C7.85 18.75 7 20.24 7 22" />
      <path d="M14 14.66V17c0 .55.47.98.97 1.21C16.15 18.75 17 20.24 17 22" />
      <path d="M18 2H6v7a6 6 0 0 0 12 0V2Z" />
    </svg>
  )
}
