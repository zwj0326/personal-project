import { type NextRequest, NextResponse } from "next/server"
import { cookies } from "next/headers"
import { ethers } from "ethers"
import { format } from "date-fns"
import deployment from "@/lib/contract-deployment.localhost.json"
import { query } from "@/lib/db"
import { getUserByToken } from "@/lib/auth-store"
import { ensureAuctionDurationSecondColumns } from "@/lib/ensure-auction-duration-columns"
import { hasSyncedChainAuctionId } from "@/lib/chain-auction-id"
import auctionHouseArtifact from "@/hardhat/artifacts/hardhat/contracts/AuctionHouse.sol/AuctionHouse.json"

const RPC_URL = process.env.RPC_URL || process.env.NEXT_PUBLIC_RPC_URL || "http://127.0.0.1:8545"
const CONTRACT_ADDRESS =
  process.env.AUCTION_HOUSE_ADDRESS ||
  process.env.NEXT_PUBLIC_AUCTION_ADDRESS ||
  (deployment as any).auctionHouse ||
  ""
const TOKEN_DECIMALS = Number(process.env.NEXT_PUBLIC_TOKEN_DECIMALS || "18")
const EXPECT_CHAIN_ID = process.env.NEXT_PUBLIC_CHAIN_ID ? Number(process.env.NEXT_PUBLIC_CHAIN_ID) : null

const AUCTION_HOUSE_ABI = (auctionHouseArtifact as any).abi as any[]

