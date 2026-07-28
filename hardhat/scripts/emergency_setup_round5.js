const hre = require("hardhat");
const { ethers } = hre;
const mysql = require('mysql2/promise');

async function main() {
    console.log("🚀 Starting Emergency Setup Round 5...");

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
    const deployment = require("../../lib/contract-deployment.localhost.json");
    const auctionHouse = await ethers.getContractAt("AuctionHouse", deployment.auctionHouse, signer);
    const token = await ethers.getContractAt("IERC20", deployment.rmbToken, signer);

    // Create Auction 5
    console.log("Creating Auction 5 on Chain...");
    const startPrice = ethers.parseUnits("1", 18);
    const ruleDigest = ethers.solidityPackedKeccak256(
        ["uint256", "uint256", "uint256", "uint256", "string"],
        [startPrice, 3600n, 3600n, 0n, ""]
    );
    const createTx = await auctionHouse.createAuction(
        "第5轮-最终测试", 
        "1小时后揭示", 
        startPrice, 
        3600,
        3600,
        ruleDigest
    );
    await createTx.wait();
    
    const auctionId = await auctionHouse.nextAuctionId() - 1n; // Should be 4
    console.log("Chain Auction ID:", auctionId.toString());

    // Bid
    await token.approve(deployment.auctionHouse, ethers.parseUnits("10000", 18));
    const bidAmount = ethers.parseUnits("1.5", 18);
    const salt = ethers.hexlify(ethers.randomBytes(32));
    const commitment = ethers.solidityPackedKeccak256(["uint256", "bytes32"], [bidAmount, salt]);
    
    const bidTx = await auctionHouse.commitBid(auctionId, commitment, bidAmount, { gasLimit: 500000 });
    await bidTx.wait();
    console.log("Bid Committed.");

    // --- PART 2: DB SYNC ---
    console.log("Syncing to DB...");
    const connection = await mysql.createConnection({
        host: 'localhost',
        user: 'root',
        password: process.env.MYSQL_PASSWORD || '123456',
        database: 'blind_auction'
    });

    // Mark all previous as ended
    await connection.execute("UPDATE auctions SET status = 'ended' WHERE status != 'ended'");

    const now = new Date();
    const biddingEnd = new Date(now.getTime() + 3600 * 1000);
    const revealEnd = new Date(now.getTime() + 7200 * 1000);

    const [res] = await connection.execute(`
        INSERT INTO auctions 
        (chain_auction_id, auctioneer_id, title, description, starting_price, deposit_rate, bid_period_end, reveal_period_end, contract_address, status, created_at)
        VALUES 
        (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NOW())
    `, [
        auctionId.toString(),
        1,
        "第5轮-最终测试 (等待1小时)", 
        "请耐心等待1小时后揭示", 
        "1.00000000", 
        "10.00", 
        biddingEnd, 
        revealEnd, 
        deployment.auctionHouse,
        "bidding"
    ]);
    const dbAuctionId = res.insertId;
    console.log("DB Auction ID:", dbAuctionId);

    await connection.execute(`
        INSERT INTO bid_commitments
        (auction_id, bidder_id, commitment_hash, deposit_amount, tx_hash, block_number, created_at)
        VALUES (?, ?, ?, ?, ?, ?, NOW())
    `, [dbAuctionId, 1, commitment, "1.50000000", bidTx.hash, 0]);

    console.log("---------------------------------------------------");
    console.log(`SALT: "${salt}"`);
    console.log(`CHAIN_ID: "${auctionId}"`);
    console.log("---------------------------------------------------");
    await connection.end();
}

main().then(() => process.exit(0)).catch(e => { console.error(e); process.exit(1); });
