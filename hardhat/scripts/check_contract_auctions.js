const hre = require("hardhat");

async function main() {
  const deployment = require("../../lib/contract-deployment.localhost.json");
  const contractAddress = deployment.auctionHouse;
  console.log("Checking contract at:", contractAddress);

  const AuctionHouse = await hre.ethers.getContractFactory("AuctionHouse");
  const auctionHouse = AuctionHouse.attach(contractAddress);

  console.log("Fetching auctions...");
  
  for (let i = 0; i < 10; i++) {
    try {
      const auction = await auctionHouse.getAuction(i);
      console.log(`Auction ${i} Raw:`, auction);
      /*
      console.log(`Auction ${i}:`, {
        description: auction.description,
        endTime: auction.endTime.toString(),
        revealEndTime: auction.revealEndTime.toString(),
        active: auction.active,
        finalized: auction.finalized
      });
      */
    } catch (e) {
      console.log(`Auction ${i} error:`, e.message);
      // break;
    }
  }
}

main()
  .then(() => process.exit(0))
  .catch((error) => {
    console.error(error);
    process.exit(1);
  });
