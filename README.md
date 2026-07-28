# BlindBid - 去中心化盲拍 Dapp

基于区块链的透明、安全、公平的去中心化拍卖平台。使用 Next.js 16+、ethers.js 6 和 MySQL 构建。

## 功能特性

### 核心功能
- ✅ **钱包集成** - 使用 ethers.js 连接 MetaMask 等钱包
- ✅ **拍卖浏览** - 实时查看所有拍卖项目，支持筛选和搜索
- ✅ **创建拍卖** - 用户可以创建自己的拍卖项目，支持上传图片到 IPFS
- ✅ **盲拍承诺** - 提交“出价+随机盐”的哈希承诺，上链锁定押金（支持重复提交，仅保留最新承诺，前序押金自动退还）
- ✅ **出价揭示** - 揭示期提交原始出价与盐值，合约校验哈希与起拍价，标记有效出价；无效揭示押金罚没
- ✅ **自动结算** - 揭示结束后任何人可触发结算，合约原子化完成最高价成交、手续费扣除、押金退款/罚没
- ✅ **交易追踪** - 显示交易状态（待确认/成功/失败）
- ✅ **出价记录** - 完整的出价历史记录
- ✅ **实时倒计时** - 拍卖详情页显示精确到秒的剩余时间倒计时

### 管理员与系统功能
- ✅ **管理员仪表盘** - 可视化展示平台数据（ECharts）
- ✅ **拍卖审核** - 审核标的完整信息与 IPFS 权属凭证，上链存证并关联交易哈希
- ✅ **KYC 审核** - 集中审核用户身份材料（CID 链接可验），支持通过/驳回与通知
- ✅ **异常处理** - 结算重试、链下数据重同步触发、冻结/解冻用户账户
- ✅ **系统配置** - 管理手续费率、默认押金比例、投标期时长等核心参数（支持多签审批与延迟生效）
- ✅ **日志审计** - 全面的系统操作日志记录与查询（支持条件过滤与导出）
- ✅ **本地交易查看** - 针对本地 Hardhat 网络的交易详情查看器

### 技术特性
- 🎨 **现代 UI** - 基于 shadcn/ui 和 Tailwind CSS v4
- 🌓 **深色主题** - 专业的 Web3 深色配色方案
- 📱 **响应式设计** - 完美适配移动端和桌面端（移动端折叠菜单与横向滚动表格）
- ⚡ **性能优化** - 使用 Next.js 16 和 Turbopack
- 🔐 **安全可靠** - 所有交易通过区块链执行
- 📊 **数据可视化** - 集成 ECharts 展示业务数据

## 项目结构

```
blind-auction-dapp/
├── app/                          # Next.js App Router
│   ├── admin/                    # 管理员后台（页面）
│   │   ├── page.tsx              # 仪表盘
│   │   ├── auctions/page.tsx     # 标的审核
│   │   ├── kyc/page.tsx          # KYC 审核
│   │   ├── ops/page.tsx          # 异常处理
│   │   └── settings/page.tsx     # 系统配置（多签+延迟生效）
│   ├── api/                      # API 路由
│   │   ├── admin/                # 管理员相关 API
│   │   │   ├── auctions/         # 审核通过/驳回
│   │   │   ├── kyc/              # KYC 列表/通过/驳回
│   │   │   ├── ops/              # 结算重试/链下重扫/冻结解冻
│   │   │   └── config/           # 配置请求/审批/查询
│   │   ├── auctions/             # 拍卖详情与列表
│   │   ├── commitments           # 盲拍承诺持久化
│   │   ├── reveals               # 出价揭示持久化
│   │   ├── settlements           # 结算记录查询
│   │   └── reports/auctioneer    # 拍卖者个人报告
│   ├── auctions/                 # 拍卖页面（列表、详情）
│   ├── create/                   # 创建拍卖页
│   ├── profile/                  # 用户资料页
│   ├── connect/                  # 钱包连接指南页
│   ├── page.tsx                  # 首页
│   └── globals.css               # 全局样式
├── components/                   # React 组件
│   ├── ui/                       # shadcn/ui 基础组件
│   ├── navbar.tsx                # 导航栏
│   └── auction-card.tsx          # 拍卖卡片
├── lib/                          # 工具库
│   ├── db.ts                     # MySQL 数据库连接
│   ├── logger.ts                 # 日志工具
│   ├── web3-context.tsx          # 钱包/合约交互上下文
│   └── utils.ts                  # 工具函数（Explorer/IPFS 链接）
├── scripts/                      # 后端辅助脚本
│   ├── chain-listener.mjs        # 合约事件监听与落库
│   └── cron-reminders.mjs        # 阶段提醒定时任务
└── hardhat/                      # 合约与本地链
    └── contracts/AuctionHouse.sol
```

