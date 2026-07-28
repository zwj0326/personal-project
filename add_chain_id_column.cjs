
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
        console.log("Checking for chain_auction_id column...");
        const [columns] = await connection.query(`
            SELECT COLUMN_NAME 
            FROM INFORMATION_SCHEMA.COLUMNS 
            WHERE TABLE_SCHEMA = '${process.env.DB_NAME || 'blind_auction'}' 
            AND TABLE_NAME = 'auctions' 
            AND COLUMN_NAME = 'chain_auction_id'
        `);

        if (columns.length === 0) {
            console.log("Adding chain_auction_id column...");
            await connection.query(`
                ALTER TABLE auctions 
                ADD COLUMN chain_auction_id INT DEFAULT NULL AFTER id
            `);
            console.log("Column added successfully.");
        } else {
            console.log("Column already exists.");
        }
        
        // Update existing records to match id if chain_auction_id is null (temporary fix for existing data, though they might be wrong)
        // Actually, for now, let's just leave them null or set to id-1 if we suspect an offset.
        // But better not to guess.
        
    } catch (error) {
        console.error("Error:", error);
    } finally {
        await connection.end();
    }
}

main();
