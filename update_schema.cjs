const mysql = require('mysql2/promise');
require('dotenv').config({ path: '.env.local' });

async function main() {
  const connection = await mysql.createConnection({
    host: process.env.MYSQL_HOST || 'localhost',
    user: process.env.MYSQL_USER || 'root',
    password: process.env.MYSQL_PASSWORD || '123456',
    database: process.env.MYSQL_DATABASE || 'blind_auction'
  });

  try {
    console.log('Checking users table...');
    const [walletColumns] = await connection.execute("SHOW COLUMNS FROM users LIKE 'wallet_address'");
    if (walletColumns.length === 0) {
      console.log('Adding wallet_address column...');
      await connection.execute("ALTER TABLE users ADD COLUMN wallet_address VARCHAR(42) UNIQUE DEFAULT NULL AFTER email");
      console.log('wallet_address column added successfully.');
    } else {
      console.log('wallet_address column already exists.');
    }

    // 强制「一个钱包只能绑定一个账号」：规范化地址、清理重复行、确保唯一索引
    console.log('Ensuring users.wallet_address uniqueness...');
    try {
      const { ethers } = require('ethers');
      const [walletRows] = await connection.execute(
        `SELECT id, wallet_address FROM users WHERE wallet_address IS NOT NULL AND TRIM(wallet_address) <> '' ORDER BY id ASC`,
      );
      const keeperByLower = new Map();
      for (const row of walletRows) {
        let norm;
        try {
          norm = ethers.getAddress(String(row.wallet_address).trim());
        } catch {
          console.log('Clearing invalid wallet_address for user id', row.id);
          await connection.execute('UPDATE users SET wallet_address = NULL WHERE id = ?', [row.id]);
          continue;
        }
        const low = norm.toLowerCase();
        if (keeperByLower.has(low)) {
          const keeper = keeperByLower.get(low);
          console.log(
            `Duplicate wallet ${low}: keeping user id ${keeper}, clearing wallet for user id ${row.id}`,
          );
          await connection.execute('UPDATE users SET wallet_address = NULL WHERE id = ?', [row.id]);
        } else {
          keeperByLower.set(low, row.id);
          if (norm !== row.wallet_address) {
            await connection.execute('UPDATE users SET wallet_address = ? WHERE id = ?', [norm, row.id]);
          }
        }
      }
    } catch (e) {
      console.log('Wallet normalize/dedupe:', e?.message || e);
    }

    try {
      const [uniqRows] = await connection.execute(
        `SHOW INDEX FROM users WHERE Column_name = 'wallet_address' AND Non_unique = 0`,
      );
      if (!uniqRows || uniqRows.length === 0) {
        await connection.execute('CREATE UNIQUE INDEX uniq_users_wallet_address ON users (wallet_address)');
        console.log('Created UNIQUE INDEX uniq_users_wallet_address');
      } else {
        console.log('users.wallet_address already unique-indexed:', uniqRows.map((r) => r.Key_name).join(', '));
      }
    } catch (e) {
      if (!/Duplicate key name/i.test(String(e.message))) {
        console.log('uniq_users_wallet_address:', e?.message || e);
      }
    }

    console.log('Checking wallet_bindings table (钱包 ↔ 账号正式映射)...');
    await connection.execute(
      `CREATE TABLE IF NOT EXISTS wallet_bindings (
        id INT AUTO_INCREMENT PRIMARY KEY,
        user_id INT NOT NULL,
        wallet_address VARCHAR(42) NOT NULL,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        UNIQUE KEY uniq_wallet_bindings_user (user_id),
        UNIQUE KEY uniq_wallet_bindings_address (wallet_address)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
    );

    try {
      await connection.execute(
        `INSERT INTO wallet_bindings (user_id, wallet_address)
         SELECT u.id, u.wallet_address FROM users u
         WHERE u.wallet_address IS NOT NULL AND TRIM(u.wallet_address) <> ''
         ON DUPLICATE KEY UPDATE wallet_address = VALUES(wallet_address), updated_at = CURRENT_TIMESTAMP`,
      );
      console.log('Synced wallet_bindings from users.wallet_address');
    } catch (e) {
      console.log('wallet_bindings backfill:', e?.message || e);
    }

    console.log('Ensuring users.role supports auctioneer...');
    await connection.execute("ALTER TABLE users MODIFY COLUMN role ENUM('user', 'admin', 'auctioneer') NOT NULL DEFAULT 'user'");

    const ensureUserColumn = async (columnName, addSql) => {
      const [cols] = await connection.execute(`SHOW COLUMNS FROM users LIKE '${columnName}'`);
      if (cols.length === 0) {
        console.log(`Adding users.${columnName}...`);
        await connection.execute(addSql);
      }
    };

    await ensureUserColumn('is_frozen', "ALTER TABLE users ADD COLUMN is_frozen TINYINT(1) NOT NULL DEFAULT 0 AFTER role");
    await ensureUserColumn('frozen_reason', "ALTER TABLE users ADD COLUMN frozen_reason TEXT NULL AFTER is_frozen");
    await ensureUserColumn('kyc_status', "ALTER TABLE users ADD COLUMN kyc_status ENUM('none','pending','approved','rejected') NOT NULL DEFAULT 'none' AFTER frozen_reason");

    console.log('Checking auctions table...');
    await connection.execute(
      `CREATE TABLE IF NOT EXISTS auctions (
        id INT AUTO_INCREMENT PRIMARY KEY,
        chain_auction_id INT DEFAULT NULL,
        auctioneer_id INT NOT NULL,
        title VARCHAR(255) NOT NULL,
        description TEXT NULL,
        category VARCHAR(64) NULL,
        starting_price DECIMAL(20, 8) NOT NULL,
        deposit_rate DECIMAL(6,2) NOT NULL,
        min_increment DECIMAL(20, 8) NOT NULL DEFAULT 0.00000000,
        fee_rate DECIMAL(6,4) NOT NULL DEFAULT 0.0200,
        bid_hours INT NOT NULL DEFAULT 24,
        reveal_hours INT NOT NULL DEFAULT 24,
        bid_period_end DATETIME NULL,
        reveal_period_end DATETIME NULL,
        contract_address VARCHAR(42) NULL,
        ipfs_hash VARCHAR(255) NULL,
        ipfs_proof_cid VARCHAR(255) NULL,
        rule_hash VARCHAR(66) NULL,
        chain_tx_hash VARCHAR(66) NULL,
        status ENUM('draft','pending','rejected','bidding','revealing','ended','settled') NOT NULL DEFAULT 'draft',
        review_reason TEXT NULL,
        reviewed_by INT NULL,
        reviewed_at DATETIME NULL,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        INDEX idx_auctioneer (auctioneer_id),
        INDEX idx_status (status),
        INDEX idx_category (category)
      )`
    );

    const ensureAuctionColumn = async (columnName, addSql) => {
      const [cols] = await connection.execute(`SHOW COLUMNS FROM auctions LIKE '${columnName}'`);
      if (cols.length === 0) {
        console.log(`Adding auctions.${columnName}...`);
        await connection.execute(addSql);
      }
    };

    await ensureAuctionColumn('category', "ALTER TABLE auctions ADD COLUMN category VARCHAR(64) NULL AFTER description");
    await ensureAuctionColumn('min_increment', "ALTER TABLE auctions ADD COLUMN min_increment DECIMAL(20,8) NOT NULL DEFAULT 0.00000000 AFTER deposit_rate");
    await ensureAuctionColumn('fee_rate', "ALTER TABLE auctions ADD COLUMN fee_rate DECIMAL(6,4) NOT NULL DEFAULT 0.0200 AFTER min_increment");
    await ensureAuctionColumn('bid_hours', "ALTER TABLE auctions ADD COLUMN bid_hours INT NOT NULL DEFAULT 24 AFTER fee_rate");
    await ensureAuctionColumn('reveal_hours', "ALTER TABLE auctions ADD COLUMN reveal_hours INT NOT NULL DEFAULT 24 AFTER bid_hours");
    await ensureAuctionColumn(
      'bid_duration_seconds',
      "ALTER TABLE auctions ADD COLUMN bid_duration_seconds INT NULL AFTER reveal_hours",
    );
    await ensureAuctionColumn(
      'reveal_duration_seconds',
      "ALTER TABLE auctions ADD COLUMN reveal_duration_seconds INT NULL AFTER bid_duration_seconds",
    );
    await ensureAuctionColumn('ipfs_proof_cid', "ALTER TABLE auctions ADD COLUMN ipfs_proof_cid VARCHAR(255) NULL AFTER ipfs_hash");
    await ensureAuctionColumn('rule_hash', "ALTER TABLE auctions ADD COLUMN rule_hash VARCHAR(66) NULL AFTER ipfs_proof_cid");
    await ensureAuctionColumn('chain_tx_hash', "ALTER TABLE auctions ADD COLUMN chain_tx_hash VARCHAR(66) NULL AFTER chain_auction_id");
    await ensureAuctionColumn('review_reason', "ALTER TABLE auctions ADD COLUMN review_reason TEXT NULL AFTER status");
    await ensureAuctionColumn('reviewed_by', "ALTER TABLE auctions ADD COLUMN reviewed_by INT NULL AFTER review_reason");
    await ensureAuctionColumn('reviewed_at', "ALTER TABLE auctions ADD COLUMN reviewed_at DATETIME NULL AFTER reviewed_by");
    await ensureAuctionColumn('updated_at', "ALTER TABLE auctions ADD COLUMN updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP AFTER created_at");

    console.log('Ensuring auctions.status supports draft/pending/rejected/settled...');
    await connection.execute(
      "ALTER TABLE auctions MODIFY COLUMN status ENUM('draft','pending','rejected','bidding','revealing','ended','settled') NOT NULL DEFAULT 'draft'"
    );

    console.log('Checking notifications table...');
    await connection.execute(
      `CREATE TABLE IF NOT EXISTS notifications (
        id INT AUTO_INCREMENT PRIMARY KEY,
        user_id INT NOT NULL,
        type VARCHAR(32) NOT NULL,
        title VARCHAR(255) NOT NULL,
        content TEXT NOT NULL,
        link VARCHAR(255) NULL,
        scheduled_for DATETIME NULL,
        sent_at DATETIME NULL,
        read_at DATETIME NULL,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        INDEX idx_user (user_id),
        INDEX idx_sent (sent_at),
        INDEX idx_scheduled (scheduled_for)
      )`
    );

    console.log('Checking kyc_requests table...');
    await connection.execute(
      `CREATE TABLE IF NOT EXISTS kyc_requests (
        id INT AUTO_INCREMENT PRIMARY KEY,
        user_id INT NOT NULL,
        id_doc_cid VARCHAR(255) NOT NULL,
        selfie_cid VARCHAR(255) NOT NULL,
        asset_source_statement TEXT NULL,
        status ENUM('pending','approved','rejected') NOT NULL DEFAULT 'pending',
        review_reason TEXT NULL,
        reviewed_by INT NULL,
        reviewed_at DATETIME NULL,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        INDEX idx_user (user_id),
        INDEX idx_status (status),
        INDEX idx_created_at (created_at)
      )`
    );

    console.log('Checking auction_favorites table...');
    await connection.execute(
      `CREATE TABLE IF NOT EXISTS auction_favorites (
        id INT AUTO_INCREMENT PRIMARY KEY,
        user_id INT NOT NULL,
        auction_id INT NOT NULL,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        UNIQUE KEY uniq_user_auction (user_id, auction_id),
        INDEX idx_user (user_id),
        INDEX idx_auction (auction_id)
      )`
    );

    console.log('Checking bid_commitments table...');
    await connection.execute(
      `CREATE TABLE IF NOT EXISTS bid_commitments (
        id INT AUTO_INCREMENT PRIMARY KEY,
        auction_id INT NOT NULL,
        bidder_id INT NOT NULL,
        commitment_hash VARCHAR(66) NOT NULL,
        deposit_amount DECIMAL(20, 8) NOT NULL,
        tx_hash VARCHAR(66) NOT NULL,
        block_number INT NOT NULL DEFAULT 0,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        INDEX idx_auction (auction_id),
        INDEX idx_bidder (bidder_id),
        INDEX idx_tx (tx_hash)
      )`
    );

    console.log('Checking bid_reveals table...');
    await connection.execute(
      `CREATE TABLE IF NOT EXISTS bid_reveals (
        id INT AUTO_INCREMENT PRIMARY KEY,
        commitment_id INT NOT NULL,
        bid_amount DECIMAL(20, 8) NOT NULL,
        salt VARCHAR(128) NOT NULL,
        is_valid TINYINT(1) NOT NULL DEFAULT 0,
        tx_hash VARCHAR(66) NOT NULL,
        revealed_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        UNIQUE KEY uniq_commitment (commitment_id),
        INDEX idx_tx (tx_hash),
        INDEX idx_valid (is_valid)
      )`
    );

    try {
      await connection.execute(`ALTER TABLE bid_reveals MODIFY COLUMN salt VARCHAR(128) NOT NULL`);
      console.log('Ensured bid_reveals.salt is VARCHAR(128) (fixes legacy VARCHAR(64)).');
    } catch (e) {
      console.log('bid_reveals.salt migrate:', e?.message || e);
    }

    console.log('Checking settlements table...');
    await connection.execute(
      `CREATE TABLE IF NOT EXISTS settlements (
        id INT AUTO_INCREMENT PRIMARY KEY,
        auction_id INT NOT NULL,
        winner_id INT NULL,
        winner_address VARCHAR(42) NULL,
        winning_bid DECIMAL(20, 8) NULL,
        tx_hash VARCHAR(66) NOT NULL,
        settled_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        UNIQUE KEY uniq_auction (auction_id),
        INDEX idx_winner (winner_id),
        INDEX idx_winner_addr (winner_address),
        INDEX idx_tx (tx_hash)
      )`
    );

    try {
      await connection.execute(
        `ALTER TABLE settlements ADD COLUMN winner_address VARCHAR(42) NULL AFTER winner_id`,
      );
      console.log('Added settlements.winner_address');
    } catch (e) {
      if (!/Duplicate column name/i.test(String(e.message))) {
        console.log('settlements.winner_address migrate:', e?.message || e);
      }
    }

    try {
      await connection.execute(
        `ALTER TABLE settlements ADD INDEX idx_winner_addr (winner_address)`,
      );
    } catch (e) {
      if (!/Duplicate key name/i.test(String(e.message))) {
        console.log('settlements idx_winner_addr:', e?.message || e);
      }
    }

    try {
      await connection.execute(
        `UPDATE settlements s
         INNER JOIN users u ON s.winner_id = u.id
         SET s.winner_address = u.wallet_address
         WHERE s.winner_address IS NULL AND u.wallet_address IS NOT NULL AND TRIM(u.wallet_address) != ''`,
      );
      console.log('Backfilled settlements.winner_address from users.wallet_address where missing');
    } catch (e) {
      console.log('settlements winner_address backfill:', e?.message || e);
    }

    console.log('Checking chain_sync_state table...');
    await connection.execute(
      `CREATE TABLE IF NOT EXISTS chain_sync_state (
        id INT AUTO_INCREMENT PRIMARY KEY,
        contract_address VARCHAR(42) NOT NULL,
        last_block BIGINT NOT NULL DEFAULT 0,
        updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        UNIQUE KEY uniq_contract (contract_address)
      )`
    );

    console.log('Schema update completed.');
  } catch (error) {
    console.error('Error updating schema:', error);
  } finally {
    await connection.end();
  }
}

main();
