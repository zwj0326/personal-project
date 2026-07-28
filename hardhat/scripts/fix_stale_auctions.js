const mysql = require('mysql2/promise');
require('dotenv').config({ path: '.env.local' });

async function main() {
  const connection = await mysql.createConnection({
    host: process.env.MYSQL_HOST || 'localhost',
    user: process.env.MYSQL_USER || 'root',
    password: process.env.MYSQL_PASSWORD || '123456',
    database: process.env.MYSQL_DATABASE || 'blind_auction',
  });

  console.log('Connected to database.');

  // Mark Auction 2 as ended
  console.log('Marking Auction 2 as ended...');
  await connection.execute('UPDATE auctions SET status = ? WHERE id = ?', ['ended', 2]);
  console.log('Auction 2 marked as ended.');

  // Mark Auction 1 as ended (just in case)
  await connection.execute('UPDATE auctions SET status = ? WHERE id = ?', ['ended', 1]);
  console.log('Auction 1 marked as ended.');

  // Check Auction 5 (Chain 5)
  // It is in revealing phase on chain. DB says 'revealing'. Correct.
  
  await connection.end();
}

main().catch(console.error);
