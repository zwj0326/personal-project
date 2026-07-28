
const hre = require("hardhat");
const { ethers } = hre;

async function main() {
  const [admin, bidder] = await ethers.getSigners();
  console.log("Verifying Blind Auction Flow...");
  console.log("Network:", hre.network.name);

  let auctionHouse, token, auctionAddress, tokenAddress;
  let auctionId = 0;

  if (hre.network.name === "hardhat") {
      console.log("Deploying fresh contracts for testing...");
      
      // Deploy Token
      const Token = await ethers.getContractFactory("RMBToken");
      token = await Token.deploy();
      await token.waitForDeployment();
      tokenAddress = token.target;
      console.log("Token deployed to:", tokenAddress);

      // Deploy AuctionHouse
      const AuctionHouse = await ethers.getContractFactory("AuctionHouse");
      auctionHouse = await AuctionHouse.deploy(tokenAddress);
      await auctionHouse.waitForDeployment();
      auctionAddress = auctionHouse.target;
      console.log("AuctionHouse deployed to:", auctionAddress);

      // createAuction 时长参数为「秒」：3600 = 1 小时
      const ruleDigest = ethers.solidityPackedKeccak256(
        ["uint256", "uint256", "uint256", "uint256", "string"],
        [ethers.parseUnits("1", 18), 3600n, 3600n, 0n, ""]
      );
      const tx = await auctionHouse.createAuction(
          "Test Auction", 
          "Description", 
          ethers.parseUnits("1", 18), 
          3600,
          3600,
          ruleDigest
      );
      await tx.wait();
      console.log("Auction 0 created.");

  } else {
      // Localhost: Attach to existing
      const deployment = require("../../lib/contract-deployment.localhost.json");
      auctionAddress = deployment.auctionHouse;
      tokenAddress = deployment.rmbToken;
      
      const AuctionHouse = await ethers.getContractFactory("AuctionHouse");
      auctionHouse = AuctionHouse.attach(auctionAddress);
      const Token = await ethers.getContractFactory("RMBToken");
      token = Token.attach(tokenAddress);
      console.log("Attached to existing contracts.");
  }

  // Mint tokens to bidder
  console.log("Minting tokens to bidder:", bidder.address);
  await (await token.connect(admin).mint(bidder.address, ethers.parseUnits("1000", 18))).wait();
  
  // 2. Commit Bid
  const bidAmount = ethers.parseUnits("10", 18); // 10 RMB
  const depositAmount = ethers.parseUnits("20", 18); // 20 RMB deposit
  const salt = ethers.hexlify(ethers.randomBytes(32));
  
  console.log("Committing Bid...");
  
  const commitment = ethers.solidityPackedKeccak256(["uint256", "bytes32"], [bidAmount, salt]);
  
  // Approve
  const tokenUser = token.connect(bidder);
  await (await tokenUser.approve(auctionAddress, depositAmount)).wait();
  
  // Commit
  const auctionUser = auctionHouse.connect(bidder);
  await (await auctionUser.commitBid(auctionId, commitment, depositAmount)).wait();
  console.log("Bid Committed!");

  // 3. Fast Forward to Reveal Phase
  const auction = await auctionHouse.getAuction(auctionId);
  const biddingEnd = Number(auction.biddingEnd);
  
  // Get latest block timestamp
  const block = await ethers.provider.getBlock("latest");
  const currentBlockTime = block.timestamp;
  
  const timeToJump = biddingEnd - currentBlockTime + 10; // Jump 10s past bidding end
  
  console.log(`Current Time: ${currentBlockTime}, Bidding End: ${biddingEnd}`);
  
  if (timeToJump > 0) {
      console.log(`Jumping ${timeToJump} seconds to Reveal Phase...`);
      await hre.network.provider.send("evm_increaseTime", [timeToJump]);
      await hre.network.provider.send("evm_mine");
  } else {
      console.log("Already in Reveal Phase (or past).");
  }

  // 4. Reveal Bid
  console.log("Revealing Bid...");
  try {
       await (await auctionUser.revealBid(auctionId, bidAmount, salt)).wait();
       console.log("Bid Revealed Successfully!");
  } catch (e) {
      console.error("Reveal failed:", e);
      process.exit(1);
  }

  // 5. Check Highest Bid
  const updatedAuction = await auctionHouse.getAuction(auctionId);
  console.log("Highest Bidder:", updatedAuction.highestBidder);
  console.log("Highest Bid:", ethers.formatUnits(updatedAuction.highestBid, 18));
  
  if (updatedAuction.highestBidder === bidder.address) {
      console.log("SUCCESS: Bidder is now the highest bidder!");
  } else {
      console.log("Bidder is NOT highest bidder. (Maybe logic error)");
      process.exit(1);
  }
}

main()
  .then(() => process.exit(0))
  .catch((error) => {
    console.error(error);
    process.exit(1);
  });
