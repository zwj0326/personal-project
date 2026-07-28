"use client"

import type React from "react"
import { Suspense, useEffect, useState } from "react"
import { useRouter, useSearchParams } from "next/navigation"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { useToast } from "@/hooks/use-toast"
import { InlineError } from "@/components/error-message"
import { validateAuctionForm } from "@/lib/form-validation"
import { useAuth } from "@/lib/auth-context"
import { Hammer, Upload, Loader2, Info, LogIn } from "lucide-react"
import type { AuctionFormData } from "@/lib/types"
import { getIpfsUrl } from "@/lib/utils"

export default function CreateAuctionPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen flex items-center justify-center py-8">
          <Loader2 className="h-8 w-8 animate-spin text-accent" />
        </div>
      }
    >
      <CreateAuctionPageInner />
    </Suspense>
  )
}

function CreateAuctionPageInner() {
  const router = useRouter()
  const searchParams = useSearchParams()
  const { toast } = useToast()
  const { user, isLoggedIn, isLoading: authLoading } = useAuth()

  const editIdParam = searchParams.get("edit")
  const editId = editIdParam ? Number(editIdParam) : null
  const [currentId, setCurrentId] = useState<number | null>(editId)

  const [formData, setFormData] = useState<AuctionFormData>({
    name: "",
    description: "",
    imageUrl: "",
    startingPrice: "",
    duration: 24,
    category: "",
  })
  
  const [selectedFile, setSelectedFile] = useState<File | null>(null)
  const [proofFile, setProofFile] = useState<File | null>(null)
  const [ipfsHash, setIpfsHash] = useState<string>("")
  const [proofCid, setProofCid] = useState<string>("")
  const [isUploadingProof, setIsUploadingProof] = useState(false)
  const [depositRate, setDepositRate] = useState("10.00")
  const [minIncrement, setMinIncrement] = useState("0.00")
  const [bidHours, setBidHours] = useState(24)
  const [revealHours, setRevealHours] = useState(24)
  /** 测试：投标期 + 揭示期各 3 分钟（链上与库内秒数字段） */
  const [testThreeMinutePhases, setTestThreeMinutePhases] = useState(false)
  const [feeRate, setFeeRate] = useState<string>("0.02")

  const [errors, setErrors] = useState<Record<string, string>>({})
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [imagePreview, setImagePreview] = useState("")

  const categories = ["NFT", "虚拟地产", "艺术品", "收藏品", "其他"]
  const durations = [
    { value: 24, label: "1天" },
    { value: 72, label: "3天" },
    { value: 168, label: "7天" },
    { value: 336, label: "14天" },
  ]

  useEffect(() => {
    async function loadFeeRate() {
      try {
        const res = await fetch("/api/admin/config")
        const data = await res.json()
        if (data.success && data.data?.config?.fee_rate != null) {
          setFeeRate(String(Number(data.data.config.fee_rate)))
        }
      } catch {}
    }
    loadFeeRate()
  }, [])

  useEffect(() => {
    async function loadEdit() {
      if (!currentId) return
      try {
        const res = await fetch(`/api/auctions/${currentId}`)
        const data = await res.json()
        if (!data.success) {
          throw new Error(data.error || "加载拍卖失败")
        }
        setFormData((prev) => ({
          ...prev,
          name: data.data.title ?? "",
          description: data.data.description ?? "",
          startingPrice: String(data.data.starting_price ?? ""),
          category: data.data.category ?? "",
        }))
        setDepositRate(String(data.data.deposit_rate ?? "10.00"))
        setMinIncrement(String(data.data.min_increment ?? "0.00"))
        setBidHours(Number(data.data.bid_hours ?? 24))
        setRevealHours(Number(data.data.reveal_hours ?? 24))
        const bds = Number(data.data.bid_duration_seconds)
        const rds = Number(data.data.reveal_duration_seconds)
        setTestThreeMinutePhases(bds === 180 && rds === 180)
        setIpfsHash(String(data.data.ipfs_hash ?? ""))
        setProofCid(String(data.data.ipfs_proof_cid ?? ""))
        if (data.data.ipfs_hash) {
          setImagePreview(getIpfsUrl(data.data.ipfs_hash))
        }
      } catch (e: any) {
        toast({ title: "加载失败", description: e.message || "无法加载拍卖信息", variant: "destructive" })
      }
    }
    loadEdit()
  }, [currentId, toast])

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    const { name, value } = e.target
    setFormData((prev) => ({ ...prev, [name]: value }))
    if (errors[name]) {
      setErrors((prev) => ({ ...prev, [name]: "" }))
    }
  }

  const handleImageChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (file) {
      if (file.size > 10 * 1024 * 1024) {
        setErrors((prev) => ({ ...prev, image: "图片大小不能超过 10MB" }))
        return
      }

      const reader = new FileReader()
      reader.onloadend = () => {
        const result = reader.result as string
        setImagePreview(result)
        // Store the file for upload
        setSelectedFile(file)
        // Clear previous error
        setErrors((prev) => ({ ...prev, image: "" }))
      }
      reader.readAsDataURL(file)
    }
  }

  const handleProofChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return

    // Basic size guard (Pinata/network friendly)
    if (file.size > 20 * 1024 * 1024) {
      setErrors((prev) => ({ ...prev, proof: "凭证文件大小建议不超过 20MB" }))
      return
    }

    // Store locally (fallback if upload fails)
    setProofFile(file)
    setErrors((prev) => ({ ...prev, proof: "" }))

    try {
      setIsUploadingProof(true)
      toast({ title: "正在上传权属凭证...", description: "将凭证上传到 IPFS (Pinata)，生成 CID" })
      const cid = await uploadToIpfs(file, "权属凭证")
      setProofCid(cid)
      // Avoid double upload on submit
      setProofFile(null)
      toast({ title: "权属凭证已上传", description: `CID: ${cid}` })
    } catch (err: any) {
      toast({
        title: "权属凭证上传失败",
        description: err?.message || "请稍后重试，或在提交时再自动上传",
        variant: "destructive",
      })
    } finally {
      setIsUploadingProof(false)
    }
  }

  const uploadToIpfs = async (file: File, title: string) => {
    const fd = new FormData()
    fd.append("file", file)
    const uploadRes = await fetch("/api/upload", { method: "POST", body: fd })
    const uploadData = await uploadRes.json()
    if (!uploadData.success) {
      throw new Error(uploadData.error || `${title}上传失败`)
    }
    return uploadData.ipfsHash as string
  }

  const validateForStatus = (targetStatus: "draft" | "pending") => {
    const nextErrors: Record<string, string> = {}

    if (!formData.name || formData.name.trim().length < 3) nextErrors.name = "项目名称至少需要3个字符"
    if (!formData.startingPrice) nextErrors.startingPrice = "请输入起拍价"
    if (!depositRate) nextErrors.depositRate = "请输入押金比例"

    if (targetStatus === "pending") {
      const validation = validateAuctionForm(formData)
      Object.assign(nextErrors, validation.errors)

      if (!ipfsHash && !selectedFile) nextErrors.image = "请上传拍品图片"
      if (!proofCid && !proofFile) nextErrors.proof = "请上传权属凭证"
      if (!testThreeMinutePhases) {
        if (!bidHours || bidHours <= 0) nextErrors.bidHours = "投标期必须大于0小时"
        if (!revealHours || revealHours <= 0) nextErrors.revealHours = "揭示期必须大于0小时"
      }
    }

    setErrors(nextErrors)
    return Object.keys(nextErrors).length === 0
  }

  const handleSave = async (targetStatus: "draft" | "pending") => {
    if (!validateForStatus(targetStatus)) {
      toast({ title: "表单校验失败", description: "请检查并修正表单中的错误", variant: "destructive" })
      return
    }

    setIsSubmitting(true)
    try {
      let nextIpfsHash = ipfsHash
      let nextProofCid = proofCid

      if (selectedFile) {
        toast({ title: "正在上传图片...", description: "将图片上传到 IPFS (Pinata)" })
        nextIpfsHash = await uploadToIpfs(selectedFile, "图片")
        setIpfsHash(nextIpfsHash)
      }

      if (proofFile) {
        toast({ title: "正在上传权属凭证...", description: "将凭证上传到 IPFS (Pinata)" })
        nextProofCid = await uploadToIpfs(proofFile, "权属凭证")
        setProofCid(nextProofCid)
      }

      const res = await fetch("/api/auctions/create", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: currentId,
          status: targetStatus,
          title: formData.name,
          description: formData.description,
          category: formData.category,
          starting_price: formData.startingPrice,
          deposit_rate: depositRate,
          min_increment: minIncrement,
          ...(testThreeMinutePhases
            ? {
                bid_duration_seconds: 180,
                reveal_duration_seconds: 180,
                bid_hours: 1,
                reveal_hours: 1,
              }
            : {
                bid_hours: bidHours,
                reveal_hours: revealHours,
              }),
          ipfs_hash: nextIpfsHash,
          ipfs_proof_cid: nextProofCid,
        }),
      })

      const data = await res.json()
      if (!data.success) throw new Error(data.error || "保存失败")

      setCurrentId(data.data.id)
      toast({
        title: targetStatus === "draft" ? "草稿已保存" : "已提交审核",
        description: targetStatus === "draft" ? "您可以稍后继续编辑并提交审核" : "管理员审核通过后将自动上链发布",
      })
      router.push(`/auctions/${data.data.id}`)
    } catch (e: any) {
      toast({ title: "操作失败", description: e.message || "请稍后重试", variant: "destructive" })
    } finally {
      setIsSubmitting(false)
    }
  }

  if (authLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center py-8">
        <Loader2 className="h-8 w-8 animate-spin text-accent" />
      </div>
    )
  }

  if (!isLoggedIn) {
    return (
      <div className="min-h-screen flex items-center justify-center py-8 animate-in fade-in duration-500">
        <Card className="max-w-md w-full mx-4 border-border bg-card">
          <CardContent className="p-8 text-center">
            <div className="h-16 w-16 rounded-full bg-accent/10 flex items-center justify-center mx-auto mb-4">
              <LogIn className="h-8 w-8 text-accent" />
            </div>
            <h2 className="text-2xl font-bold mb-2">请先登录</h2>
            <p className="text-muted-foreground mb-6">创建拍卖前需要先登录您的账户</p>
            <Button asChild className="gap-2 bg-accent hover:bg-accent/90 transition-all">
              <a href="/login">前往登录</a>
            </Button>
          </CardContent>
        </Card>
      </div>
    )
  }

  if (user?.role !== "admin" && user?.role !== "auctioneer") {
    return (
      <div className="min-h-screen flex items-center justify-center py-8 animate-in fade-in duration-500">
        <Card className="max-w-md w-full mx-4 border-border bg-card">
          <CardContent className="p-8 text-center">
            <div className="h-16 w-16 rounded-full bg-accent/10 flex items-center justify-center mx-auto mb-4">
              <Hammer className="h-8 w-8 text-accent" />
            </div>
            <h2 className="text-2xl font-bold mb-2">无权限</h2>
            <p className="text-muted-foreground mb-6">仅拍卖者/管理员可以创建并提交标的审核</p>
            <Button asChild className="gap-2 bg-accent hover:bg-accent/90 transition-all">
              <a href="/profile">返回个人中心</a>
            </Button>
          </CardContent>
        </Card>
      </div>
    )
  }

  return (
    <div className="min-h-screen py-8 animate-in fade-in duration-500">
      <div className="container mx-auto px-4 max-w-3xl">
        <div className="mb-8">
          <h1 className="text-3xl md:text-4xl font-bold mb-2">{currentId ? "编辑拍卖" : "创建拍卖"}</h1>
          <p className="text-muted-foreground text-lg">支持草稿保存与提交审核，审核通过后自动上链发布</p>
        </div>

        <div className="space-y-6">
          {/* Basic Information */}
          <Card className="border-border bg-card">
            <CardHeader>
              <CardTitle>基本信息</CardTitle>
              <CardDescription>拍品的基本描述信息</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="name">
                  项目名称 <span className="text-destructive">*</span>
                </Label>
                <Input
                  id="name"
                  name="name"
                  placeholder="例如：稀有CryptoPunk NFT"
                  value={formData.name}
                  onChange={handleInputChange}
                  className={`bg-background ${errors.name ? "border-destructive" : ""}`}
                />
                {errors.name && <InlineError message={errors.name} />}
              </div>

              <div className="space-y-2">
                <Label htmlFor="description">
                  项目描述 <span className="text-destructive">*</span>
                </Label>
                <Textarea
                  id="description"
                  name="description"
                  placeholder="详细描述您的拍品特点、来源、稀有度等信息..."
                  value={formData.description}
                  onChange={handleInputChange}
                  rows={4}
                  className={`bg-background resize-none ${errors.description ? "border-destructive" : ""}`}
                />
                {errors.description && <InlineError message={errors.description} />}
              </div>

              <div className="space-y-2">
                <Label htmlFor="category">
                  拍品类别 <span className="text-destructive">*</span>
                </Label>
                <Select
                  value={formData.category}
                  onValueChange={(value) => {
                    setFormData((prev) => ({ ...prev, category: value }))
                    setErrors((prev) => ({ ...prev, category: "" }))
                  }}
                >
                  <SelectTrigger className={`bg-background ${errors.category ? "border-destructive" : ""}`}>
                    <SelectValue placeholder="选择类别" />
                  </SelectTrigger>
                  <SelectContent>
                    {categories.map((category) => (
                      <SelectItem key={category} value={category}>
                        {category}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {errors.category && <InlineError message={errors.category} />}
              </div>
            </CardContent>
          </Card>

          {/* Image Upload */}
          <Card className="border-border bg-card">
            <CardHeader>
              <CardTitle>拍品图片</CardTitle>
              <CardDescription>上传高质量的拍品图片</CardDescription>
            </CardHeader>
            <CardContent>
              <div className="space-y-4">
                <div className="border-2 border-dashed border-border rounded-lg p-8 text-center hover:border-accent transition-colors cursor-pointer">
                  <input type="file" id="image" accept="image/*" onChange={handleImageChange} className="hidden" />
                  <label htmlFor="image" className="cursor-pointer">
                    {imagePreview ? (
                      <div className="space-y-2">
                        <img
                          src={imagePreview || "/placeholder.svg"}
                          alt="Preview"
                          className="max-h-48 mx-auto rounded-lg"
                        />
                        <p className="text-sm text-muted-foreground">点击更换图片</p>
                      </div>
                    ) : (
                      <div className="space-y-2">
                        <Upload className="h-12 w-12 mx-auto text-muted-foreground" />
                        <p className="text-sm text-muted-foreground">点击上传图片或拖拽到此处</p>
                        <p className="text-xs text-muted-foreground">支持 JPG, PNG, GIF (最大 10MB)</p>
                      </div>
                    )}
                  </label>
                </div>
                {errors.image && <InlineError message={errors.image} />}
                {ipfsHash && (
                  <div className="text-xs text-muted-foreground">
                    当前CID: <span className="font-mono">{ipfsHash}</span>
                  </div>
                )}
              </div>
            </CardContent>
          </Card>

          <Card className="border-border bg-card">
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Info className="h-4 w-4" />
                权属凭证
              </CardTitle>
              <CardDescription>上传权属证明文件，系统将自动上传至 IPFS 生成 CID</CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="space-y-2">
                <Label htmlFor="proof">证明文件</Label>
                <Input
                  id="proof"
                  type="file"
                  accept=".pdf,image/*"
                  disabled={isUploadingProof}
                  onChange={handleProofChange}
                />
                <div className="text-xs text-muted-foreground">支持 PDF / 图片（建议 ≤ 20MB）。</div>
                {errors.proof && <InlineError message={errors.proof} />}
              </div>
              {proofCid && (
                <div className="text-xs text-muted-foreground">
                  当前CID: <span className="font-mono">{proofCid}</span>
                  <span className="ml-2">
                    <a className="text-accent hover:underline" href={getIpfsUrl(proofCid)} target="_blank" rel="noreferrer">
                      预览
                    </a>
                  </span>
                </div>
              )}
            </CardContent>
          </Card>

          {/* Auction Settings */}
          <Card className="border-border bg-card">
            <CardHeader>
              <CardTitle>拍卖设置</CardTitle>
              <CardDescription>设置拍卖规则参数（审核通过后核心字段将被锁定）</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="space-y-2">
                  <Label htmlFor="startingPrice">
                    起拍价 (ETH) <span className="text-destructive">*</span>
                  </Label>
                  <Input
                    id="startingPrice"
                    name="startingPrice"
                    type="number"
                    step="0.01"
                    placeholder="0.00"
                    value={formData.startingPrice}
                    onChange={handleInputChange}
                    className={`bg-background ${errors.startingPrice ? "border-destructive" : ""}`}
                  />
                  {errors.startingPrice && <InlineError message={errors.startingPrice} />}
                </div>

                <div className="space-y-2">
                  <Label>最低加价幅度</Label>
                  <Input value={minIncrement} onChange={(e) => setMinIncrement(e.target.value)} placeholder="0.00" className="bg-background" />
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="space-y-2">
                  <Label>投标期(小时)</Label>
                  <Input
                    value={String(bidHours)}
                    onChange={(e) => {
                      setTestThreeMinutePhases(false)
                      setBidHours(Number(e.target.value))
                    }}
                    type="number"
                    disabled={testThreeMinutePhases}
                    className={`bg-background ${errors.bidHours ? "border-destructive" : ""}`}
                  />
                  {errors.bidHours && <InlineError message={errors.bidHours} />}
                </div>
                <div className="space-y-2">
                  <Label>揭示期(小时)</Label>
                  <Input
                    value={String(revealHours)}
                    onChange={(e) => {
                      setTestThreeMinutePhases(false)
                      setRevealHours(Number(e.target.value))
                    }}
                    type="number"
                    disabled={testThreeMinutePhases}
                    className={`bg-background ${errors.revealHours ? "border-destructive" : ""}`}
                  />
                  {errors.revealHours && <InlineError message={errors.revealHours} />}
                </div>
              </div>
              {testThreeMinutePhases && (
                <p className="text-sm text-muted-foreground">
                  已启用测试时长：投标与揭示阶段各 <span className="font-medium text-foreground">3 分钟</span>
                  （链上按秒存证，便于快速跑通流程）。上方「小时」输入框中的数字仅为占位，请以本说明为准。
                </p>
              )}

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div className="space-y-2">
                  <Label>押金比例(%)</Label>
                  <Input
                    value={depositRate}
                    onChange={(e) => setDepositRate(e.target.value)}
                    placeholder="10.00"
                    className={`bg-background ${errors.depositRate ? "border-destructive" : ""}`}
                  />
                  {errors.depositRate && <InlineError message={errors.depositRate} />}
                </div>
                <div className="space-y-2">
                  <Label>平台手续费率(只读)</Label>
                  <Input value={feeRate} disabled className="bg-background" />
                </div>
                <div className="space-y-2">
                  <Label>快捷时长</Label>
                  <Select
                    value={testThreeMinutePhases ? "test-3m" : formData.duration.toString()}
                    onValueChange={(value) => {
                      if (value === "test-3m") {
                        setTestThreeMinutePhases(true)
                        setBidHours(1)
                        setRevealHours(1)
                        return
                      }
                      setTestThreeMinutePhases(false)
                      const h = Number.parseInt(value, 10)
                      setFormData((prev) => ({ ...prev, duration: h }))
                      setBidHours(h)
                    }}
                  >
                    <SelectTrigger className="bg-background">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="test-3m">测试：各 3 分钟</SelectItem>
                      {durations.map((duration) => (
                        <SelectItem key={duration.value} value={duration.value.toString()}>
                          {duration.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>
            </CardContent>
          </Card>

          {/* Submit Button */}
          <div className="flex gap-4">
            <Button
              type="button"
              variant="outline"
              onClick={() => router.back()}
              disabled={isSubmitting}
              className="flex-1 bg-transparent transition-all hover:scale-[1.02]"
            >
              取消
            </Button>
            <Button
              type="button"
              disabled={isSubmitting}
              className="flex-1 gap-2 bg-accent hover:bg-accent/90 transition-all hover:scale-[1.02]"
              onClick={() => handleSave("pending")}
            >
              {isSubmitting ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  提交中...
                </>
              ) : (
                <>
                  <Hammer className="h-4 w-4" />
                  提交审核
                </>
              )}
            </Button>
          </div>

          <Button
            type="button"
            variant="outline"
            disabled={isSubmitting}
            onClick={() => handleSave("draft")}
            className="w-full bg-transparent transition-all hover:scale-[1.02]"
          >
            {isSubmitting ? (
              <>
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                保存中...
              </>
            ) : (
              "保存草稿"
            )}
          </Button>
        </div>
      </div>
    </div>
  )
}