## 数据库设计

### Auctions 表 (拍卖)
```sql
CREATE TABLE auctions (
  id INT AUTO_INCREMENT PRIMARY KEY,
  auctioneer_id INT NOT NULL,
  title VARCHAR(255) NOT NULL,
  description TEXT,
  category VARCHAR(64),
  starting_price DECIMAL(20, 8) NOT NULL,
  deposit_rate DECIMAL(5,2) NOT NULL,
  min_increment DECIMAL(20,8) DEFAULT 0,
  fee_rate DECIMAL(5,2) DEFAULT 0,
  bid_hours INT NOT NULL,
  reveal_hours INT NOT NULL,
  bid_period_end DATETIME,
  reveal_period_end DATETIME,
  contract_address VARCHAR(42),
  ipfs_hash VARCHAR(255),
  ipfs_proof_cid VARCHAR(255),
  rule_hash VARCHAR(66),
  chain_tx_hash VARCHAR(66),
  chain_auction_id INT,
  status ENUM('draft','pending','rejected','bidding','revealing','ended','settled') DEFAULT 'pending',
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
);
```

### System Logs 表 (日志)
```sql
CREATE TABLE system_logs (
  id INT AUTO_INCREMENT PRIMARY KEY,
  admin_id INT NULL,
  module VARCHAR(32) NOT NULL,
  action VARCHAR(64) NOT NULL,
  details JSON,
  ip_address VARCHAR(45),
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);
```

### Platform Config 表 (系统配置)
```sql
CREATE TABLE platform_config (
  id INT PRIMARY KEY DEFAULT 1,
  fee_rate DECIMAL(5,4) NOT NULL DEFAULT 0.0200,
  default_deposit_rate DECIMAL(5,4) NOT NULL DEFAULT 0.1000,
  default_bid_hours INT NOT NULL DEFAULT 72,
  updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  updated_by INT NULL
);
```

### Config Changes & Approvals (配置多签与延迟生效)
```sql
CREATE TABLE config_changes (
  id INT AUTO_INCREMENT PRIMARY KEY,
  proposer_id INT NOT NULL,
  changes JSON NOT NULL,
  requires_approval TINYINT(1) NOT NULL DEFAULT 1,
  approvals_required INT NOT NULL DEFAULT 2,
  delay_hours INT NOT NULL DEFAULT 0,
  effective_at DATETIME NULL,
  status ENUM('pending','approved','rejected','effective') NOT NULL DEFAULT 'pending',
  executed TINYINT(1) NOT NULL DEFAULT 0,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  executed_at DATETIME NULL
);
CREATE TABLE config_approvals (
  id INT AUTO_INCREMENT PRIMARY KEY,
  request_id INT NOT NULL,
  approver_id INT NOT NULL,
  approved_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uniq_request_approver (request_id, approver_id)
);
```

### KYC Requests (KYC 审核)
```sql
CREATE TABLE kyc_requests (
  id INT AUTO_INCREMENT PRIMARY KEY,
  user_id INT NOT NULL,
  id_doc_cid VARCHAR(255) NOT NULL,
  selfie_cid VARCHAR(255) NOT NULL,
  asset_source_statement TEXT NULL,
  status ENUM('pending','approved','rejected') NOT NULL DEFAULT 'pending',
  review_reason TEXT NULL,
  reviewed_by INT NULL,
  reviewed_at DATETIME NULL,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);
ALTER TABLE users
  ADD COLUMN is_frozen TINYINT(1) NOT NULL DEFAULT 0,
  ADD COLUMN frozen_reason TEXT NULL,
  ADD COLUMN kyc_status ENUM('none','pending','approved','rejected') NOT NULL DEFAULT 'none';
```

