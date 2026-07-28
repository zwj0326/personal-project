
const { ethers } = require("ethers");
const fs = require('fs');
const mysql = require('mysql2/promise');
require('dotenv').config({ path: '.env.local' });

async function main() {
    const provider = new ethers.JsonRpcProvider("http://127.0.0.1:8545");
    
    // Contract address from contract-deployment.localhost.json
    const contractAddress = "0xb552Cb4f724BBe0c0F8C6Ed05242458B22211CeA";
    const ABI = [
        "function createAuction(string name, string description, uint256 startPrice, uint256 biddingDuration, uint256 revealDuration, bytes32 ruleDigest) returns (uint256)",
        "event AuctionCreated(uint256 indexed auctionId, address indexed seller, string name, uint256 startPrice, uint64 biddingEnd, uint64 revealEnd, bytes32 ruleDigest)"
    ];
    
    // Use account #0 as seller
    const signer = await provider.getSigner(0);
    const contract = new ethers.Contract(contractAddress, ABI, signer);
    
    try {
        console.log("Creating new blind auction...");
        
        // biddingDuration: 1 hour, revealDuration: 1 hour
        // Create tx
        const ruleDigest = ethers.solidityPackedKeccak256(
            ["uint256", "uint256", "uint256", "uint256", "string"],
            [ethers.parseEther("1.0"), 1n, 1n, 0n, ""]
        );
        const tx = await contract.createAuction(
            "测试盲拍", 
            "这是一个测试用的盲拍拍卖", 
            ethers.parseEther("1.0"), // Start price 1 ETH/Token
            1, // 1 hour bidding
            1,  // 1 hour reveal
            ruleDigest
        );
        
        console.log("Transaction hash:", tx.hash);
        const receipt = await tx.wait();
        
        let auctionId, biddingEnd, revealEnd;

        // Find the AuctionCreated event
        // Note: ethers v6 log parsing might be different, trying manual find
        for (const log of receipt.logs) {
            try {
                const parsed = contract.interface.parseLog(log);
                if (parsed && parsed.name === "AuctionCreated") {
                    auctionId = parsed.args.auctionId;
                    biddingEnd = parsed.args.biddingEnd;
                    revealEnd = parsed.args.revealEnd;
                    console.log("Auction Created!");
                    console.log("Auction ID:", auctionId.toString());
                    console.log("Seller:", parsed.args.seller);
                    console.log("Name:", parsed.args.name);
                    console.log("Start Price:", ethers.formatEther(parsed.args.startPrice));
                    console.log("Bidding End:", biddingEnd.toString());
                    console.log("Reveal End:", revealEnd.toString());
                    break;
                }
            } catch (e) {
                // ignore
            }
        }
        
        if (auctionId !== undefined) {
             // Update DB
             const connection = await mysql.createConnection({
                host: process.env.MYSQL_HOST || 'localhost',
                user: process.env.MYSQL_USER || 'root',
                password: process.env.MYSQL_PASSWORD || '123456',
                database: process.env.MYSQL_DATABASE || 'blind_auction'
              });
            
              console.log('Connected to database.');
              
              // Update Auction 3 (or whatever ID user was using)
              // Let's assume ID 3 based on context
              const targetDbId = 3;
              
              // Convert timestamps to Date objects
              const bidEndDate = new Date(Number(biddingEnd) * 1000);
              const revealEndDate = new Date(Number(revealEnd) * 1000);
              
              await connection.execute(
                `UPDATE auctions SET 
                    chain_auction_id = ?, 
                    contract_address = ?,
                    status = 'bidding',
                    bid_period_end = ?,
                    reveal_period_end = ?
                 WHERE id = ?`,
                [auctionId.toString(), contractAddress, bidEndDate, revealEndDate, targetDbId]
              );
              
              console.log(`Updated Auction DB ID ${targetDbId} with chain_auction_id ${auctionId}`);
              await connection.end();
        } else {
            console.log("Auction created but event not found in logs.");
        }
        
    } catch (err) {
        console.error("Error creating auction:", err);
    }
}

main();
