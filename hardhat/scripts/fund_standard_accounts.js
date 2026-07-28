const { ethers } = require("hardhat");
const fs = require("fs");
const path = require("path");

async function main() {
  const signers = await ethers.getSigners();
  const richSigner = signers[0]; // For ETH
  const tokenSource = signers[1]; // For Tokens (0x64... has 84 tokens)
  
  console.log("Funding ETH from:", richSigner.address);
  console.log("Funding Tokens from:", tokenSource.address);

  // Load deployment info for Token address
  const deploymentPath = path.join(__dirname, "../../lib/contract-deployment.localhost.json");
  if (!fs.existsSync(deploymentPath)) {
    console.error("Deployment file not found!");
    return;
  }
  const deployment = JSON.parse(fs.readFileSync(deploymentPath, "utf8"));
  const tokenAddress = deployment.rmbToken;
  const token = await ethers.getContractAt("IERC20", tokenAddress, richSigner);

  const targetAccounts = [
    "0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266", // Standard Account 0
    "0x70997970C51812dc3A010C7d01b50e0d17dc79C8"  // Standard Account 1
  ];

  const ethAmount = ethers.parseEther("10.0");
  const tokenAmount = ethers.parseUnits("1000.0", 18);

  for (const target of targetAccounts) {
    console.log(`\nProcessing Target: ${target}`);
    
    // 1. Send ETH
    const currentEth = await ethers.provider.getBalance(target);
    console.log(`  Current ETH: ${ethers.formatEther(currentEth)}`);
    
    if (currentEth < ethers.parseEther("1.0")) {
      console.log(`  Sending 10 ETH...`);
      const tx = await richSigner.sendTransaction({
        to: target,
        value: ethAmount
      });
      await tx.wait();
      console.log(`  ETH Sent. New Balance: ${ethers.formatEther(await ethers.provider.getBalance(target))}`);
    } else {
      console.log("  ETH Balance sufficient.");
    }

    // 2. Send Tokens
    const currentTokens = await token.balanceOf(target);
    const sourceBalance = await token.balanceOf(tokenSource.address);
    console.log(`  Current Tokens: ${ethers.formatUnits(currentTokens, 18)}`);
    console.log(`  Source Balance: ${ethers.formatUnits(sourceBalance, 18)}`);
    
    const sendAmount = ethers.parseUnits("10.0", 18);
    
    if (currentTokens < sendAmount) {
      if (sourceBalance > sendAmount) {
        console.log(`  Sending 10 Tokens...`);
        const tx = await token.connect(tokenSource).transfer(target, sendAmount);
        await tx.wait();
        console.log(`  Tokens Sent. New Balance: ${ethers.formatUnits(await token.balanceOf(target), 18)}`);
      } else {
        console.log("  WARN: Source account has insufficient tokens!");
        // If really desperate, we can try to mint? Or impersonate someone else?
        // But 0x64... should have 84.
      }
    } else {
      console.log("  Token Balance sufficient.");
    }
  }

  console.log("\nFunding Complete!");
}

main()
  .then(() => process.exit(0))
  .catch((error) => {
    console.error(error);
    process.exit(1);
  });
