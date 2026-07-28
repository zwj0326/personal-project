import mysql from 'mysql2/promise';
import dotenv from 'dotenv';
import path from 'path';

dotenv.config({ path: path.resolve(process.cwd(), '.env.local') });

async function main() {
  const connection = await mysql.createConnection({
    host: process.env.DB_HOST,
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    database: process.env.DB_NAME
  });

  const [tables] = await connection.query('SHOW TABLES');
  console.log('Tables:', tables.map((t) => Object.values(t)[0]));

  try {
    const [configLogs] = await connection.query('DESCRIBE config_logs');
    console.log('config_logs columns:', configLogs);
  } catch (e) {
    console.log('config_logs table does not exist');
  }

  await connection.end();
}

main();
