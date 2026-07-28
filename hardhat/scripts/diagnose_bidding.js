const { ethers } = require("hardhat");
const fs = require("fs");
const path = require("path");

async function main() {
  // const accounts = await ethers.provider.listAccounts();
  // console.log("Available Accounts from Provider:", accounts.map(a => a.address));

  // Load deployment info
  const deploymentPath = path.join(__dirname, "../../lib/contract-deployment.localhost.json");
  if (!fs.existsSync(deploymentPath)) {
    console.error("Deployment file not found!");
    return;
  }
  const deployment = JSON.parse(fs.readFileSync(deploymentPath, "utf8"));
  const auctionHouseAddress = deployment.auctionHouse;
  const tokenAddress = deployment.rmbToken;

  console.log("AuctionHouse:", auctionHouseAddress);
  console.log("Token:", tokenAddress);

  // Define target accounts to check (Standard Hardhat Accounts)
  const targetAccounts = [
    "0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266", // Account 0
    "0x70997970C51812dc3A010C7d01b50e0d17dc79C8"  // Account 1
  ];

  // Also include the first account from provider if not in list
  // if (accounts.length > 0 && !targetAccounts.includes(accounts[0].address)) {
  //   targetAccounts.push(accounts[0].address);
  // }

  // Get Contracts
  // We need a signer to connect contracts, but we can switch signers later or use staticCall with 'from'
  // Actually, easiest is to impersonate or getSigner if available.
  
  for (const accAddress of targetAccounts) {
    console.log(`\n--- Diagnosing User: ${accAddress} ---`);
    let signer;
    try {
      signer = await ethers.getSigner(accAddress);
    } catch (e) {
      console.log("  Cannot get signer, trying impersonation...");
      await hre.network.provider.request({
        method: "hardhat_impersonateAccount",
        params: [accAddress],
      });
      signer = await ethers.getSigner(accAddress);
    }

    const auctionHouse = await ethers.getContractAt("AuctionHouse", auctionHouseAddress, signer);
    const token = await ethers.getContractAt("IERC20", tokenAddress, signer);

    // Check ETH Balance
    const ethBalance = await ethers.provider.getBalance(accAddress);
    console.log("  ETH Balance:", ethers.formatEther(ethBalance));

    // Check Token Balance
    const tokenBalance = await token.balanceOf(accAddress);
    console.log("  Token Balance:", ethers.formatUnits(tokenBalance, 18));

    // Check Allowance
    const allowance = await token.allowance(accAddress, auctionHouseAddress);
    console.log("  Allowance:", ethers.formatUnits(allowance, 18));

    // Check Latest Auction
    const nextId = await auctionHouse.nextAuctionId();
    if (nextId == 0n) {
      console.log("  No auctions created.");
      continue;
    }

    const latestAuctionId = nextId - 1n;
    const auction = await auctionHouse.auctions(latestAuctionId);
    console.log(`  Auction [${latestAuctionId}] Active:`, (Math.floor(Date.now()/1000) < Number(auction.biddingEnd)));

    // Simulate Bid
    const bidAmount = ethers.parseUnits("0.1", 18);
    const depositAmount = ethers.parseUnits("0.1", 18); // Assume 1:1 deposit
    const salt = ethers.hexlify(ethers.randomBytes(32));
    const commitment = ethers.solidityPackedKeccak256(["uint256", "bytes32"], [bidAmount, salt]);

    if (tokenBalance < depositAmount) {
      console.error("  ERROR: Insufficient Token Balance!");
    } else if (allowance < depositAmount) {
      console.log("  WARN: Insufficient Allowance. (Would revert 'ERC20: insufficient allowance')");
    } else {
      try {
        await auctionHouse.commitBid.staticCall(latestAuctionId, commitment, depositAmount);
        console.log("  SUCCESS: Bid simulation passed.");
      } catch (e) {
        console.error("  FAILURE: Bid simulation failed:", e.message);
        if (e.data) console.error("  Revert Data:", e.data);
      }
    }
  }
}

main()
  .then(() => process.exit(0))
  .catch((error) => {
    console.error(error);
    process.exit(1);
  });
