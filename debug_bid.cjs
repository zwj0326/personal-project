
const { ethers } = require("ethers");

async function main() {
    const provider = new ethers.JsonRpcProvider("http://127.0.0.1:8545");
    const userAddress = "0x38213ea70d62ccd80b1300af58a9f23b47cc5dbb";
    const auctionAddress = "0x6FfEaEe5A0A61507CefF585D3F5457De501f0d0e";
    const tokenAddress = "0x5E26cCaFD651Bb53d710190db99904CFD418A378";

    console.log(`User: ${userAddress}`);
    console.log(`Auction: ${auctionAddress}`);
    console.log(`Token: ${tokenAddress}`);

    // Use Account #0 instead of impersonation
    const signer = await provider.getSigner(0);
    const signerAddress = await signer.getAddress();
    console.log(`Using Signer: ${signerAddress}`);

    // ABIs
    const auctionAbi = [
        "function placeBid(uint256 auctionId, uint256 amount) external",
        "function auctions(uint256) view returns (address seller, string name, string description, uint256 startPrice, uint256 highestBid, address highestBidder, uint64 endTime, bool ended)"
    ];
    const tokenAbi = [
        "function approve(address spender, uint256 amount) external returns (bool)",
        "function allowance(address owner, address spender) view returns (uint256)",
        "function balanceOf(address account) view returns (uint256)",
        "function mint(address to, uint256 amount) external"
    ];

    const auctionContract = new ethers.Contract(auctionAddress, auctionAbi, signer);
    const tokenContract = new ethers.Contract(tokenAddress, tokenAbi, signer);

    const auctionId = 3; // From our investigation
    const bidAmount = ethers.parseUnits("1.2", 18);

    // Check Token State for Signer
    try {
        let balance = await tokenContract.balanceOf(signerAddress);
        console.log(`Signer Token Balance: ${ethers.formatEther(balance)}`);
        
        if (balance < bidAmount) {
            console.log("Minting tokens to signer...");
            try {
                const tx = await tokenContract.mint(signerAddress, ethers.parseUnits("100", 18));
                await tx.wait();
                console.log("Minted 100 tokens.");
                balance = await tokenContract.balanceOf(signerAddress);
            } catch (e) {
                console.error("Mint failed (maybe not owner?):", e.message);
            }
        }

        const allowance = await tokenContract.allowance(signerAddress, auctionAddress);
        console.log(`Signer Allowance: ${ethers.formatEther(allowance)}`);

        if (allowance < bidAmount) {
            console.log("Approving tokens...");
            const tx = await tokenContract.approve(auctionAddress, ethers.parseUnits("1000", 18));
            await tx.wait();
            console.log("Approved.");
        }
    } catch (e) {
        console.error("Error checking token state:", e);
    }

    // Check Auction State
    try {
        const auction = await auctionContract.auctions(auctionId);
        console.log(`Auction[${auctionId}]:`);
        console.log(`  Seller: ${auction.seller}`);
        console.log(`  Start Price: ${ethers.formatEther(auction.startPrice)}`);
        console.log(`  Highest Bid: ${ethers.formatEther(auction.highestBid)}`);
        console.log(`  End Time: ${auction.endTime}`);
        console.log(`  Current Time: ${Math.floor(Date.now()/1000)}`);
        
        if (auction.seller === "0x0000000000000000000000000000000000000000") {
            console.error("Auction does not exist!");
            return;
        }
    } catch (e) {
        console.error("Error reading auction:", e);
    }


    // Attempt static call
    console.log("Attempting static call for placeBid...");
    try {
        await auctionContract.placeBid.staticCall(auctionId, bidAmount);
        console.log("Static call SUCCESS! No revert expected.");
    } catch (e) {
        console.error("Static call FAILED (Revert):");
        if (e.revert && e.revert.args) {
             console.error("Revert args:", e.revert.args);
        } else {
             console.error(e.message);
             // Try to find reason string
             const reason = e.reason || (e.info && e.info.error && e.info.error.message);
             if (reason) console.error("Reason:", reason);
        }
        return;
    }

    // Attempt actual transaction
    console.log("Sending transaction...");
    try {
        const tx = await auctionContract.placeBid(auctionId, bidAmount);
        console.log("Transaction Hash:", tx.hash);
        const receipt = await tx.wait();
        console.log("Transaction mined in block:", receipt.blockNumber);
    } catch (e) {
        console.error("Transaction failed:", e.message);
    }
}

main();
