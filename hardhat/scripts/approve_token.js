const hre = require("hardhat");
const { ethers } = hre;

async function main() {
    const userAddress = "0x64c95b6d9e6fce8daff30df6a429ac06c1c8e905";
    const amount = ethers.parseUnits("10000", 18); // Large approval
    
    console.log("Connecting to localhost...");
    
    // 1. Get deployment
    const deployment = require("../../lib/contract-deployment.localhost.json");
    
    // 2. Impersonate
    try {
        await hre.network.provider.request({
            method: "hardhat_impersonateAccount",
            params: [userAddress],
        });
    } catch (e) {
        console.log("Impersonation failed, trying to proceed...");
    }

    const signer = await ethers.getSigner(userAddress);
    
    // 3. Approve
    const token = await ethers.getContractAt("RMBToken", deployment.rmbToken, signer);
    console.log("Approving AuctionHouse to spend tokens...");
    
    const tx = await token.approve(deployment.auctionHouse, amount);
    console.log("Tx Hash:", tx.hash);
    await tx.wait();
    console.log("Successfully Approved!");
}

main()
  .then(() => process.exit(0))
  .catch((error) => {
    console.error(error);
    process.exit(1);
  });
