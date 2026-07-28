"use client"

/**
 * 客户端 Web3 上下文：MetaMask 连接、ERC20 与 AuctionHouse 合约读写（与链下 API 配合完成盲拍流程）。
 */
import { createContext, useContext, useState, useEffect, type ReactNode } from "react"
import { ethers } from "ethers"
import { useAuth } from "@/lib/auth-context"
import deployment from "./contract-deployment.localhost.json"

// 本地部署文件中的默认代币与拍卖合约地址（可被环境变量覆盖）
const DEFAULT_TOKEN_ADDRESS = (deployment as any).rmbToken || ""
const DEFAULT_CONTRACT_ADDRESS = (deployment as any).auctionHouse || ""

export const TOKEN_SYMBOL = process.env.NEXT_PUBLIC_TOKEN_SYMBOL || "TOKEN"
const TOKEN_ADDRESS = process.env.NEXT_PUBLIC_TOKEN_ADDRESS || DEFAULT_TOKEN_ADDRESS
const TOKEN_DECIMALS = Number(process.env.NEXT_PUBLIC_TOKEN_DECIMALS || "18")

const CONTRACT_ADDRESS = process.env.NEXT_PUBLIC_AUCTION_ADDRESS || DEFAULT_CONTRACT_ADDRESS
const EXPECTED_CHAIN_ID = Number(process.env.NEXT_PUBLIC_CHAIN_ID || "1337")
// 前端与 AuctionHouse 交互所需的最小 ABI（创建/承诺/揭示/结算/查询）
const CONTRACT_ABI = [
  {
    inputs: [
      { name: "name", type: "string" },
      { name: "description", type: "string" },
      { name: "startPrice", type: "uint256" },
      { name: "biddingDuration", type: "uint256" },
      { name: "revealDuration", type: "uint256" },
      { name: "ruleDigest", type: "bytes32" },
    ],
    name: "createAuction",
    outputs: [{ name: "auctionId", type: "uint256" }],
    stateMutability: "nonpayable",
    type: "function",
  },
  {
    inputs: [
      { name: "auctionId", type: "uint256" },
      { name: "commitment", type: "bytes32" },
      { name: "deposit", type: "uint256" },
    ],
    name: "commitBid",
    outputs: [],
    stateMutability: "nonpayable",
    type: "function",
  },
  {
    inputs: [
      { name: "auctionId", type: "uint256" },
      { name: "amount", type: "uint256" },
      { name: "salt", type: "bytes32" },
    ],
    name: "revealBid",
    outputs: [],
    stateMutability: "nonpayable",
    type: "function",
  },
  {
    inputs: [{ name: "auctionId", type: "uint256" }],
    name: "endAuction",
    outputs: [],
    stateMutability: "nonpayable",
    type: "function",
  },
  {
    inputs: [{ name: "auctionId", type: "uint256" }],
    name: "getAuction",
    outputs: [
      { name: "seller", type: "address" },
      { name: "name", type: "string" },
      { name: "description", type: "string" },
      { name: "startPrice", type: "uint256" },
      { name: "highestBid", type: "uint256" },
      { name: "highestBidder", type: "address" },
      { name: "biddingEnd", type: "uint64" },
      { name: "revealEnd", type: "uint64" },
      { name: "ended", type: "bool" },
    ],
    stateMutability: "view",
    type: "function",
  },
]

// 测试代币（ERC20）的余额、授权与 mint 接口
const ERC20_ABI = [
  {
    inputs: [{ name: "account", type: "address" }],
    name: "balanceOf",
    outputs: [{ name: "", type: "uint256" }],
    stateMutability: "view",
    type: "function",
  },
  {
    inputs: [
      { name: "owner", type: "address" },
      { name: "spender", type: "address" },
    ],
    name: "allowance",
    outputs: [{ name: "", type: "uint256" }],
    stateMutability: "view",
    type: "function",
  },
  {
    inputs: [
      { name: "spender", type: "address" },
      { name: "amount", type: "uint256" },
    ],
    name: "approve",
    outputs: [{ name: "", type: "bool" }],
    stateMutability: "nonpayable",
    type: "function",
  },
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
]

