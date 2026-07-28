const mysql = require('mysql2/promise');

async function main() {
  const connection = await mysql.createConnection({
    host: 'localhost',
    user: 'root',
    password: process.env.MYSQL_PASSWORD || '123456',
    database: 'blind_auction'
  });

  console.log("--- USERS ---");
  const [users] = await connection.execute('SELECT * FROM users');
  console.log(users);

  console.log("\n--- AUCTIONS ---");
  const [auctions] = await connection.execute('SELECT * FROM auctions');
  console.log(auctions);

  console.log("\n--- BID COMMITMENTS ---");
  const [bids] = await connection.execute('SELECT * FROM bid_commitments');
  console.log(bids);

  await connection.end();
}

main().catch(console.error);
