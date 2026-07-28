import { NextResponse } from "next/server"
import { cookies } from "next/headers"
import { ethers } from "ethers"
import { getUserByToken } from "@/lib/auth-store"
import deployment from "@/lib/contract-deployment.localhost.json"

const DEFAULT_TOKEN_ADDRESS = (deployment as any).rmbToken || ""
const TOKEN_ADDRESS = process.env.NEXT_PUBLIC_TOKEN_ADDRESS || DEFAULT_TOKEN_ADDRESS
const TOKEN_DECIMALS = Number(process.env.NEXT_PUBLIC_TOKEN_DECIMALS || "18")

const ERC20_ABI = [
  {
    inputs: [
      { name: "to", type: "address" },
      { name: "amount", type: "uint256" },
    ],
    name: "mint",
    outputs: [],
    stateMutability: "nonpayable",
    type: "function",
  },
  {
    inputs: [{ name: "account", type: "address" }],
    name: "balanceOf",
    outputs: [{ name: "", type: "uint256" }],
    stateMutability: "view",
    type: "function",
  },
]

/**
 * POST：已登录用户向某地址铸造测试代币（固定连本地 1337 节点，用于演示充值）。
 */
export async function POST(req: Request) {
  try {
    const cookieStore = await cookies()
    const token = cookieStore.get("auth_token")?.value

    if (!token) {
      return NextResponse.json({ success: false, error: "未登录" }, { status: 401 })
    }

    const user = await getUserByToken(token)
    if (!user) {
      return NextResponse.json(
        { success: false, error: "会话已过期" },
        { status: 401 }
      )
    }

    if (!TOKEN_ADDRESS) {
      return NextResponse.json(
        { success: false, error: "未配置代币地址" },
        { status: 500 }
      )
    }

    const body = (await req.json()) as { to?: string; amount?: string }
    const to = body.to?.trim()
    const amount = body.amount?.trim()

    if (!to || !ethers.isAddress(to)) {
      return NextResponse.json(
        { success: false, error: "无效的收款地址" },
        { status: 400 }
      )
    }

    if (!amount || isNaN(Number(amount)) || Number(amount) <= 0) {
      return NextResponse.json(
        { success: false, error: "无效的充值金额" },
        { status: 400 }
      )
    }

    const localProvider = new ethers.JsonRpcProvider(
      "http://127.0.0.1:8545",
      { chainId: 1337, name: "localhost" },
      { staticNetwork: true }
    )

    const adminSigner = await localProvider.getSigner(0)
    const tokenContract = new ethers.Contract(TOKEN_ADDRESS, ERC20_ABI, adminSigner)

    const amountUnits = ethers.parseUnits(amount, TOKEN_DECIMALS)

    const tx = await tokenContract.mint(to, amountUnits)
    await tx.wait()

    const rawBalance = (await tokenContract.balanceOf(to)) as bigint
    const newBalance = ethers.formatUnits(rawBalance, TOKEN_DECIMALS)

    return NextResponse.json({
      success: true,
      txHash: tx.hash,
      newBalance,
    })
  } catch (error: any) {
    const message =
      error?.message ||
      "充值失败：服务端无法连接到本地节点(http://127.0.0.1:8545)"
    return NextResponse.json({ success: false, error: message }, { status: 500 })
  }
}
