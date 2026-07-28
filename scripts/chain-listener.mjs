/**
 * 链上事件监听进程：轮询（或跟随）AuctionHouse 合约日志，
 * 将 AuctionCreated / BidCommitted / BidRevealed / AuctionEnded 等同步到 MySQL（承诺、揭示、结算等）。
 * 与 app/api 配合：补全链下数据、更新 chain_sync_state。
 */
import dotenv from "dotenv"
import mysql from "mysql2/promise"
import { ethers } from "ethers"
import { readFileSync } from "node:fs"
import { resolve } from "node:path"

dotenv.config({ path: ".env.local" })

function getDbConfig() {
  return {
    host: process.env.MYSQL_HOST || "localhost",
    port: Number.parseInt(process.env.MYSQL_PORT || "3306"),
    user: process.env.MYSQL_USER || "root",
    password: process.env.MYSQL_PASSWORD || "123456",
    database: process.env.MYSQL_DATABASE || "blind_auction",
  }
}

function getListenerConfig() {
  const rpcUrl = process.env.RPC_URL || process.env.NEXT_PUBLIC_RPC_URL || "http://127.0.0.1:8545"
  const contractAddress =
    readDeploymentAddress() || process.env.AUCTION_HOUSE_ADDRESS || process.env.NEXT_PUBLIC_AUCTION_ADDRESS
  const tokenDecimals = Number.parseInt(process.env.TOKEN_DECIMALS || process.env.NEXT_PUBLIC_TOKEN_DECIMALS || "18")
  const pollIntervalMs = Number.parseInt(process.env.CHAIN_LISTENER_POLL_MS || "5000")
  const batchSize = Number.parseInt(process.env.CHAIN_LISTENER_BATCH_SIZE || "2000")
  const startBlock = process.env.CHAIN_LISTENER_START_BLOCK ? BigInt(process.env.CHAIN_LISTENER_START_BLOCK) : null

  if (!contractAddress) throw new Error("Missing AUCTION_HOUSE_ADDRESS (or NEXT_PUBLIC_AUCTION_ADDRESS)")

  return {
    rpcUrl,
    contractAddress,
    tokenDecimals,
    pollIntervalMs: pollIntervalMs > 0 ? pollIntervalMs : 5000,
    batchSize: batchSize > 0 ? batchSize : 2000,
    startBlock,
  }
}

function readDeploymentAddress() {
  try {
    const p = resolve(process.cwd(), "lib", "contract-deployment.localhost.json")
    const json = JSON.parse(readFileSync(p, "utf8"))
    return String(json?.auctionHouse || "").trim()
  } catch {
    return ""
  }
}

const ABI = [
  "event AuctionCreated(uint256 indexed auctionId, address indexed seller, string name, uint256 startPrice, uint64 biddingEnd, uint64 revealEnd, bytes32 ruleDigest)",
  "event BidCommitted(uint256 indexed auctionId, address indexed bidder, bytes32 commitment, uint256 deposit)",
  "event BidRevealed(uint256 indexed auctionId, address indexed bidder, uint256 amount, bytes32 salt, bool isValid)",
  "event AuctionEnded(uint256 indexed auctionId, address indexed winner, uint256 amount)",
]

