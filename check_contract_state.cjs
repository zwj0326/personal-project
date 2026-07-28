const { ethers } = require("ethers");
const fs = require("fs");
require("dotenv").config({ path: ".env.local" });

async function main() {
    const deployment = require("./lib/contract-deployment.localhost.json");
    const CONTRACT_ADDRESS = deployment.auctionHouse;
    const TOKEN_ADDRESS = deployment.rmbToken;
    const RPC_URL = process.env.NEXT_PUBLIC_RPC_URL || "http://127.0.0.1:8545";

    console.log(`Connecting to ${RPC_URL}`);
    const provider = new ethers.JsonRpcProvider(RPC_URL);

    // Get AuctionHouse details
    const ABI = [
        "function getAuction(uint256) view returns (address seller, string name, string description, uint256 startPrice, uint256 highestBid, address highestBidder, uint64 biddingEnd, uint64 revealEnd, bool ended)",
        "function nextAuctionId() view returns (uint256)",
        "function auctions(uint256) view returns (address seller, string name, string description, uint256 startPrice, uint256 highestBid, address highestBidder, uint64 biddingEnd, uint64 revealEnd, bool ended)",
        "function token() view returns (address)",
        // Bids mapping: mapping(uint256 => mapping(address => Bid[])) public bids;
        // Getter returns struct components for index
        "function bids(uint256, address, uint256) view returns (bytes32 blindedBid, uint256 deposit)"
    ];

    const contract = new ethers.Contract(CONTRACT_ADDRESS, ABI, provider);
    
    // Check token address in AuctionHouse
    try {
        const tokenAddressInContract = await contract.token();
        console.log(`Token Address in AuctionHouse: ${tokenAddressInContract}`);
        console.log(`Expected Token Address:      ${TOKEN_ADDRESS}`);
        if (tokenAddressInContract.toLowerCase() !== TOKEN_ADDRESS.toLowerCase()) {
            console.error("MISMATCH: AuctionHouse is using a different token contract!");
        } else {
            console.log("MATCH: AuctionHouse is using the correct token contract.");
        }
    } catch (e) {
        console.error("Failed to get token address from AuctionHouse:", e.message);
    }

    const nextId = await contract.nextAuctionId();
    console.log(`Next Auction ID: ${nextId}`);

    for (let i = 0; i < nextId; i++) {
        try {
            const auction = await contract.auctions(i);
            const now = Math.floor(Date.now() / 1000);
            console.log(`Auction[${i}]:`);
            console.log(`  Seller: ${auction.seller}`);
            console.log(`  Name: ${auction.name}`);
            console.log(`  Start Price: ${auction.startPrice}`);
            console.log(`  Highest Bid: ${auction.highestBid}`);
            console.log(`  Bidding End: ${auction.biddingEnd}`);
            console.log(`  Reveal End: ${auction.revealEnd}`);
            console.log(`  Ended: ${auction.ended}`);
            console.log(`  Current Time: ${now}`);
            console.log(`  Is Bidding Active: ${now < auction.biddingEnd}`);
            console.log(`  Is Reveal Active: ${now >= auction.biddingEnd && now < auction.revealEnd}`);
        } catch (e) {
            console.error(`Error fetching auction ${i}:`, e.message);
        }
    }

    // User Address (from error or default)
    const userAddress = process.argv[2] || "0x64c95b6d9e6fce8daff30df6a429ac06c1c8e905"; 
    console.log(`\nUser Address (checking): ${userAddress}`);
    
    try {
        const balance = await provider.getBalance(userAddress);
        const nonce = await provider.getTransactionCount(userAddress);
        console.log(`Address: ${userAddress}`);
        console.log(`Balance: ${ethers.formatUnits(balance, 18)} ETH`);
        console.log(`Nonce: ${nonce}`);

        // Check token balance and allowance
        const TOKEN_ABI = [
            "function balanceOf(address) view returns (uint256)",
            "function allowance(address, address) view returns (uint256)"
        ];
        const tokenContract = new ethers.Contract(TOKEN_ADDRESS, TOKEN_ABI, provider);
        const tokenBalance = await tokenContract.balanceOf(userAddress);
        const allowance = await tokenContract.allowance(userAddress, CONTRACT_ADDRESS);
        
        console.log(`Token Balance: ${ethers.formatUnits(tokenBalance, 18)} RMB`);
        console.log(`Allowance for AuctionHouse: ${ethers.formatUnits(allowance, 18)} RMB`);

        // Check if user has bids
        console.log(`\nChecking Bids for Auction 0...`);
        let bidIndex = 0;
        while (true) {
            try {
                const bid = await contract.bids(0, userAddress, bidIndex);
                console.log(`  Bid[${bidIndex}]:`);
                console.log(`    Commitment: ${bid.blindedBid}`);
                console.log(`    Deposit: ${ethers.formatUnits(bid.deposit, 18)} RMB`);
                bidIndex++;
            } catch (e) {
                // Assuming revert means end of array
                if (bidIndex === 0) console.log("  No bids found.");
                break;
            }
        }
        
    } catch (e) {
        console.error("Error checking user account:", e.message);
    }
}

main().catch(console.error);
