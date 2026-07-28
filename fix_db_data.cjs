
const mysql = require('mysql2/promise');
require('dotenv').config();

async function main() {
    const connection = await mysql.createConnection({
        host: process.env.DB_HOST || 'localhost',
        user: process.env.DB_USER || 'root',
        password: process.env.DB_PASSWORD || '123456',
        database: process.env.DB_NAME || 'blind_auction'
    });

    try {
        console.log("Updating chain_auction_id for existing records...");
        // Based on our analysis: DB ID 2 matches Chain ID 3.
        // We will set chain_auction_id = 3 for id = 2.
        await connection.query('UPDATE auctions SET chain_auction_id = 3 WHERE id = 2');
        console.log("Updated id=2 to chain_auction_id=3");
        
        // For others, we might leave them null.
    } catch (error) {
        console.error("Error:", error);
    } finally {
        await connection.end();
    }
}

main();