async function ensureTables(connection) {
  await connection.execute(
    `CREATE TABLE IF NOT EXISTS bid_commitments (
      id INT AUTO_INCREMENT PRIMARY KEY,
      auction_id INT NOT NULL,
      bidder_id INT NOT NULL,
      commitment_hash VARCHAR(66) NOT NULL,
      deposit_amount DECIMAL(20, 8) NOT NULL,
      tx_hash VARCHAR(66) NOT NULL,
      block_number INT NOT NULL DEFAULT 0,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      INDEX idx_auction (auction_id),
      INDEX idx_bidder (bidder_id),
      INDEX idx_tx (tx_hash)
    )`
  )

  await connection.execute(
    `CREATE TABLE IF NOT EXISTS bid_reveals (
      id INT AUTO_INCREMENT PRIMARY KEY,
      commitment_id INT NOT NULL,
      bid_amount DECIMAL(20, 8) NOT NULL,
      salt VARCHAR(66) NOT NULL,
      is_valid TINYINT(1) NOT NULL DEFAULT 0,
      tx_hash VARCHAR(66) NOT NULL,
      revealed_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      UNIQUE KEY uniq_commitment (commitment_id),
      INDEX idx_tx (tx_hash),
      INDEX idx_valid (is_valid)
    )`
  )

  await connection.execute(
    `CREATE TABLE IF NOT EXISTS settlements (
      id INT AUTO_INCREMENT PRIMARY KEY,
      auction_id INT NOT NULL,
      winner_id INT NULL,
      winner_address VARCHAR(42) NULL,
      winning_bid DECIMAL(20, 8) NULL,
      tx_hash VARCHAR(66) NOT NULL,
      settled_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      UNIQUE KEY uniq_auction (auction_id),
      INDEX idx_winner (winner_id),
      INDEX idx_winner_addr (winner_address),
      INDEX idx_tx (tx_hash)
    )`
  )

  try {
    await connection.execute(`ALTER TABLE settlements ADD COLUMN winner_address VARCHAR(42) NULL AFTER winner_id`)
  } catch (e) {
    if (!/Duplicate column name/i.test(String(e.message))) console.warn("settlements.winner_address:", e?.message || e)
  }

  await connection.execute(
    `CREATE TABLE IF NOT EXISTS wallet_bindings (
      id INT AUTO_INCREMENT PRIMARY KEY,
      user_id INT NOT NULL,
      wallet_address VARCHAR(42) NOT NULL,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      UNIQUE KEY uniq_wallet_bindings_user (user_id),
      UNIQUE KEY uniq_wallet_bindings_address (wallet_address)
    )`,
  )

  await connection.execute(
    `CREATE TABLE IF NOT EXISTS chain_sync_state (
      id INT AUTO_INCREMENT PRIMARY KEY,
      contract_address VARCHAR(42) NOT NULL,
      last_block BIGINT NOT NULL DEFAULT 0,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      UNIQUE KEY uniq_contract (contract_address)
    )`
  )
}

async function getLastProcessedBlock(connection, contractAddress) {
  const [rows] = await connection.execute(
    `SELECT last_block FROM chain_sync_state WHERE contract_address = ? LIMIT 1`,
    [contractAddress],
  )
  if (Array.isArray(rows) && rows.length > 0) return BigInt(rows[0].last_block || 0)
  return 0n
}

async function setLastProcessedBlock(connection, contractAddress, lastBlock) {
  await connection.execute(
    `INSERT INTO chain_sync_state (contract_address, last_block)
     VALUES (?, ?)
     ON DUPLICATE KEY UPDATE last_block = VALUES(last_block)`,
    [contractAddress, lastBlock.toString()],
  )
}

async function resolveAuctionDbId(connection, contractAddress, chainAuctionId) {
  const [rows] = await connection.execute(
    `SELECT id, starting_price, deposit_rate, chain_tx_hash, chain_auction_id
     FROM auctions 
     WHERE chain_auction_id = ? AND (contract_address = ? OR contract_address IS NULL)
     LIMIT 1`,
    [chainAuctionId.toString(), contractAddress],
  )
  if (!Array.isArray(rows) || rows.length === 0) return null
  return rows[0]
}

async function resolveUserIdByWallet(connection, walletAddress) {
  const [wb] = await connection.execute(
    `SELECT user_id FROM wallet_bindings WHERE LOWER(wallet_address) = LOWER(?) LIMIT 1`,
    [walletAddress],
  )
  if (Array.isArray(wb) && wb.length > 0) return wb[0].user_id
  const [rows] = await connection.execute(
    `SELECT id FROM users WHERE wallet_address IS NOT NULL AND LOWER(wallet_address) = LOWER(?) LIMIT 1`,
    [walletAddress],
  )
  if (!Array.isArray(rows) || rows.length === 0) return null
  return rows[0].id
}

