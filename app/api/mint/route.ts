
import { NextResponse } from "next/server"
import { ethers } from "ethers"
import deployment from "@/lib/contract-deployment.localhost.json"

// 仅用于本地/测试：使用节点默认账户调用代币 mint；生产环境必须加鉴权或关闭此接口

const RPC_URL = process.env.NEXT_PUBLIC_RPC_URL || "http://127.0.0.1:8545"
const TOKEN_ADDRESS = deployment.rmbToken
const TOKEN_ABI = [
  "function mint(address to, uint256 amount) external"
]

/** POST：向指定地址铸造测试 ERC20（需部署合约开放 mint 且节点解锁部署账户） */
export async function POST(request: Request) {
  try {
    const body = await request.json()
    const { address, amount } = body

    if (!address || !amount) {
      return NextResponse.json(
        { error: "Address and amount are required" },
        { status: 400 }
      )
    }

    const provider = new ethers.JsonRpcProvider(RPC_URL)
    const signer = await provider.getSigner(0)
    
    const tokenContract = new ethers.Contract(TOKEN_ADDRESS, TOKEN_ABI, signer)
    
    const amountUnits = ethers.parseUnits(amount.toString(), 18)
    
    console.log(`Minting ${amount} tokens to ${address} using admin account...`)
    
    const tx = await tokenContract.mint(address, amountUnits)
    const receipt = await tx.wait()
    
    return NextResponse.json({ 
      success: true, 
      txHash: tx.hash,
      blockNumber: receipt.blockNumber
    })
    
  } catch (error: any) {
    console.error("Minting error:", error)
    return NextResponse.json(
      { error: error.message || "Failed to mint tokens" },
      { status: 500 }
    )
  }
}