interface Web3ContextType {
  address: string
  balance: string
  nativeBalance: string
  isConnected: boolean
  provider: ethers.BrowserProvider | null
  signer: ethers.JsonRpcSigner | null
  contract: ethers.Contract | null
  connect: () => Promise<string>
  disconnect: () => void
  mintToken: (amount: string) => Promise<string>
  createAuctionOnChain: (
    name: string,
    description: string,
    startPrice: string,
    duration: number,
    revealDuration?: number
  ) => Promise<{ txHash: string; auctionId: string }>
  commitBidOnChain: (auctionId: string, amount: string, deposit: string, manualSalt?: string) => Promise<{ txHash: string; salt: string; commitment: string; blockNumber: number }>
  revealBidOnChain: (auctionId: string, amount: string, salt: string) => Promise<string>
  endAuctionOnChain: (auctionId: number) => Promise<string>
  getAuctionWinnerOnChain: (auctionId: number) => Promise<string>
}

const Web3Context = createContext<Web3ContextType>({
  address: "",
  balance: "0",
  nativeBalance: "0",
  isConnected: false,
  provider: null,
  signer: null,
  contract: null,
  connect: async () => "",
  disconnect: () => {},
  mintToken: async () => "",
  createAuctionOnChain: async () => ({ txHash: "", auctionId: "" }),
  commitBidOnChain: async () => ({ txHash: "", salt: "", commitment: "", blockNumber: 0 }),
  revealBidOnChain: async () => "",
  endAuctionOnChain: async () => "",
  getAuctionWinnerOnChain: async () => "",
})

