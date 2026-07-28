const hre = require("hardhat");
const { ethers } = hre;

async function main() {
    console.log("Connecting to localhost...");
    const deployment = require("../../lib/contract-deployment.localhost.json");
    
    // Connect to existing AuctionHouse
    const auctionHouse = await ethers.getContractAt("AuctionHouse", deployment.auctionHouse);
    console.log("AuctionHouse attached at:", await auctionHouse.getAddress());

    // Create Auction
    // Params: name, description, startPrice, biddingTime, revealTime
    console.log("Creating new auction...");
    
    // 1 hour bidding, 1 hour reveal
    const ruleDigest = ethers.solidityPackedKeccak256(
        ["uint256", "uint256", "uint256", "uint256", "string"],
        [ethers.parseUnits("1", 18), 3600n, 3600n, 0n, ""]
    );
    const tx = await auctionHouse.createAuction(
        "第3轮盲拍测试", 
        "由于上一轮时间已过，请在此轮出价。", 
        ethers.parseUnits("1", 18), 
        3600, // 1 hour bidding
        3600,  // 1 hour reveal
        ruleDigest
    );
    
    console.log("Transaction sent:", tx.hash);
    await tx.wait();
    console.log("New Auction Created Successfully!");
}

main()
  .then(() => process.exit(0))
  .catch((error) => {
    console.error(error);
    process.exit(1);
  });
