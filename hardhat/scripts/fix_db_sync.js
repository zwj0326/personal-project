const hre = require("hardhat");
const { ethers } = hre;
const mysql = require('mysql2/promise');

async function main() {
    console.log("Starting DB Fix...");
    
    // 1. Calculate Commitment
    // Salt from previous run
    const salt = "0x89702c213e5fda1efe3bd6c19b9eee01a469cf0dfad70375e704894f2a424048";
    const bidAmount = ethers.parseUnits("1.5", 18);
    // Recalculate hash to be sure
    const commitment = ethers.solidityPackedKeccak256(["uint256", "bytes32"], [bidAmount, salt]);
    const txHash = "0xc516b127b786cf4871aaee0e1dffb5a3016ea892d8bc5025174c17b4023bec72";
    
    // 2. Connect DB
    const connection = await mysql.createConnection({
        host: 'localhost',
        user: 'root',
        password: process.env.MYSQL_PASSWORD || '123456',
        database: 'blind_auction'
    });

    // 3. Mark Auction 2 as ENDED (since it's ended on chain)
    console.log("Updating Auction 2 to 'ended'...");
    await connection.execute("UPDATE auctions SET status = 'ended' WHERE id = 2");

    // 4. Insert Auction 3 (Chain ID 2)
    // Chain ID 2 details from check_contract_state
    const biddingEnd = new Date(1785393303 * 1000);
    const revealEnd = new Date(1798353303 * 1000);
    const contractAddress = "0xb552Cb4f724BBe0c0F8C6Ed05242458B22211CeA"; // From deployment json

    console.log("Inserting Auction 3...");
    const [res] = await connection.execute(`
        INSERT INTO auctions 
        (chain_auction_id, auctioneer_id, title, description, starting_price, deposit_rate, bid_period_end, reveal_period_end, contract_address, status, created_at)
        VALUES 
        (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NOW())
    `, [
        2, // chain_auction_id
        1, // auctioneer_id (User 1)
        "第3轮盲拍测试 (已修复)", 
        "系统自动同步的拍卖轮次，请在此出价", 
        "1.00000000", 
        "10.00", 
        biddingEnd, 
        revealEnd, 
        contractAddress,
        "bidding"
    ]);
    
    const auctionId = res.insertId;
    console.log("Inserted Auction ID:", auctionId);

    // 5. Insert Bid
    console.log("Inserting Bid...");
    await connection.execute(`
        INSERT INTO bid_commitments
        (auction_id, bidder_id, commitment_hash, deposit_amount, tx_hash, block_number, created_at)
        VALUES
        (?, ?, ?, ?, ?, ?, NOW())
    `, [
        auctionId,
        1, // User 1
        commitment,
        "1.50000000",
        txHash,
        0
    ]);

    console.log("Done! Please refresh the UI.");
    await connection.end();
}

main()
  .then(() => process.exit(0))
  .catch((error) => {
    console.error(error);
    process.exit(1);
  });
