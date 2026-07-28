const { ethers } = require("hardhat")
const fs = require("fs")
const path = require("path")

async function main() {
  const [deployer] = await ethers.getSigners()
  console.log("Deploying contracts with:", deployer.address)

  const RMBToken = await ethers.getContractFactory("RMBToken")
  const rmbToken = await RMBToken.deploy()
  await rmbToken.waitForDeployment()
  const rmbAddress = await rmbToken.getAddress()
  console.log("RMBToken deployed to:", rmbAddress)

  const AuctionHouse = await ethers.getContractFactory("AuctionHouse")
  const auctionHouse = await AuctionHouse.deploy(rmbAddress)
  await auctionHouse.waitForDeployment()
  const auctionAddress = await auctionHouse.getAddress()
  console.log("AuctionHouse deployed to:", auctionAddress)

  const deployment = {
    network: "localhost",
    rmbToken: rmbAddress,
    auctionHouse: auctionAddress,
  }

  const outputPath = path.join(__dirname, "..", "..", "lib", "contract-deployment.localhost.json")
  fs.writeFileSync(outputPath, JSON.stringify(deployment, null, 2), "utf-8")
  console.log("Deployment info written to:", outputPath)
}

main().catch((error) => {
  console.error(error)
  process.exitCode = 1
})

