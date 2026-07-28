/**
 * 定时任务：按 cron 扫描即将进入揭示期/已结束的拍卖，写入站内通知等（可选链上读状态）。
 */
import cron from "node-cron"
import mysql from "mysql2/promise"
import dotenv from "dotenv"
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

async function ensureNotificationsTable(connection) {
  await connection.execute(
    `CREATE TABLE IF NOT EXISTS notifications (
      id INT AUTO_INCREMENT PRIMARY KEY,
      user_id INT NOT NULL,
      type VARCHAR(32) NOT NULL,
      title VARCHAR(255) NOT NULL,
      content TEXT NOT NULL,
      link VARCHAR(255) NULL,
      scheduled_for DATETIME NULL,
      sent_at DATETIME NULL,
      read_at DATETIME NULL,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      INDEX idx_user (user_id),
      INDEX idx_sent (sent_at),
      INDEX idx_scheduled (scheduled_for)
    )`
  )

  await connection.execute(
    `CREATE TABLE IF NOT EXISTS auction_favorites (
      id INT AUTO_INCREMENT PRIMARY KEY,
      user_id INT NOT NULL,
      auction_id INT NOT NULL,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      UNIQUE KEY uniq_user_auction (user_id, auction_id),
      INDEX idx_user (user_id),
      INDEX idx_auction (auction_id)
    )`
  )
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
  if (Array.isArray(rows) && rows.length > 0) return rows[0].id
  return null
}

