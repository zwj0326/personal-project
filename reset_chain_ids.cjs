
const mysql = require('mysql2/promise');
require('dotenv').config({ path: '.env.local' });

async function main() {
  const connection = await mysql.createConnection({
    host: process.env.MYSQL_HOST || 'localhost',
    user: process.env.MYSQL_USER || 'root',
    password: process.env.MYSQL_PASSWORD || '123456',
    database: process.env.MYSQL_DATABASE || 'blind_auction'
  });

  console.log('Connected to database.');

  // Reset chain_auction_id for all auctions
  // Also maybe update status to 'ended' or 'settled' to avoid confusion?
  // Let's just reset chain_auction_id to NULL so they don't map to new contract IDs.
  await connection.execute('UPDATE auctions SET chain_auction_id = NULL');
  console.log('Reset chain_auction_id to NULL for all auctions.');

  await connection.end();
}

main().catch(console.error);
