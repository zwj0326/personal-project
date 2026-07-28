
const hre = require("hardhat");
const { ethers } = hre;

async function main() {
  const userAddress = "0x38213ea70d62ccd80b1300af58a9f23b47cc5dbb"; // The user's address
  
  console.log("Fixing balance for user:", userAddress);
  
  const [admin] = await ethers.getSigners();
  
  // 1. Get contracts
  const deployment = require("../../lib/contract-deployment.localhost.json");
  const tokenAddress = deployment.rmbToken;
  
  const Token = await ethers.getContractFactory("RMBToken");
  const token = Token.attach(tokenAddress);
  
  // 2. Check User Balance
  let balance = await token.balanceOf(userAddress);
  console.log("User Token Balance:", ethers.formatUnits(balance, 18));
  
  // Mint tokens regardless of balance to be sure
  console.log("Minting 1000 tokens to user via Admin...");
  const tokenAdmin = token.connect(admin);
  const tx = await tokenAdmin.mint(userAddress, ethers.parseUnits("1000", 18));
  await tx.wait();
  console.log("Minted 1000 tokens. Tx:", tx.hash);
  
  balance = await token.balanceOf(userAddress);
  console.log("New User Token Balance:", ethers.formatUnits(balance, 18));
}

main()
  .then(() => process.exit(0))
  .catch((error) => {
    console.error(error);
    process.exit(1);
  });
