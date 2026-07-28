const hre = require("hardhat");
const { ethers } = hre;
const mysql = require('mysql2/promise');

async function main() {
    console.log("🚀 Starting Emergency Setup (Reveal Ready)...");

    // --- PART 1: CHAIN OPERATIONS ---
    const userAddress = "0x64c95b6d9e6fce8daff30df6a429ac06c1c8e905";
    // Impersonate
    try {
        await hre.network.provider.request({
            method: "hardhat_impersonateAccount",
            params: [userAddress],
        });
    } catch (e) { console.log("Impersonation skipped/already active"); }
    
    const signer = await ethers.getSigner(userAddress);

    // Contract
    const deployment = require("../../lib/contract-deployment.localhost.json");
    const auctionHouse = await ethers.getContractAt("AuctionHouse", deployment.auctionHouse, signer);
    const token = await ethers.getContractAt("IERC20", deployment.rmbToken, signer);

    // Create Auction (Duration: 1 hour)
    console.log("Creating Auction 4 on Chain...");
    const startPrice = ethers.parseUnits("1", 18);
    const ruleDigest = ethers.solidityPackedKeccak256(
        ["uint256", "uint256", "uint256", "uint256", "string"],
        [startPrice, 3600n, 3600n, 0n, ""]
    );
    const createTx = await auctionHouse.createAuction(
        "第4轮-可立即揭示", 
        "无需等待，直接测试揭示功能", 
        startPrice, 
        3600,
        3600,
        ruleDigest
    );
    await createTx.wait();
    
    // Get Auction ID (should be 3)
    const auctionId = await auctionHouse.nextAuctionId() - 1n;
    console.log("Chain Auction ID:", auctionId.toString());

    // Approve Token
    await token.approve(deployment.auctionHouse, ethers.parseUnits("10000", 18));

    // Commit Bid
    console.log("Committing Bid...");
    const bidAmount = ethers.parseUnits("1.5", 18);
    const salt = ethers.hexlify(ethers.randomBytes(32));
    const commitment = ethers.solidityPackedKeccak256(["uint256", "bytes32"], [bidAmount, salt]);
    
    const bidTx = await auctionHouse.commitBid(auctionId, commitment, bidAmount, { gasLimit: 500000 });
    await bidTx.wait();
    console.log("Bid Committed. Tx:", bidTx.hash);

    // FAST FORWARD TIME (1 hour + 5 seconds)
    console.log("⏩ Fast-forwarding time to Reveal Phase...");
    await hre.network.provider.send("evm_increaseTime", [3605]);
    await hre.network.provider.send("evm_mine");

    // --- PART 2: DB OPERATIONS ---
    console.log("Syncing to DB...");
    const connection = await mysql.createConnection({
        host: 'localhost',
        user: 'root',
        password: process.env.MYSQL_PASSWORD || '123456',
        database: 'blind_auction'
    });

    // Mark previous auctions ended
    await connection.execute("UPDATE auctions SET status = 'ended' WHERE status = 'bidding' OR status = 'revealing'");

    // Insert Auction 4 (Status: revealing)
    const now = new Date();
    // Bidding ended 5 seconds ago
    const biddingEnd = new Date(now.getTime() - 5000); 
    // Reveal ends in 1 hour
    const revealEnd = new Date(now.getTime() + 3600 * 1000); 

    const [res] = await connection.execute(`
        INSERT INTO auctions 
        (chain_auction_id, auctioneer_id, title, description, starting_price, deposit_rate, bid_period_end, reveal_period_end, contract_address, status, created_at)
        VALUES 
        (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NOW())
    `, [
        auctionId.toString(),
        1, // User 1
        "第4轮-可立即揭示 (测试版)", 
        "系统已自动快进时间，您现在可以直接点击“揭示”按钮！", 
        "1.00000000", 
        "10.00", 
        biddingEnd, 
        revealEnd, 
        deployment.auctionHouse,
        "revealing"
    ]);
    const dbAuctionId = res.insertId;
    console.log("DB Auction ID:", dbAuctionId);

    // Insert Bid
    await connection.execute(`
        INSERT INTO bid_commitments
        (auction_id, bidder_id, commitment_hash, deposit_amount, tx_hash, block_number, created_at)
        VALUES
        (?, ?, ?, ?, ?, ?, NOW())
    `, [
        dbAuctionId,
        1, // User 1
        commitment,
        "1.50000000",
        bidTx.hash,
        0
    ]);

    console.log("DB Sync Done.");
    console.log("---------------------------------------------------");
    console.log(`SALT: "${salt}"`);
    console.log(`CHAIN_ID: "${auctionId}"`);
    console.log("---------------------------------------------------");
    
    await connection.end();
}

main()
  .then(() => process.exit(0))
  .catch((error) => {
    console.error(error);
    process.exit(1);
  });