function getChainConfig() {
  const rpcUrl = process.env.RPC_URL || process.env.NEXT_PUBLIC_RPC_URL || "http://127.0.0.1:8545"
  const defaultContractAddress =
    readDeploymentAddress() || process.env.AUCTION_HOUSE_ADDRESS || process.env.NEXT_PUBLIC_AUCTION_ADDRESS
  const tokenDecimals = Number.parseInt(process.env.TOKEN_DECIMALS || process.env.NEXT_PUBLIC_TOKEN_DECIMALS || "18")
  const pk =
    process.env.AUCTION_ADMIN_PRIVATE_KEY ||
    process.env.ADMIN_PRIVATE_KEY ||
    process.env.DEPLOYER_PRIVATE_KEY ||
    ""

  if (!defaultContractAddress) return null
  return { rpcUrl, defaultContractAddress, tokenDecimals, pk }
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

async function autoSettleEndedAuctions(connection, chainConfig) {
  if (!chainConfig) return

  const provider = new ethers.JsonRpcProvider(chainConfig.rpcUrl)
  const signer = chainConfig.pk ? new ethers.Wallet(chainConfig.pk, provider) : await provider.getSigner(0)

  const auctionsToSettle = await connection.execute(
    `SELECT a.id, a.chain_auction_id, COALESCE(NULLIF(a.contract_address, ''), ?) AS contract_address
     FROM auctions a
     LEFT JOIN settlements s ON s.auction_id = a.id
     WHERE a.status = 'ended'
       AND a.chain_auction_id IS NOT NULL
       AND s.auction_id IS NULL
     ORDER BY a.reveal_period_end ASC
     LIMIT 20`,
    [chainConfig.defaultContractAddress],
  )

  const rows = Array.isArray(auctionsToSettle[0]) ? auctionsToSettle[0] : []
  for (const row of rows) {
    const dbAuctionId = Number(row.id)
    const chainAuctionId = BigInt(row.chain_auction_id)
    const contractAddress = String(row.contract_address || "").trim()
    if (!contractAddress) continue

    try {
      const contract = new ethers.Contract(
        contractAddress,
        [
          "function endAuction(uint256 auctionId)",
          "function getAuction(uint256 auctionId) view returns (address seller, string name, string description, uint256 startPrice, uint256 highestBid, address highestBidder, uint64 biddingEnd, uint64 revealEnd, bool ended)",
          "event AuctionEnded(uint256 indexed auctionId, address indexed winner, uint256 amount)",
        ],
        signer,
      )

      const tx = await contract.endAuction(chainAuctionId)
      const receipt = await tx.wait()
      if (!receipt || receipt.status !== 1) {
        console.warn(`[cron-reminders] auto settle failed (reverted): auction_id=${dbAuctionId}, tx=${tx.hash}`)
        continue
      }

      const iface = new ethers.Interface([
        "event AuctionEnded(uint256 indexed auctionId, address indexed winner, uint256 amount)",
      ])

      let winnerAddress = null
      let winningBid = null
      for (const log of receipt.logs) {
        try {
          const parsed = iface.parseLog(log)
          if (parsed?.name !== "AuctionEnded") continue
          const evtAuctionId = String(parsed.args.auctionId?.toString?.() ?? "")
          if (evtAuctionId !== String(chainAuctionId)) continue
          const w = String(parsed.args.winner)
          winnerAddress = w.toLowerCase() === ethers.ZeroAddress.toLowerCase() ? null : w
          const amount = parsed.args.amount
          winningBid = amount && amount > 0n ? ethers.formatUnits(amount, chainConfig.tokenDecimals) : null
          break
        } catch {
          // ignore unrelated logs
        }
      }

      const winnerId = winnerAddress ? await resolveUserIdByWallet(connection, winnerAddress) : null

      await connection.execute(
        `INSERT INTO settlements (auction_id, winner_id, winner_address, winning_bid, tx_hash, settled_at)
         VALUES (?, ?, ?, ?, ?, NOW())
         ON DUPLICATE KEY UPDATE
           winner_id = VALUES(winner_id),
           winner_address = VALUES(winner_address),
           winning_bid = VALUES(winning_bid),
           tx_hash = VALUES(tx_hash),
           settled_at = VALUES(settled_at)`,
        [dbAuctionId, winnerId, winnerAddress, winningBid, tx.hash],
      )

      await connection.execute(`UPDATE auctions SET status = 'settled' WHERE id = ?`, [dbAuctionId])
      console.log(`[cron-reminders] auto settled auction_id=${dbAuctionId}, tx=${tx.hash}`)
    } catch (e) {
      const msg = String(e?.message || e)
      if (msg.includes("already ended")) {
        try {
          const readContract = new ethers.Contract(
            contractAddress,
            [
              "function getAuction(uint256 auctionId) view returns (address seller, string name, string description, uint256 startPrice, uint256 highestBid, address highestBidder, uint64 biddingEnd, uint64 revealEnd, bool ended)",
            ],
            provider,
          )
          const auctionData = await readContract.getAuction(chainAuctionId)
          const winnerAddress =
            auctionData?.highestBidder && String(auctionData.highestBidder).toLowerCase() !== ethers.ZeroAddress.toLowerCase()
              ? String(auctionData.highestBidder)
              : null
          const winningBid =
            auctionData?.highestBid && auctionData.highestBid > 0n
              ? ethers.formatUnits(auctionData.highestBid, chainConfig.tokenDecimals)
              : null
          const winnerId = winnerAddress ? await resolveUserIdByWallet(connection, winnerAddress) : null

          await connection.execute(
            `INSERT INTO settlements (auction_id, winner_id, winner_address, winning_bid, tx_hash, settled_at)
             VALUES (?, ?, ?, ?, ?, NOW())
             ON DUPLICATE KEY UPDATE
               winner_id = VALUES(winner_id),
               winner_address = VALUES(winner_address),
               winning_bid = VALUES(winning_bid),
               tx_hash = VALUES(tx_hash),
               settled_at = VALUES(settled_at)`,
            [dbAuctionId, winnerId, winnerAddress, winningBid, "chain-sync:already-ended"],
          )
          await connection.execute(`UPDATE auctions SET status = 'settled' WHERE id = ?`, [dbAuctionId])
          console.log(`[cron-reminders] synced already-ended auction_id=${dbAuctionId} from chain state`)
          continue
        } catch (syncErr) {
          console.warn(
            `[cron-reminders] auto settle sync failed: auction_id=${dbAuctionId}`,
            syncErr?.message || syncErr,
          )
          continue
        }
      }
      console.warn(`[cron-reminders] auto settle error: auction_id=${dbAuctionId}`, e?.message || e)
    }
  }
}

async function runOnce(connection, chainConfig) {
  await ensureNotificationsTable(connection)

  await connection.execute(
    `UPDATE auctions 
     SET status = 'revealing' 
     WHERE status = 'bidding' AND bid_period_end <= NOW()`
  )

  await connection.execute(
    `UPDATE auctions 
     SET status = 'ended' 
     WHERE status = 'revealing' AND reveal_period_end <= NOW()`
  )

  const dueWindowMinutes = Number.parseInt(process.env.CRON_DUE_WINDOW_MINUTES || "10")
  const dueMinutes = dueWindowMinutes > 0 ? dueWindowMinutes : 10

  const scheduleBiddingReminder = async (hours) => {
    const type = hours === 24 ? "bid_end_24h" : "bid_end_1h"
    const title = "投标期即将结束"
    const label = hours === 24 ? "24小时" : "1小时"

    await connection.execute(
      `
      INSERT INTO notifications (user_id, type, title, content, link, scheduled_for, sent_at, created_at)
      SELECT
        af.user_id,
        ?,
        ?,
        CONCAT('拍卖「', a.title, '」投标期将在', ?, '后结束，请及时提交投标承诺。'),
        CONCAT('/auctions/', a.id),
        DATE_SUB(a.bid_period_end, INTERVAL ? HOUR),
        NOW(),
        NOW()
      FROM auctions a
      JOIN auction_favorites af ON af.auction_id = a.id
      WHERE a.status = 'bidding'
        AND a.bid_period_end BETWEEN DATE_ADD(NOW(), INTERVAL ? HOUR) AND DATE_ADD(DATE_ADD(NOW(), INTERVAL ? HOUR), INTERVAL ? MINUTE)
        AND NOT EXISTS (
          SELECT 1 FROM notifications n
          WHERE n.user_id = af.user_id
            AND n.type = ?
            AND n.link = CONCAT('/auctions/', a.id)
            AND n.scheduled_for = DATE_SUB(a.bid_period_end, INTERVAL ? HOUR)
        )
      `,
      [type, title, label, hours, hours, hours, dueMinutes, type, hours]
    )
  }

  const scheduleRevealReminder = async (hours) => {
    const type = hours === 24 ? "reveal_end_24h" : "reveal_end_1h"
    const title = "揭示期即将结束"
    const label = hours === 24 ? "24小时" : "1小时"

    await connection.execute(
      `
      INSERT INTO notifications (user_id, type, title, content, link, scheduled_for, sent_at, created_at)
      SELECT DISTINCT
        c.bidder_id,
        ?,
        ?,
        CONCAT('拍卖「', a.title, '」揭示期将在', ?, '后结束，请尽快揭示出价（提交原始出价与盐值）。'),
        CONCAT('/auctions/', a.id),
        DATE_SUB(a.reveal_period_end, INTERVAL ? HOUR),
        NOW(),
        NOW()
      FROM auctions a
      JOIN bid_commitments c ON c.auction_id = a.id
      LEFT JOIN bid_reveals r ON r.commitment_id = c.id
      WHERE a.status = 'revealing'
        AND r.id IS NULL
        AND a.reveal_period_end BETWEEN DATE_ADD(NOW(), INTERVAL ? HOUR) AND DATE_ADD(DATE_ADD(NOW(), INTERVAL ? HOUR), INTERVAL ? MINUTE)
        AND NOT EXISTS (
          SELECT 1 FROM notifications n
          WHERE n.user_id = c.bidder_id
            AND n.type = ?
            AND n.link = CONCAT('/auctions/', a.id)
            AND n.scheduled_for = DATE_SUB(a.reveal_period_end, INTERVAL ? HOUR)
        )
      `,
      [type, title, label, hours, hours, hours, dueMinutes, type, hours]
    )
  }

  await scheduleBiddingReminder(24)
  await scheduleBiddingReminder(1)
  await scheduleRevealReminder(24)
  await scheduleRevealReminder(1)
  await autoSettleEndedAuctions(connection, chainConfig)
}

async function main() {
  const connection = await mysql.createConnection(getDbConfig())
  const chainConfig = getChainConfig()

  const safeRunOnce = async () => {
    try {
      await runOnce(connection, chainConfig)
    } catch (e) {
      console.error("[cron-reminders] tick failed:", e)
    }
  }

  await safeRunOnce()

  cron.schedule("* * * * *", safeRunOnce)

  process.on("SIGINT", async () => {
    try {
      await connection.end()
    } finally {
      process.exit(0)
    }
  })
}

main().catch((e) => {
  console.error("[cron-reminders] fatal:", e)
  process.exit(1)
})