### Wallet bindings（钱包 ↔ 账号，库内正式映射）
```sql
CREATE TABLE wallet_bindings (
  id INT AUTO_INCREMENT PRIMARY KEY,
  user_id INT NOT NULL,
  wallet_address VARCHAR(42) NOT NULL,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uniq_wallet_bindings_user (user_id),
  UNIQUE KEY uniq_wallet_bindings_address (wallet_address)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
```
绑定成功时同时写入 `wallet_bindings` 与 `users.wallet_address`（后者便于旧 SQL）；登录/鉴权读取用户时以 `COALESCE(wallet_bindings.wallet_address, users.wallet_address)` 为准。链上事件解析用户 ID 时走 `lib/wallet-bindings.ts` 的 `findUserIdByWalletAddress`。  
若尚未执行 `node update_schema.cjs`，服务会在**首次登录/鉴权/绑定**时通过 `ensureWalletBindingsTable()` 自动 `CREATE TABLE IF NOT EXISTS wallet_bindings`，避免表缺失导致无法登录。

### Commitments / Reveals / Settlements
```sql
CREATE TABLE bid_commitments (
  id INT AUTO_INCREMENT PRIMARY KEY,
  auction_id INT NOT NULL,
  bidder_id INT NOT NULL,
  commitment_hash VARCHAR(66) NOT NULL,
  deposit_amount DECIMAL(20,8) NOT NULL,
  tx_hash VARCHAR(66) NOT NULL,
  block_number INT,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE bid_reveals (
  id INT AUTO_INCREMENT PRIMARY KEY,
  commitment_id INT NOT NULL,
  bid_amount DECIMAL(20,8) NOT NULL,
  salt VARCHAR(128) NOT NULL,
  is_valid TINYINT(1) NOT NULL,
  tx_hash VARCHAR(66) NOT NULL,
  revealed_at DATETIME DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE settlements (
  id INT AUTO_INCREMENT PRIMARY KEY,
  auction_id INT NOT NULL,
  winner_id INT NULL,
  winner_address VARCHAR(42) NULL,
  winning_bid DECIMAL(20,8) NULL,
  tx_hash VARCHAR(66) NOT NULL,
  settled_at DATETIME DEFAULT CURRENT_TIMESTAMP
);
```

> 个人中心「我的拍品」与获胜判定：除 `winner_id`（绑定钱包解析出的用户）外，会同步保存链上 `winner_address`，便于同一账号在已绑定钱包与链上地址一致时识别为获胜者。已有库请执行 `node update_schema.cjs` 以 `ALTER` 并回填 `winner_address`。

> **钱包与账号（强制一对一）**：映射落在表 **`wallet_bindings`**（并同步 `users.wallet_address`）。`update_schema.cjs` 会建表、从 `users` 回填并继续保证地址 EIP-55 与唯一约束。绑定接口 `POST /api/users/bind-wallet` 校验签名，冲突返回 **「该钱包已被使用」**；若历史 `users` 中存在重复地址，迁移会保留 **id 最小** 的用户并清空其余。  
> **出价**：须先绑定钱包；`POST /api/commitments`、`/api/bids` 在未绑定时返回 **「参与拍卖前请先在个人中心绑定钱包」**。**揭示同步** `POST /api/reveals` 仅要求登录（链上已 reveal 后补链下记录，以承诺归属 `bidder_id` / 金额+salt 匹配为准）。前端仍会要求连接钱包与绑定一致以发链上交易。

### Notifications / Chain Sync State
```sql
CREATE TABLE notifications (
  id INT AUTO_INCREMENT PRIMARY KEY,
  user_id INT NOT NULL,
  type VARCHAR(64) NOT NULL,
  title VARCHAR(255) NOT NULL,
  content TEXT NULL,
  link VARCHAR(255) NULL,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE chain_sync_state (
  id INT AUTO_INCREMENT PRIMARY KEY,
  contract_address VARCHAR(42) NOT NULL,
  last_block BIGINT NOT NULL DEFAULT 0,
  updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uniq_contract (contract_address)
);
```

## API 接口文档

### 管理员 API

#### GET /api/admin/logs
获取系统操作日志
**查询参数:** `module`, `action`, `start_date`, `end_date`, `page`, `limit`

#### POST /api/admin/config/request
提交系统配置变更请求
**请求体:** `{ fee_rate, default_deposit_rate, default_bid_hours, delay_hours }`

#### POST /api/admin/config/approve
审批配置变更请求
**请求体:** `{ request_id }`
返回 `effective_at` 字段指示计划的生效时间（若设置了延迟）

#### POST /api/admin/config/reject
驳回配置变更请求
**请求体:** `{ request_id }`

#### GET /api/admin/kyc
获取 KYC 请求列表（支持分页与筛选）
**查询参数:** `status`, `search`, `page`, `limit`

#### POST /api/admin/kyc/[id]/approve
通过指定 KYC 请求并通知用户

