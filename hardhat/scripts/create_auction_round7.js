const hre = require("hardhat");
const mysql = require('mysql2/promise');
require('dotenv').config({ path: '.env.local' });

async function main() {
  const deployment = require("../../lib/contract-deployment.localhost.json");
  const contractAddress = deployment.auctionHouse;
  
  // Connect to DB
  const connection = await mysql.createConnection({
    host: process.env.MYSQL_HOST || 'localhost',
    port: process.env.MYSQL_PORT || 3306,
    user: process.env.MYSQL_USER || 'root',
    password: process.env.MYSQL_PASSWORD || '123456',
    database: process.env.MYSQL_DATABASE || 'blind_auction',
  });
  console.log("Connected to DB");

  // Get Signer (Admin)
  const [admin] = await hre.ethers.getSigners();
  const AuctionHouse = await hre.ethers.getContractFactory("AuctionHouse");
  const auctionHouse = AuctionHouse.attach(contractAddress).connect(admin);

  console.log("Creating Auction Round 7 (Chain ID 6)...");
  
  // Parameters
  const title = "第7轮-最终验证测试";
  const description = "请在此轮测试出价功能 (1小时时长)";
  const startPrice = hre.ethers.parseEther("0.01");
  const duration = 3600; // 1 hour in seconds
  const revealDuration = 3600;
  const ruleDigest = hre.ethers.solidityPackedKeccak256(
    ["uint256", "uint256", "uint256", "uint256", "string"],
    [startPrice, BigInt(duration), BigInt(revealDuration), 0n, ""]
  );
  
  // Create on Chain
  const tx = await auctionHouse.createAuction(
    title,
    description,
    startPrice,
    duration,
    revealDuration,
    ruleDigest
  );
  const receipt = await tx.wait();
  
  // Find Event
  let chainAuctionId = null;
  for (const log of receipt.logs) {
    try {
      const parsedLog = auctionHouse.interface.parseLog(log);
      if (parsedLog && parsedLog.name === "AuctionCreated") {
        chainAuctionId = parsedLog.args[0];
        break;
      }
    } catch (e) {}
  }
  
  console.log(`Auction created on chain. ID: ${chainAuctionId}`);
  
  if (chainAuctionId === null) {
    throw new Error("Failed to get auction ID from logs");
  }

  // Calculate times
  const now = new Date();
  const bidEnd = new Date(now.getTime() + duration * 3600 * 1000); // 1 hour
  const revealEnd = new Date(bidEnd.getTime() + revealDuration * 3600 * 1000); // +1 hour

  // Insert into DB
  console.log("Inserting into DB...");
  const [result] = await connection.execute(
    `INSERT INTO auctions (chain_auction_id, auctioneer_id, title, description, starting_price, deposit_rate, bid_period_end, reveal_period_end, contract_address, status, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      chainAuctionId.toString(),
      1, // Admin User ID
      title,
      description,
      "0.01", // string
      "10.00",
      bidEnd,
      revealEnd,
      contractAddress,
      "bidding",
      now
    ]
  );
  
  console.log(`Inserted into DB. New DB ID: ${result.insertId}`);
  await connection.end();
}

main()
  .then(() => process.exit(0))
  .catch((error) => {
    console.error(error);
    process.exit(1);
  });
