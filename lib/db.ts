import mysql from "mysql2/promise"

/** MySQL 连接池单例；用于所有 API 与脚本的参数化查询 */
let pool: mysql.Pool | null = null

export function getPool() {
  if (!pool) {
    pool = mysql.createPool({
      host: process.env.MYSQL_HOST || "localhost",
      port: Number.parseInt(process.env.MYSQL_PORT || "3306"),
      user: process.env.MYSQL_USER || "root",
      password: process.env.MYSQL_PASSWORD || "123456",
      database: process.env.MYSQL_DATABASE || "blind_auction",
      waitForConnections: true,
      connectionLimit: 10,
      queueLimit: 0,
    })
  }
  return pool
}

/** 执行 SQL 并返回结果集（由 mysql2 驱动解析） */
export async function query<T = any>(sql: string, params?: any[]): Promise<T> {
  const pool = getPool()
  const [rows] = await pool.execute(sql, params)
  return rows as T
}

/** 根据当前时间与库内 bid_period_end / reveal_period_end 推进拍卖状态 */
export async function updateAuctionStatuses() {
  const now = new Date()

  // 从 bidding 到 revealing（投标结束即进入揭示期）
  await query(
    `UPDATE auctions 
     SET status = 'revealing' 
     WHERE status = 'bidding' AND bid_period_end <= ?`,
    [now],
  )

  // 从 revealing 到 ended（揭示结束，等待链上 endAuction 与链下 settled）
  await query(
    `UPDATE auctions 
     SET status = 'ended' 
     WHERE status = 'revealing' AND reveal_period_end <= ?`,
    [now],
  )
}