/** 提供钱包连接、代币与拍卖合约读写等链上核心能力 */
export function Web3Provider({ children }: { children: ReactNode }) {
  const { isLoggedIn } = useAuth()
  const [address, setAddress] = useState("")
  const [balance, setBalance] = useState("0")
  const [nativeBalance, setNativeBalance] = useState("0")
  const [isConnected, setIsConnected] = useState(false)
  const [provider, setProvider] = useState<ethers.BrowserProvider | null>(null)
  const [signer, setSigner] = useState<ethers.JsonRpcSigner | null>(null)
  const [contract, setContract] = useState<ethers.Contract | null>(null)

  // 用户登出时断开钱包状态，避免会话与链上身份不一致
  useEffect(() => {
    if (!isLoggedIn && isConnected) {
      disconnectInternal()
    }
  }, [isLoggedIn])

  // 监听 MetaMask 账户切换与链切换：账户清空则断开；换链则整页刷新以重载网络配置
  useEffect(() => {
    const ethereum = typeof window !== "undefined" ? (window as any).ethereum : undefined
    if (ethereum) {
      const handleAccountsChanged = (accounts: string[]) => {
        if (accounts.length === 0) {
          disconnectInternal()
        } else if (isConnected) {
          // 仅在已连接状态下用新账户重连，以同步 address / 合约实例
          connect().catch(console.error)
        }
      }

      const handleChainChanged = () => {
        window.location.reload()
      }

      ethereum.on('accountsChanged', handleAccountsChanged)
      ethereum.on('chainChanged', handleChainChanged)

      return () => {
        if (ethereum.removeListener) {
          ethereum.removeListener('accountsChanged', handleAccountsChanged)
          ethereum.removeListener('chainChanged', handleChainChanged)
        }
      }
    }
  }, [isConnected])

  /** 清空本地记录的地址、Provider、Signer、合约实例与持久化标记 */
  const disconnectInternal = () => {
    setAddress("")
    setBalance("0")
    setNativeBalance("0")
    setIsConnected(false)
    setProvider(null)
    setSigner(null)
    setContract(null)
    localStorage.removeItem("walletConnected")
  }

  /** 请求 MetaMask 授权、校验链 ID、初始化代币余额与拍卖合约实例 */
  const connect = async () => {
    if (!isLoggedIn) {
      throw new Error("请先登录后再连接钱包")
    }

    try {
      if (typeof window.ethereum !== "undefined") {
        const web3Provider = new ethers.BrowserProvider(window.ethereum)
        await window.ethereum.request({ method: "eth_requestAccounts" })
        const network = await web3Provider.getNetwork()
        if (EXPECTED_CHAIN_ID && Number(network.chainId) !== EXPECTED_CHAIN_ID) {
          throw new Error(`请在 MetaMask 中切换到 Chain ID 为 ${EXPECTED_CHAIN_ID} 的网络`)
        }
        const web3Signer = await web3Provider.getSigner()
        const userAddress = await web3Signer.getAddress()

        let displayBalance = "0"
        let nativeDisplayBalance = "0"

        try {
          const userNativeBalance = await web3Provider.getBalance(userAddress)
          nativeDisplayBalance = ethers.formatEther(userNativeBalance)
        } catch (e) {
          console.error("Failed to get native balance", e)
          nativeDisplayBalance = "0"
        }

        if (TOKEN_ADDRESS) {
          try {
            // 只读余额用 Provider 绑定的 ERC20 合约即可，无需 Signer
            const tokenContract = new ethers.Contract(TOKEN_ADDRESS, ERC20_ABI, web3Provider)
            const rawBalance = await tokenContract.balanceOf(userAddress)
            displayBalance = ethers.formatUnits(rawBalance, TOKEN_DECIMALS)
          } catch (e) {
            console.error("Failed to get token balance", e)
            displayBalance = "0"
          }
        } else {
          displayBalance = nativeDisplayBalance
        }

        const web3Contract = new ethers.Contract(CONTRACT_ADDRESS, CONTRACT_ABI, web3Signer)

        setProvider(web3Provider)
        setSigner(web3Signer)
        setContract(web3Contract)
        setAddress(userAddress)
        setBalance(displayBalance)
        setNativeBalance(nativeDisplayBalance)
        setIsConnected(true)

        localStorage.setItem("walletConnected", "true")

        return userAddress
      } else {
        throw new Error("请安装 MetaMask 钱包!")
      }
    } catch (error: any) {
      if (error.message === "请先登录后再连接钱包") throw error
      if (error.message === "请安装 MetaMask 钱包!") throw error
      console.error("连接钱包失败:", error)
      throw error
    }
  }

  const disconnect = () => {
    disconnectInternal()
  }

  /** 链上创建拍卖：将起拍价转为最小单位、把「小时」转为秒，并计算 ruleDigest 与合约一致 */
  const createAuctionOnChain = async (
    name: string,
    description: string,
    startPrice: string,
    duration: number,
    revealDuration: number = 24
  ): Promise<{ txHash: string; auctionId: string }> => {
    if (!contract || !signer) throw new Error("请先连接钱包")
    const startPriceUnits = ethers.parseUnits(startPrice, TOKEN_DECIMALS)
    // 合约 createAuction 的时长参数为「秒」（与管理员发布接口一致）；此处 duration 仍为「小时」
    const biddingSeconds = BigInt(Math.round(Number(duration) * 3600))
    const revealSeconds = BigInt(Math.round(Number(revealDuration) * 3600))
    const ruleDigest = ethers.solidityPackedKeccak256(
      ["uint256", "uint256", "uint256", "uint256", "string"],
      [startPriceUnits, biddingSeconds, revealSeconds, 0n, ""],
    )
    const tx = await contract.createAuction(
      name,
      description,
      startPriceUnits,
      biddingSeconds,
      revealSeconds,
      ruleDigest,
    )
    const receipt = await tx.wait()
    
    // 从回执日志中解析 AuctionCreated，取出链上 auctionId
    let auctionId = ""
    for (const log of receipt.logs) {
      try {
        const parsedLog = contract.interface.parseLog(log)
        if (parsedLog && parsedLog.name === "AuctionCreated") {
          auctionId = parsedLog.args[0].toString()
          break
        }
      } catch (e) {
        // 非本合约事件则跳过
      }
    }
    
    return { txHash: tx.hash, auctionId }
  }

  /** 盲拍承诺：生成盐与 commitment，检查余额，必要时 approve 后调用 commitBid */
  const commitBidOnChain = async (
    auctionId: string,
    amount: string,
    deposit: string,
    manualSalt?: string
  ): Promise<{ txHash: string; salt: string; commitment: string; blockNumber: number }> => {
    if (!contract || !signer || !address) throw new Error("请先连接钱包")

    const amountUnits = ethers.parseUnits(amount, TOKEN_DECIMALS)
    const depositUnits = ethers.parseUnits(deposit, TOKEN_DECIMALS)
    
    // 随机 32 字节盐；与合约 keccak256(abi.encodePacked(amount, salt)) 一致
    const salt = manualSalt || ethers.hexlify(ethers.randomBytes(32))
    
    // 与链上 Bid.blindedBid 一致：solidityPackedKeccak256(uint256, bytes32)
    const commitment = ethers.solidityPackedKeccak256(["uint256", "bytes32"], [amountUnits, salt])

    // 押金从 ERC20 余额扣除，先校验是否足够
    const tokenContract = new ethers.Contract(TOKEN_ADDRESS, ERC20_ABI, signer)
    const balance = await tokenContract.balanceOf(address)
    if (balance < depositUnits) {
      throw new Error(`余额不足，需充值。当前余额: ${ethers.formatUnits(balance, TOKEN_DECIMALS)}, 需要: ${deposit}`)
    }

    // 判断是否为可重试的瞬时 RPC 错误（如超时、网络抖动）
    const isTransientRpcError = (e: any) => {
      const msg = String(e?.message || e?.shortMessage || "").toLowerCase()
      if (e?.code !== -32603) return false
      return (
        msg.includes("signal is aborted") ||
        msg.includes("failed to fetch") ||
        msg.includes("network") ||
        msg.includes("timeout")
      )
    }

    // 发送交易：首次失败且为瞬时错误时等待后重试一次
    const sendWithRetry = async (txReq: any, gasLimit: bigint, label: string) => {
      try {
        return await signer.sendTransaction({ ...txReq, gasLimit })
      } catch (e: any) {
        if (!isTransientRpcError(e)) throw e
        console.warn(`${label} first attempt failed (transient), retrying once...`, e?.message)
        await new Promise((r) => setTimeout(r, 1200))
        return signer.sendTransaction({ ...txReq, gasLimit })
      }
    }

    // 若当前授权不足，先对拍卖合约 approve 本次押金额度（或按需更大）
    const allowance = await tokenContract.allowance(address, CONTRACT_ADDRESS)
    
    if (allowance < depositUnits) {
      console.log("Approving token...", depositUnits.toString())
      const approveFn = tokenContract.getFunction("approve")
      const approveTxReq = await approveFn.populateTransaction(CONTRACT_ADDRESS, depositUnits)
      const approveSent = await sendWithRetry(approveTxReq, 200_000n, "approve")
      const approveReceipt = await approveSent.wait()
      if (!approveReceipt) throw new Error("授权交易未被确认")
      if ((approveReceipt as any).status === 0) throw new Error(`授权交易已回滚。txHash=${approveSent.hash}`)
      console.log("Approve done", approveSent.hash)
    }

      console.log("Committing bid...", auctionId, commitment, depositUnits)
    
    try {
      const commitFn = contract.getFunction("commitBid")
      const txReq = await commitFn.populateTransaction(auctionId, commitment, depositUnits)
      const sent = await sendWithRetry(txReq, 500_000n, "commitBid")
      console.log("Tx sent:", sent.hash)

      const receipt = await sent.wait()
      if (!receipt) throw new Error("交易未被确认")
      if ((receipt as any).status === 0) {
        throw new Error(
          `交易执行失败（已回滚）。可能原因：拍卖不在投标期/押金为0/合约地址不匹配/授权不足。txHash=${sent.hash}`,
        )
      }
      
      // 承诺上链成功后刷新界面展示的代币余额
      const tokenContract = new ethers.Contract(TOKEN_ADDRESS, ERC20_ABI, signer)
      const newBalance = await tokenContract.balanceOf(address)
      setBalance(ethers.formatUnits(newBalance, TOKEN_DECIMALS))

      return { txHash: sent.hash, salt, commitment, blockNumber: receipt.blockNumber }
    } catch (e) {
      console.warn("Commit bid failed:", e)
      throw e
    }
  }

  /** 揭示出价：编码 revealBid 并通过原生 eth_sendTransaction 发送（规避部分环境下的 gas 估算问题） */
  const revealBidOnChain = async (
    auctionId: string,
    amount: string,
    salt: string
  ): Promise<string> => {
    if (!contract || !signer) throw new Error("请先连接钱包")

    const amountUnits = ethers.parseUnits(amount, TOKEN_DECIMALS)
    
    try {
      const data = contract.interface.encodeFunctionData("revealBid", [auctionId, amountUnits, salt])
      console.log("Encoded Reveal Data:", data)
      
      const txHash = await (window as any).ethereum.request({
        method: 'eth_sendTransaction',
        params: [{
          from: address,
          to: CONTRACT_ADDRESS,
          data: data,
          gas: '0x7A120', // 固定 500000 gas（十六进制）
        }],
      })

      console.log("Tx Hash from raw request:", txHash)
      
      const activeProvider = provider ?? new ethers.BrowserProvider((window as any).ethereum)
      const receipt = await activeProvider.waitForTransaction(txHash)
      if (!receipt) {
        throw new Error("交易未被确认")
      }
      
      // 揭示可能伴随退款，刷新代币余额
      const tokenContract = new ethers.Contract(TOKEN_ADDRESS, ERC20_ABI, signer)
      const newBalance = await tokenContract.balanceOf(address)
      setBalance(ethers.formatUnits(newBalance, TOKEN_DECIMALS))

      return txHash
    } catch (e) {
      console.error("Transaction construction failed:", e)
      throw e
    }
  }

  /** 揭示结束后触发链上结算（分账、罚没、退款由合约完成） */
  const endAuctionOnChain = async (auctionId: number): Promise<string> => {
    if (!contract) throw new Error("请先连接钱包")
    const tx = await contract.endAuction(auctionId)
    await tx.wait()
    return tx.hash
  }

  /** 只读查询当前最高出价者地址（用于展示胜者） */
  const getAuctionWinnerOnChain = async (auctionId: number): Promise<string> => {
    if (!contract) return ""
    try {
      const auction = await contract.getAuction(auctionId)
      return auction.highestBidder
    } catch (e) {
      console.error("Failed to get winner", e)
      return ""
    }
  }

  /** 本地/测试环境：通过服务端 API 以管理员身份 mint，因代币 owner 限制前端不可直接 mint */
  const mintToken = async (amount: string): Promise<string> => {
    if (!address) throw new Error("请先连接钱包")

    try {
      console.log(`Requesting mint of ${amount} tokens for ${address}...`)
      
      const response = await fetch("/api/mint", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ address, amount }),
      })
      
      const data = await response.json()
      
      if (!response.ok) {
        throw new Error(data.error || "Mint failed")
      }
      
      console.log("Mint successful:", data.txHash)
      
      if (TOKEN_ADDRESS) {
        await new Promise(resolve => setTimeout(resolve, 1000))
        
        const tokenContract = new ethers.Contract(TOKEN_ADDRESS, ERC20_ABI, provider)
        const rawBalance = await tokenContract.balanceOf(address)
        setBalance(ethers.formatUnits(rawBalance, TOKEN_DECIMALS))
      }
      
      return data.txHash
    } catch (e: any) {
      console.error("Mint API failed:", e)
      throw e
    }
  }

  return (
    <Web3Context.Provider
      value={{
        address,
        balance,
        nativeBalance,
        isConnected,
        provider,
        signer,
        contract,
        connect,
        disconnect,
        mintToken,
        createAuctionOnChain,
        commitBidOnChain,
        revealBidOnChain,
        endAuctionOnChain,
        getAuctionWinnerOnChain,
      }}
    >
      {children}
    </Web3Context.Provider>
  )
}

export function useWeb3() {
  return useContext(Web3Context)
}
