const hre = require("hardhat");
const { ethers } = hre;

async function main() {
    const userAddress = "0x64c95b6d9e6fce8daff30df6a429ac06c1c8e905";
    const auctionId = 1; // Chain ID for "第2轮盲拍测试"
    const bidAmount = ethers.parseUnits("1.5", 18);
    const depositAmount = ethers.parseUnits("1.5", 18);
    
    console.log("Connecting to localhost...");
    console.log("User:", userAddress);

    // 1. Impersonate
    try {
        await hre.network.provider.request({
            method: "hardhat_impersonateAccount",
            params: [userAddress],
        });
    } catch (e) {
        console.log("Impersonation failed (maybe not supported on this node), trying to use existing signer if unlocked...");
        // If failed, maybe the account is already unlocked or we can't impersonate.
        // We will try to proceed with getSigner.
    }

    const signer = await ethers.getSigner(userAddress);
    console.log("Signer obtained.");

    // 2. Contracts
    const deployment = require("../../lib/contract-deployment.localhost.json");
    const token = await ethers.getContractAt("RMBToken", deployment.rmbToken, signer);
    const auctionHouse = await ethers.getContractAt("AuctionHouse", deployment.auctionHouse, signer);

    // 3. Approve
    console.log("Approving...");
    try {
        const txApprove = await token.approve(deployment.auctionHouse, depositAmount);
        await txApprove.wait();
        console.log("Approved.");
    } catch (e) {
        console.error("Approve failed:", e);
        return;
    }

    // 4. Commit Bid
    console.log("Committing Bid...");
    const salt = ethers.hexlify(ethers.randomBytes(32));
    const commitment = ethers.solidityPackedKeccak256(["uint256", "bytes32"], [bidAmount, salt]);
    
    try {
        // We use the same gas limit as frontend to test
        const txBid = await auctionHouse.commitBid(auctionId, commitment, depositAmount, { gasLimit: 500000 });
        console.log("Bid Transaction Hash:", txBid.hash);
        await txBid.wait();
        console.log("Bid Confirmed!");
    } catch (error) {
        console.error("Bid Failed:", error);
    }
}

main()
  .then(() => process.exit(0))
  .catch((error) => {
    console.error(error);
    process.exit(1);
  });
