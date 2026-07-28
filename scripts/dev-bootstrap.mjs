/**
 * 本地开发一键引导：拉起 Hardhat 节点、部署合约并写入 lib/contract-deployment.localhost.json，可选启动 Next。
 */
import { spawn, spawnSync } from "node:child_process"
import { readFileSync } from "node:fs"
import { resolve } from "node:path"

const ROOT = resolve(process.cwd())
const HARDHAT_DIR = resolve(ROOT, "hardhat")

const RPC_URL =
  process.env.RPC_URL ||
  process.env.NEXT_PUBLIC_RPC_URL ||
  "http://127.0.0.1:8545"

async function sleep(ms) {
  await new Promise((r) => setTimeout(r, ms))
}

async function rpcCall(method, params = []) {
  const res = await fetch(RPC_URL, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
  })
  if (!res.ok) throw new Error(`RPC ${method} failed: ${res.status}`)
  const json = await res.json()
  if (json.error) throw new Error(`RPC ${method} error: ${json.error.message}`)
  return json.result
}

async function waitForRpc({ timeoutMs = 20_000 } = {}) {
  const start = Date.now()
  while (Date.now() - start < timeoutMs) {
    try {
      await rpcCall("eth_chainId")
      return true
    } catch {
      await sleep(500)
    }
  }
  return false
}

function startHardhatNode() {
  // Keep it simple: run hardhat node in hardhat/ folder
  const child = spawn(
    process.platform === "win32" ? "npx.cmd" : "npx",
    ["hardhat", "node"],
    { cwd: HARDHAT_DIR, stdio: "inherit" },
  )
  return child
}

function runDeployLocal() {
  // This script writes lib/contract-deployment.localhost.json
  const cmd = process.platform === "win32" ? "npx.cmd" : "npx"
  const res = spawnSync(
    cmd,
    ["hardhat", "run", "scripts/deploy-local.js", "--network", "localhost"],
    { cwd: HARDHAT_DIR, stdio: "inherit" },
  )
  if (res.status !== 0) {
    throw new Error(`deploy-local failed with exit code ${res.status ?? "unknown"}`)
  }
}

function startNextDev() {
  const cmd = process.platform === "win32" ? "npm.cmd" : "npm"
  return spawn(cmd, ["run", "next:dev"], { cwd: ROOT, stdio: "inherit" })
}

function startCronReminders() {
  const cmd = process.platform === "win32" ? "npm.cmd" : "npm"
  return spawn(cmd, ["run", "cron:reminders"], { cwd: ROOT, stdio: "inherit" })
}

function startChainListener() {
  const cmd = process.platform === "win32" ? "npm.cmd" : "npm"
  return spawn(cmd, ["run", "chain:listener"], { cwd: ROOT, stdio: "inherit" })
}

function readDeploymentAddress() {
  try {
    const p = resolve(ROOT, "lib", "contract-deployment.localhost.json")
    const json = JSON.parse(readFileSync(p, "utf8"))
    return String(json?.auctionHouse || "").trim()
  } catch {
    return ""
  }
}

async function main() {
  console.log(`[dev-bootstrap] RPC_URL=${RPC_URL}`)

  let hardhatProc = null
  const rpcOk = await waitForRpc({ timeoutMs: 3_000 })
  if (!rpcOk) {
    console.log("[dev-bootstrap] RPC not reachable, starting hardhat node...")
    hardhatProc = startHardhatNode()
    const ready = await waitForRpc({ timeoutMs: 30_000 })
    if (!ready) {
      hardhatProc?.kill()
      throw new Error("Hardhat node did not become ready")
    }
  } else {
    console.log("[dev-bootstrap] RPC reachable")
  }

  const before = readDeploymentAddress()
  console.log(`[dev-bootstrap] deployment before: ${before || "(empty)"}`)
  console.log("[dev-bootstrap] running deploy-local to refresh addresses...")
  runDeployLocal()
  const after = readDeploymentAddress()
  console.log(`[dev-bootstrap] deployment after: ${after || "(empty)"}`)

  console.log("[dev-bootstrap] starting Next dev server...")
  const nextProc = startNextDev()
  console.log("[dev-bootstrap] starting cron reminders...")
  const cronProc = startCronReminders()

  // 默认启动链监听；可通过 CHAIN_LISTENER_ENABLED=0 关闭
  const listenerEnabled = process.env.CHAIN_LISTENER_ENABLED !== "0"
  const chainListenerProc = listenerEnabled ? startChainListener() : null

  const shutdown = (signal) => {
    console.log(`[dev-bootstrap] received ${signal}, shutting down...`)
    nextProc.kill()
    cronProc.kill()
    chainListenerProc?.kill()
    hardhatProc?.kill()
    process.exit(0)
  }

  process.on("SIGINT", shutdown)
  process.on("SIGTERM", shutdown)

  nextProc.on("exit", (code) => {
    cronProc.kill()
    chainListenerProc?.kill()
    hardhatProc?.kill()
    process.exit(code ?? 0)
  })
}

main().catch((e) => {
  console.error("[dev-bootstrap] failed:", e)
  process.exit(1)
})