/**
 * POST：管理员审核通过 pending 拍卖
 * - 使用服务端私钥调用 AuctionHouse.adminCreateAuctionFor，卖方为标的创建者绑定钱包
 * - 解析 AuctionCreated 回写 chain_auction_id、chain_tx_hash、阶段截止时间，状态改为 bidding
 */
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params
    const auctionId = Number(id)
    if (!auctionId || Number.isNaN(auctionId)) {
      return NextResponse.json({ success: false, error: "Invalid id" }, { status: 400 })
    }

    const cookieStore = await cookies()
    const token = cookieStore.get("auth_token")?.value
    if (!token) {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 })
    }

    const admin = await getUserByToken(token)
    if (!admin || admin.role !== "admin") {
      return NextResponse.json({ success: false, error: "Forbidden" }, { status: 403 })
    }

    await ensureAuctionDurationSecondColumns()

    const rows = await query<any[]>(
      `SELECT * FROM auctions WHERE id = ?`,
      [auctionId]
    )
    if (rows.length === 0) {
      return NextResponse.json({ success: false, error: "拍卖不存在" }, { status: 404 })
    }

    const auction = rows[0]
    if (auction.status !== "pending") {
      return NextResponse.json({ success: false, error: "仅支持审核 pending 状态拍卖" }, { status: 400 })
    }
    if (auction.chain_auction_id != null || auction.chain_tx_hash != null) {
      return NextResponse.json({ success: false, error: "该拍卖已发布过" }, { status: 400 })
    }

    if (!CONTRACT_ADDRESS) {
      return NextResponse.json({ success: false, error: "合约地址未配置" }, { status: 500 })
    }

    const provider = new ethers.JsonRpcProvider(RPC_URL)
    const net = await provider.getNetwork()
    if (EXPECT_CHAIN_ID != null && Number(net.chainId) !== EXPECT_CHAIN_ID) {
      return NextResponse.json(
        {
          success: false,
          error: `链网络不匹配：当前 RPC chainId=${net.chainId}，期望=${EXPECT_CHAIN_ID}。请检查 RPC_URL / NEXT_PUBLIC_CHAIN_ID`,
        },
        { status: 500 },
      )
    }

    const code = await provider.getCode(CONTRACT_ADDRESS)
    if (!code || code === "0x") {
      return NextResponse.json(
        {
          success: false,
          error:
            "合约地址在当前 RPC 上没有合约代码。通常是 Hardhat 节点重启/重新部署导致地址变化。请重新部署并更新 AUCTION_HOUSE_ADDRESS 或 lib/contract-deployment.localhost.json",
        },
        { status: 500 },
      )
    }

    // 优先使用环境变量中的管理员私钥；本地 Hardhat 可退回节点默认账户 #0
    const pk =
      process.env.AUCTION_ADMIN_PRIVATE_KEY ||
      process.env.ADMIN_PRIVATE_KEY ||
      process.env.DEPLOYER_PRIVATE_KEY ||
      ""
    const signer = pk ? new ethers.Wallet(pk, provider) : await provider.getSigner(0)
    const contract = new ethers.Contract(CONTRACT_ADDRESS, AUCTION_HOUSE_ABI, signer)

    const sellerRows = await query<any[]>(
      `SELECT COALESCE(wb.wallet_address, u.wallet_address) AS wallet_address
       FROM users u
       LEFT JOIN wallet_bindings wb ON wb.user_id = u.id
       WHERE u.id = ?
       LIMIT 1`,
      [auction.auctioneer_id],
    )
    const sellerRaw = String(sellerRows[0]?.wallet_address || "").trim()
    if (!sellerRaw) {
      return NextResponse.json(
        { success: false, error: "拍卖创建者未绑定钱包，无法上链发布。请先在个人中心绑定钱包。" },
        { status: 400 },
      )
    }
    let sellerAddress = ""
    try {
      sellerAddress = ethers.getAddress(sellerRaw)
    } catch {
      return NextResponse.json(
        { success: false, error: "拍卖创建者钱包地址格式无效，请重新绑定后重试。" },
        { status: 400 },
      )
    }

    // 合约身份校验：确保地址确实是 AuctionHouse（避免 ABI/地址不匹配导致 estimateGas missing revert data）
    try {
      const ro = new ethers.Contract(
        CONTRACT_ADDRESS,
        [
          "function nextAuctionId() view returns (uint256)",
          "function token() view returns (address)",
        ],
        provider,
      )
      await ro.nextAuctionId()
      await ro.token()
    } catch (err) {
      return NextResponse.json(
        {
          success: false,
          error:
            "当前合约地址不是 AuctionHouse（ABI/地址不匹配或部署已变化）。请重新部署并更新 AUCTION_HOUSE_ADDRESS / contract-deployment.localhost.json",
        },
        { status: 500 },
      )
    }

    const startPriceUnits = ethers.parseUnits(String(auction.starting_price), TOKEN_DECIMALS)
    const bidSecRaw = Number((auction as any).bid_duration_seconds)
    const revealSecRaw = Number((auction as any).reveal_duration_seconds)
    const bidDurationSec =
      Number.isFinite(bidSecRaw) && bidSecRaw > 0
        ? Math.round(bidSecRaw)
        : Math.round(Number(auction.bid_hours ?? 24) * 3600)
    const revealDurationSec =
      Number.isFinite(revealSecRaw) && revealSecRaw > 0
        ? Math.round(revealSecRaw)
        : Math.round(Number(auction.reveal_hours ?? 24) * 3600)
    if (
      !Number.isFinite(bidDurationSec) ||
      bidDurationSec <= 0 ||
      !Number.isFinite(revealDurationSec) ||
      revealDurationSec <= 0
    ) {
      return NextResponse.json({ success: false, error: "投标期/揭示期参数非法（需 > 0）" }, { status: 400 })
    }

    const titleStr = String(auction.title ?? "")
    const descStr = String(auction.description ?? "")
    if (!titleStr.trim()) {
      return NextResponse.json({ success: false, error: "缺少标题" }, { status: 400 })
    }
    // 链上存储 string 很耗 gas，过长会导致 call/tx 直接 OOG（通常表现为 missing revert data）
    if (titleStr.length > 80) {
      return NextResponse.json({ success: false, error: `标题过长（${titleStr.length}），请控制在 80 字以内` }, { status: 400 })
    }
    if (descStr.length > 800) {
      return NextResponse.json({ success: false, error: `描述过长（${descStr.length}），请控制在 800 字以内` }, { status: 400 })
    }

    const ipfsCid = String(auction.ipfs_proof_cid ?? auction.ipfs_hash ?? "")
    const depositRateX100 = BigInt(Math.round(Number(auction.deposit_rate ?? 0) * 100))
    // 与合约约定：起拍价、两阶段秒数、押金比例×100、权属/IPFS 字符串 打包哈希
    const ruleDigest = ethers.solidityPackedKeccak256(
      ["uint256", "uint256", "uint256", "uint256", "string"],
      [startPriceUnits, BigInt(bidDurationSec), BigInt(revealDurationSec), depositRateX100, ipfsCid],
    )

    let createAuctionFn: any
    try {
      createAuctionFn = contract.getFunction("adminCreateAuctionFor")
    } catch {
      return NextResponse.json(
        {
          success: false,
          error:
            "当前链上合约缺少 adminCreateAuctionFor（旧版本）。请重新部署最新 AuctionHouse 合约后再发布拍卖。",
        },
        { status: 500 },
      )
    }

    // 预演在部分节点上会出现 missing revert data（无法返回原因），不再阻断发布流程；
    // 若发布失败，会在 sendTransaction / wait 阶段给出更真实的错误或回执状态。
    try {
      const fromAddr = await signer.getAddress().catch(() => undefined)
      await createAuctionFn.staticCall(
        sellerAddress,
        titleStr,
        descStr,
        startPriceUnits,
        bidDurationSec,
        revealDurationSec,
        ruleDigest,
        {
          gasLimit: 30_000_000n,
          ...(fromAddr ? { from: fromAddr } : {}),
        },
      )
    } catch (err: any) {
      const msg = String(err?.shortMessage || err?.reason || err?.message || "")
      console.warn("[admin][auctions][approve] staticCall warn:", msg || err)
    }

    // ethers 在 send 前会先 estimateGas；某些节点/场景会返回 missing revert data
    // 这里改为手动设置 gasLimit 发送，绕过 estimateGas 以拿到真实 tx/回执。
    const txReq = await createAuctionFn.populateTransaction(
      sellerAddress,
      titleStr,
      descStr,
      startPriceUnits,
      bidDurationSec,
      revealDurationSec,
      ruleDigest,
    )
    const reqData = typeof (txReq as any)?.data === "string" ? (txReq as any).data : ""
    console.log("[admin][auctions][approve] txReq:", {
      to: (txReq as any)?.to,
      dataPrefix: reqData ? reqData.slice(0, 10) : "",
      dataLen: reqData ? reqData.length : 0,
    })
    if (!reqData || reqData === "0x") {
      return NextResponse.json({ success: false, error: "生成链上交易数据失败（txReq.data 为空）" }, { status: 500 })
    }
    // createAuction selector: 0x322529e7
    // adminCreateAuctionFor selector: 0x20cc1e87
    const allowedSelectors = ["0x20cc1e87", "0x322529e7"]
    if (!allowedSelectors.some((s) => reqData.startsWith(s))) {
      return NextResponse.json(
        { success: false, error: `生成链上交易数据异常（dataPrefix=${reqData.slice(0, 10)}）` },
        { status: 500 },
      )
    }
    const sent = await signer.sendTransaction({
      ...txReq,
      gasLimit: 30_000_000n,
    })
    const receipt = await sent.wait()
    if (!receipt || receipt.status !== 1) {
      // 交易已回滚：不要写入 chain_tx_hash / chain_auction_id，保持 pending 以便重试
      return NextResponse.json(
        {
          success: false,
          error: "链上发布交易执行失败（已回滚）。请检查合约地址/参数/本地链状态后重试。",
          data: { tx_hash: sent.hash, block_number: receipt?.blockNumber ?? null },
        },
        { status: 500 },
      )
    }

    let chainAuctionId: string | null = null
    let biddingEnd: number | null = null
    let revealEnd: number | null = null

    for (const log of receipt.logs) {
      try {
        const parsed = contract.interface.parseLog(log)
        if (parsed?.name === "AuctionCreated") {
          chainAuctionId = parsed.args[0].toString()
          biddingEnd = Number(parsed.args[4])
          revealEnd = Number(parsed.args[5])
          break
        }
      } catch {}
    }

    if (!hasSyncedChainAuctionId(chainAuctionId) || !biddingEnd || !revealEnd) {
      return NextResponse.json(
        { success: false, error: "链上发布已打包但无法解析 AuctionCreated 事件，请检查合约事件或 ABI", data: { tx_hash: sent.hash } },
        { status: 500 },
      )
    }

    const formatDate = (d: Date) => format(d, "yyyy-MM-dd HH:mm:ss")
    const bidEndTime = new Date(biddingEnd * 1000)
    const revealEndTime = new Date(revealEnd * 1000)

    await query(
      `UPDATE auctions SET 
        status = 'bidding',
        chain_auction_id = ?,
        chain_tx_hash = ?,
        contract_address = ?,
        rule_hash = ?,
        bid_period_end = ?,
        reveal_period_end = ?,
        reviewed_by = ?,
        reviewed_at = NOW(),
        review_reason = NULL
       WHERE id = ?`,
      [
        Number(chainAuctionId),
        sent.hash,
        CONTRACT_ADDRESS,
        ruleDigest,
        formatDate(bidEndTime),
        formatDate(revealEndTime),
        admin.id,
        auctionId,
      ]
    )

    await query(
      `INSERT INTO notifications (user_id, type, title, content, link, created_at)
       VALUES (?, ?, ?, ?, ?, NOW())`,
      [
        auction.auctioneer_id,
        "auction_approved",
        "拍卖审核通过",
        `您的拍卖「${auction.title}」已审核通过并发布，链上拍卖ID：${chainAuctionId}`,
        `/auctions/${auctionId}`,
      ]
    ).catch(() => null)

    await import("@/lib/logger").then(({ logSystemEvent }) =>
      logSystemEvent(
        "AUCTION",
        "APPROVE",
        { auction_id: auctionId, chain_auction_id: chainAuctionId, tx_hash: sent.hash },
        admin.id,
      )
    )

    return NextResponse.json({ success: true, data: { chain_auction_id: chainAuctionId, tx_hash: sent.hash } })
  } catch (e: any) {
    console.error("[admin][auctions][approve] failed:", e)
    return NextResponse.json({ success: false, error: e.message || "审核通过失败" }, { status: 500 })
  }
}
