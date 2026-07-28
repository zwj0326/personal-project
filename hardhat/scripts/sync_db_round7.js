const hre = require("hardhat");
const mysql = require('mysql2/promise');
require('dotenv').config({ path: '.env.local' });

async function main() {
  const deployment = require("../../lib/contract-deployment.localhost.json");
  const contractAddress = deployment.auctionHouse;
  
  // Connect to DB
  const connection = await mysql.createConnection({
    host: process.env.MYSQL_HOST || 'localhost',
    user: process.env.MYSQL_USER || 'root',
    password: process.env.MYSQL_PASSWORD || '123456',
    database: process.env.MYSQL_DATABASE || 'blind_auction',
  });
  console.log("Connected to DB");

  // Get Chain Data
  const AuctionHouse = await hre.ethers.getContractFactory("AuctionHouse");
  const auctionHouse = AuctionHouse.attach(contractAddress);
  
  const auctionId = 6;
  const auction = await auctionHouse.getAuction(auctionId);
  
  // Index 6 is Bidding End Time (based on previous analysis)
  // Index 7 is Reveal End Time
  // The struct in getAuction returns:
  // [auctioneer, name, description, startPrice, highestBid, highestBidder, endTime, revealEndTime, finalized]
  
  // Note: Ethers v6 returns a Result object which can be accessed by index
  // But let's print it to be safe (already did in check_contract_auctions.js)
  // It showed: [ ..., 1772455256n, 1772458856n, false ]
  
  const bidEndUnix = Number(auction[6]);
  const revealEndUnix = Number(auction[7]);
  
  const bidEndDate = new Date(bidEndUnix * 1000);
  const revealEndDate = new Date(revealEndUnix * 1000);
  
  console.log(`Chain Auction ${auctionId} Timestamps:`);
  console.log(`Bid End: ${bidEndDate.toISOString()}`);
  console.log(`Reveal End: ${revealEndDate.toISOString()}`);
  
  // Update DB
  console.log("Updating DB...");
  await connection.execute(
    `UPDATE auctions 
     SET bid_period_end = ?, reveal_period_end = ?
     WHERE chain_auction_id = ?`,
    [bidEndDate, revealEndDate, auctionId]
  );
  
  console.log("DB Updated.");
  await connection.end();
}

main()
  .then(() => process.exit(0))
  .catch((error) => {
    console.error(error);
    process.exit(1);
  });