async function handleAuctionCreated(connection, evt, contractAddress) {
  const chainAuctionId = evt.args.auctionId
  const txHash = evt.log.transactionHash
  const biddingEnd = evt.args.biddingEnd
  const revealEnd = evt.args.revealEnd

  await connection.execute(
    `UPDATE auctions
     SET chain_auction_id = COALESCE(chain_auction_id, ?),
         contract_address = COALESCE(contract_address, ?),
         bid_period_end = COALESCE(bid_period_end, FROM_UNIXTIME(?)),
         reveal_period_end = COALESCE(reveal_period_end, FROM_UNIXTIME(?))
     WHERE chain_tx_hash = ?`,
    [chainAuctionId.toString(), contractAddress, Number(biddingEnd), Number(revealEnd), txHash],
  )
}

async function handleBidCommitted(connection, evt, config) {
  const chainAuctionId = evt.args.auctionId
  const bidder = evt.args.bidder
  const commitment = evt.args.commitment
  const deposit = evt.args.deposit
  const txHash = evt.log.transactionHash
  const blockNumber = evt.log.blockNumber

  const auctionRow = await resolveAuctionDbId(connection, config.contractAddress, chainAuctionId)
  if (!auctionRow) return

  const userId = await resolveUserIdByWallet(connection, bidder)
  if (!userId) return

  await connection.execute(
    `DELETE c
     FROM bid_commitments c
     LEFT JOIN bid_reveals r ON r.commitment_id = c.id
     WHERE c.auction_id = ? AND c.bidder_id = ? AND r.id IS NULL`,
    [auctionRow.id, userId],
  )

  const depositStr = ethers.formatUnits(deposit, config.tokenDecimals)

  await connection.execute(
    `INSERT INTO bid_commitments (auction_id, bidder_id, commitment_hash, deposit_amount, tx_hash, block_number, created_at)
     VALUES (?, ?, ?, ?, ?, ?, NOW())`,
    [auctionRow.id, userId, commitment, depositStr, txHash, blockNumber],
  )
}

async function handleBidRevealed(connection, evt, config) {
  const chainAuctionId = evt.args.auctionId
  const bidder = evt.args.bidder
  const amount = evt.args.amount
  const salt = evt.args.salt
  const isValid = evt.args.isValid
  const txHash = evt.log.transactionHash

  const auctionRow = await resolveAuctionDbId(connection, config.contractAddress, chainAuctionId)
  if (!auctionRow) return

  const userId = await resolveUserIdByWallet(connection, bidder)
  if (!userId) return

  const commitmentHash = ethers.solidityPackedKeccak256(["uint256", "bytes32"], [amount, salt])
  const [commitments] = await connection.execute(
    `SELECT id, deposit_amount FROM bid_commitments
     WHERE auction_id = ? AND bidder_id = ? AND commitment_hash = ?
     ORDER BY id DESC
     LIMIT 1`,
    [auctionRow.id, userId, commitmentHash],
  )

  if (!Array.isArray(commitments) || commitments.length === 0) return
  const commitmentId = commitments[0].id

  const bidAmountStr = ethers.formatUnits(amount, config.tokenDecimals)

  await connection.execute(
    `INSERT INTO bid_reveals (commitment_id, bid_amount, salt, is_valid, tx_hash, revealed_at)
     VALUES (?, ?, ?, ?, ?, NOW())
     ON DUPLICATE KEY UPDATE
       bid_amount = VALUES(bid_amount),
       salt = VALUES(salt),
       is_valid = VALUES(is_valid),
       tx_hash = VALUES(tx_hash),
       revealed_at = VALUES(revealed_at)`,
    [commitmentId, bidAmountStr, salt, isValid ? 1 : 0, txHash],
  )
}

async function handleAuctionEnded(connection, evt, config) {
  const chainAuctionId = evt.args.auctionId
  const winner = evt.args.winner
  const amount = evt.args.amount
  const txHash = evt.log.transactionHash

  const auctionRow = await resolveAuctionDbId(connection, config.contractAddress, chainAuctionId)
  if (!auctionRow) return

  const winnerId = winner && winner !== ethers.ZeroAddress ? await resolveUserIdByWallet(connection, winner) : null
  const amountStr = amount && amount > 0 ? ethers.formatUnits(amount, config.tokenDecimals) : null

  const winnerAddrStr =
    winner && winner !== ethers.ZeroAddress ? String(winner) : null

  await connection.execute(
    `INSERT INTO settlements (auction_id, winner_id, winner_address, winning_bid, tx_hash, settled_at)
     VALUES (?, ?, ?, ?, ?, NOW())
     ON DUPLICATE KEY UPDATE
       winner_id = VALUES(winner_id),
       winner_address = VALUES(winner_address),
       winning_bid = VALUES(winning_bid),
       tx_hash = VALUES(tx_hash),
       settled_at = VALUES(settled_at)`,
    [auctionRow.id, winnerId, winnerAddrStr, amountStr, txHash],
  )

  await connection.execute(
    `UPDATE auctions SET status = 'settled' WHERE id = ? AND status IN ('bidding','revealing','ended','settled')`,
    [auctionRow.id],
  )
}