#### POST /api/admin/kyc/[id]/reject
驳回指定 KYC 请求并填写理由，通知用户

#### POST /api/admin/auctions/[id]/approve
管理员审核通过并上链发布拍卖（需链上交易成功且解析到 `AuctionCreated` 事件后才会写入 `chain_auction_id` 等字段）

#### POST /api/admin/auctions/[id]/reject
驳回待审核拍卖

#### POST /api/admin/auctions/[id]/rollback
将已上链存证失败的拍卖回退为待审核（清空链上相关字段，便于重新发布）

### 拍卖 API (部分)

#### POST /api/auctions/create
创建新拍卖
**请求体:** `{ title, description, starting_price, ... }`

#### POST /api/commitments
提交盲拍承诺
**请求体:** `{ auction_id, commitment_hash, deposit_amount, tx_hash, block_number }`

#### POST /api/reveals
提交揭示记录（服务端校验哈希）
**请求体:** `{ commitment_id, bid_amount, salt, is_valid(服务端计算), tx_hash }`

#### GET /api/settlements
查询结算记录（分级权限控制）
**查询参数:** `auction_id`

#### GET /api/reports/auctioneer
获取拍卖者个人报告（总上架数、成交率、平均成交价等）
**查询参数:** `auctioneer_id?`

## 环境变量配置

复制仓库根目录的 `.env.example` 为 `.env.local`，按需填写。**不要将含真实密钥的 `.env.local` 提交到 Git。**

```env
# MySQL 数据库配置
MYSQL_HOST=localhost
MYSQL_PORT=3306
MYSQL_USER=root
MYSQL_PASSWORD=your_password
MYSQL_DATABASE=blind_auction

# 区块链（本地 Hardhat 常用 1337）
NEXT_PUBLIC_CHAIN_ID=1337
NEXT_PUBLIC_RPC_URL=http://127.0.0.1:8545
# 可选：浏览器与合约交互用的地址（部署后见 hardhat 输出或 lib/contract-deployment.localhost.json）
# NEXT_PUBLIC_AUCTION_ADDRESS=
# 服务端「通过并发布」等接口使用的合约地址（可与上面一致）
# AUCTION_HOUSE_ADDRESS=
# RPC_URL=http://127.0.0.1:8545

# Pinata IPFS（图片上传）
PINATA_JWT=your_pinata_jwt_token

# 可选：区块浏览器前端链接（主网/测试网）
# NEXT_PUBLIC_EXPLORER_BASE_URL=https://etherscan.io
```

- **Pinata**：用于把拍卖图片传到 IPFS，在 **上传接口**里使用 `PINATA_JWT`（或项目里配置的 API Key）。  
- **MySQL**：业务数据（拍卖、承诺、用户等）存在数据库里；**合约地址、`chain_auction_id`、`chain_tx_hash` 等**也在库里，与链上需保持一致。  
- **本地联调**：若合约与 `AuctionHouse.json` 字节码不一致，会出现上链失败或 `missing revert data`；请用 `hardhat` 重新部署并保证 `AUCTION_HOUSE_ADDRESS` / 前端 `NEXT_PUBLIC_AUCTION_ADDRESS` 与部署一致。
- **拍期单位（重要）**：`AuctionHouse.createAuction` 的投标/揭示时长参数为 **秒**（例如 `3600` = 1 小时）。创建页「快捷时长 → 测试：各 3 分钟」会写入 `bid_duration_seconds` / `reveal_duration_seconds = 180`，管理员发布时与链上一致。更新合约后请重新执行 `npx hardhat run scripts/deploy-local.js`（或你的 `dev` 引导流程），并跑一次 `node update_schema.cjs` 或首次创建拍卖时由接口自动 `ALTER TABLE` 增加秒数字段。
- **链上拍卖 ID**：合约里第一个拍卖的 `auctionId` 为 **0**（`nextAuctionId` 从 0 递增）。应用层不能把 `chain_auction_id === 0` 当成「未发布」；出价/揭示应使用 `hasSyncedChainAuctionId()`（见 `lib/chain-auction-id.ts`）区分「未同步」与「合法 ID 为 0」。

## 启动开发服务器

```bash
npm install
# 推荐：检查 RPC、可选启动本地节点、部署合约后启动 Next（见 scripts/dev-bootstrap.mjs）
npm run dev
```

仅启动 Next（假定你已在另一终端运行 Hardhat 节点且合约已部署）：

```bash
npm run next:dev
```

打开 [http://localhost:3000](http://localhost:3000) 查看应用。
