const hre = require("hardhat");
const { ethers } = hre;
const mysql = require('mysql2/promise');

async function main() {
    console.log("🚀 Fixing User Issues...");

    const connection = await mysql.createConnection({
        host: 'localhost',
        user: 'root',
        password: '123456',
        database: 'blind_auction'
    });

    // 1. Reopen Auction 2 (Round 3)
    console.log("Reopening Auction 2 (Round 3)...");
    await connection.execute("UPDATE auctions SET status = 'bidding' WHERE id = 2");
    console.log("✅ Auction 2 status restored to 'bidding'.");

    // 2. Create Round 6 (Clean, for manual testing)
    console.log("Creating Round 6 (Manual Test)...");
    
    // Impersonate to create auction
    const userAddress = "0x64c95b6d9e6fce8daff30df6a429ac06c1c8e905"; // Use same user or admin? 
    // Ideally use a different account to be the auctioneer? 
    // But we only have User 1 in DB.
    // Let's use User 1.
    
    try {
        await hre.network.provider.request({
            method: "hardhat_impersonateAccount",
            params: [userAddress],
        });
    } catch (e) { console.log("Impersonation skipped"); }
    const signer = await ethers.getSigner(userAddress);

    const deployment = require("../../lib/contract-deployment.localhost.json");
    const auctionHouse = await ethers.getContractAt("AuctionHouse", deployment.auctionHouse, signer);

    // Create Auction
    // 1 hour duration
    const startPrice = ethers.parseUnits("0.1", 18);
    const ruleDigest = ethers.solidityPackedKeccak256(
        ["uint256", "uint256", "uint256", "uint256", "string"],
        [startPrice, 3600n, 3600n, 0n, ""]
    );
    const createTx = await auctionHouse.createAuction(
        "第6轮-完全自主测试", 
        "请重置MetaMask后亲自出价 (1小时时长)", 
        startPrice, 
        3600,
        3600,
        ruleDigest
    );
    const receipt = await createTx.wait();
    
    let auctionId;
    for (const log of receipt.logs) {
        try {
            const parsed = auctionHouse.interface.parseLog(log);
            if (parsed && parsed.name === "AuctionCreated") {
                auctionId = parsed.args.auctionId;
                console.log(`Chain Auction ID: ${auctionId}`);
                break;
            }
        } catch (e) {}
    }

    // Sync to DB
    const biddingEnd = new Date(Date.now() + 3600 * 1000); // 1 hour
    const revealEnd = new Date(Date.now() + 7200 * 1000); // 2 hours

    const [result] = await connection.execute(`
        INSERT INTO auctions 
        (chain_auction_id, auctioneer_id, title, description, starting_price, deposit_rate, bid_period_end, reveal_period_end, contract_address, status, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NOW())
    `, [auctionId.toString(), 1, "第6轮-完全自主测试", "请重置MetaMask后亲自出价 (1小时时长)", "0.10000000", "10.00", biddingEnd, revealEnd, deployment.auctionHouse, "bidding"]);
    
    console.log(`✅ Round 6 Created in DB (ID: ${result.insertId}).`);

    await connection.end();
}

main().catch(console.error);
