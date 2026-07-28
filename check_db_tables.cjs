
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

  const [tables] = await connection.execute('SHOW TABLES');
  console.log('Tables:', tables.map(t => Object.values(t)[0]));

  const tablesToCheck = ['bid_commitments', 'bid_reveals'];
  for (const table of tablesToCheck) {
    try {
        const [columns] = await connection.execute(`DESCRIBE ${table}`);
        console.log(`\nTable: ${table}`);
        columns.forEach(col => {
            console.log(`  ${col.Field} (${col.Type})`);
        });
    } catch (e) {
        console.log(`\nTable ${table} does not exist or error:`, e.message);
    }
  }

  await connection.end();
}

main().catch(console.error);
