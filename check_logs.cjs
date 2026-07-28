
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

  try {
      const [columns] = await connection.execute(`DESCRIBE config_logs`);
      console.log(`\nTable: config_logs`);
      columns.forEach(col => {
          console.log(`  ${col.Field} (${col.Type})`);
      });
  } catch (e) {
      console.log(`\nTable config_logs does not exist or error:`, e.message);
  }

  await connection.end();
}

main();
