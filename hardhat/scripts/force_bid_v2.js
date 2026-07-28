const hre = require("hardhat");
const { ethers } = hre;

async function main() {
    const userAddress = "0x64c95b6d9e6fce8daff30df6a429ac06c1c8e905";
    const auctionId = 2; // Chain ID for "第3轮"
    const bidAmount = ethers.parseUnits("1.5", 18); // 1.5 RMB
    const depositAmount = ethers.parseUnits("1.5", 18); // 1.5 RMB
    
    console.log("Connecting...");
    
    // 1. Impersonate
    try {
        await hre.network.provider.request({
            method: "hardhat_impersonateAccount",
            params: [userAddress],
        });
    } catch (e) {
        console.log("Impersonation check skipped...");
    }

    const signer = await ethers.getSigner(userAddress);
    
    // 2. Contract
    const deployment = require("../../lib/contract-deployment.localhost.json");
    const auctionHouse = await ethers.getContractAt("AuctionHouse", deployment.auctionHouse, signer);

    // 3. Commit Bid
    console.log(`Committing Bid to Auction ${auctionId}...`);
    const salt = ethers.hexlify(ethers.randomBytes(32));
    const commitment = ethers.solidityPackedKeccak256(["uint256", "bytes32"], [bidAmount, salt]);
    
    // Use high gas limit to ensure it passes
    const tx = await auctionHouse.commitBid(auctionId, commitment, depositAmount, { gasLimit: 500000 });
    console.log("Tx Sent:", tx.hash);
    const receipt = await tx.wait();
    
    console.log("\n!!! SAVE THESE DETAILS !!!");
    console.log("---------------------------------------------------");
    console.log(`SALT: "${salt}"`);
    console.log(`AUCTION_CHAIN_ID: "${auctionId}"`);
    console.log(`BID_AMOUNT: "${ethers.formatUnits(bidAmount, 18)}"`);
    console.log(`TX_HASH: "${tx.hash}"`);
    console.log("---------------------------------------------------");
}

main()
  .then(() => process.exit(0))
  .catch((error) => {
    console.error(error);
    process.exit(1);
  });