async function processLogs(connection, provider, config, fromBlock, toBlock) {
  const iface = new ethers.Interface(ABI)
  const topics = [
    iface.getEvent("AuctionCreated").topicHash,
    iface.getEvent("BidCommitted").topicHash,
    iface.getEvent("BidRevealed").topicHash,
    iface.getEvent("AuctionEnded").topicHash,
  ]

  const logs = await provider.getLogs({
    address: config.contractAddress,
    fromBlock: Number(fromBlock),
    toBlock: Number(toBlock),
    topics: [topics],
  })

  if (logs.length === 0) return

  for (const log of logs) {
    const parsed = iface.parseLog(log)
    const evt = { args: parsed.args, log }

    if (parsed.name === "AuctionCreated") {
      await handleAuctionCreated(connection, evt, config.contractAddress)
    } else if (parsed.name === "BidCommitted") {
      await handleBidCommitted(connection, evt, config)
    } else if (parsed.name === "BidRevealed") {
      await handleBidRevealed(connection, evt, config)
    } else if (parsed.name === "AuctionEnded") {
      await handleAuctionEnded(connection, evt, config)
    }
  }
}

async function main() {
  const config = getListenerConfig()
  const provider = new ethers.JsonRpcProvider(config.rpcUrl)
  const connection = await mysql.createConnection(getDbConfig())

  await ensureTables(connection)

  const current = await provider.getBlockNumber()
  const dbLast = await getLastProcessedBlock(connection, config.contractAddress)
  let fromBlock = config.startBlock !== null ? config.startBlock : dbLast + 1n
  if (fromBlock < 0n) fromBlock = 0n

  let stopped = false
  const stop = async () => {
    if (stopped) return
    stopped = true
    try {
      await connection.end()
    } finally {
      process.exit(0)
    }
  }

  process.on("SIGINT", stop)
  process.on("SIGTERM", stop)

  let warnedNodeIndexGap = false

  while (!stopped) {
    try {
      const head = BigInt(await provider.getBlockNumber())
      if (fromBlock > head) {
        await new Promise((r) => setTimeout(r, config.pollIntervalMs))
        continue
      }

      const toBlock = fromBlock + BigInt(config.batchSize) - 1n > head ? head : fromBlock + BigInt(config.batchSize) - 1n
      await processLogs(connection, provider, config, fromBlock, toBlock)
      await setLastProcessedBlock(connection, config.contractAddress, toBlock)
      fromBlock = toBlock + 1n
    } catch (e) {
      const msg = String(e?.message || e)
      // Some local geth/dev chains may temporarily fail historical eth_getLogs with "pebble: not found".
      // Fast-forward the cursor to the current head so the listener can keep following new blocks.
      if (msg.includes("pebble: not found")) {
        try {
          const headNow = BigInt(await provider.getBlockNumber())
          fromBlock = headNow + 1n
          await setLastProcessedBlock(connection, config.contractAddress, headNow)
          if (!warnedNodeIndexGap) {
            console.warn("[chain-listener] historical logs unavailable on current node; switching to follow mode")
            warnedNodeIndexGap = true
          }
          console.warn(`[chain-listener] resume from latest block ${headNow}`)
          await new Promise((r) => setTimeout(r, config.pollIntervalMs))
          continue
        } catch {
          // keep default retry behavior if head cannot be fetched
        }
      }
      console.error("[chain-listener] tick failed:", e)
      await new Promise((r) => setTimeout(r, config.pollIntervalMs))
    }
  }
}

main().catch((e) => {
  console.error("[chain-listener] fatal:", e)
  process.exit(1)
})
