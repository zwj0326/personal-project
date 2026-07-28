
const { ethers } = require("ethers");
const mysql = require('mysql2/promise');
require('dotenv').config({ path: '.env.local' });

async function main() {
    const provider = new ethers.JsonRpcProvider("http://127.0.0.1:8545");
    
    console.log("Current block time:", (await provider.getBlock("latest")).timestamp);
    
    console.log("Fast forwarding 1 hour (3600 seconds)...");
    
    // Increase time by 1 hour + 60 seconds buffer
    await provider.send("evm_increaseTime", [3660]);
    await provider.send("evm_mine", []);
    
    console.log("New block time:", (await provider.getBlock("latest")).timestamp);
    console.log("Time advanced! You should now be in the Reveal phase.");
    
    // Update DB status to 'revealing' for active auctions
    const connection = await mysql.createConnection({
        host: process.env.MYSQL_HOST || 'localhost',
        user: process.env.MYSQL_USER || 'root',
        password: process.env.MYSQL_PASSWORD || '123456',
        database: process.env.MYSQL_DATABASE || 'blind_auction'
    });
    
    console.log('Connected to database to sync time...');
    
    // Force update status to 'revealing' for auctions that were 'bidding'
    // Also update bid_period_end to be in the past so the app logic works
    // We set bid_period_end to NOW() - 1 minute
    const now = new Date();
    const pastTime = new Date(now.getTime() - 60000); // 1 minute ago
    
    await connection.execute(
        `UPDATE auctions 
         SET status = 'revealing',
             bid_period_end = ?
         WHERE status = 'bidding'`,
        [pastTime]
    );
    
    console.log("Updated DB status to 'revealing' and bid_period_end to past.");
    await connection.end();
}

main().catch(console.error);
