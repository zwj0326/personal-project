// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import "@openzeppelin/contracts/utils/ReentrancyGuard.sol";

/// @title 盲拍拍卖行：承诺-揭示（commit-reveal）+ ERC20 押金与结算
contract AuctionHouse is ReentrancyGuard {
    /// @dev 单笔盲拍出价：链上存储承诺哈希与对应押金数额
    struct Bid {
        bytes32 blindedBid; // 盲化承诺：keccak256(出价金额, 盐值)
        uint256 deposit; // 本条承诺锁定的押金（处理后置 0 表示已结算或已退还）
    }

    /// @dev 单个拍卖标的的链上状态
    struct Auction {
        address seller; // 卖方地址
        string name; // 标的名称
        string description; // 标的描述
        uint256 startPrice; // 起拍价（代币最小单位）
        bytes32 ruleDigest; // 规则摘要（创建时约定，用于链下校验参数一致性）
        uint256 highestBid; // 揭示后当前最高有效出价
        address highestBidder; // 当前最高出价者；无人有效出价则为零地址
        uint256 forfeited; // 累计罚没押金（无效揭示等），结算时转给手续费接收方
        uint64 biddingEnd; // 投标阶段结束时间戳（秒）
        uint64 revealEnd; // 揭示阶段结束时间戳（秒）
        bool ended; // 是否已调用 endAuction 完成结算
    }

    IERC20 public immutable token; // 用于押金、支付与退款的 ERC20 代币（部署后不可改）
    address public owner; // 合约所有者（可改费率、代建拍卖、应急结束阶段等）
    address public feeRecipient; // 手续费与罚没收款地址
    uint16 public feeBps; // 手续费基点（10000 = 100%）
    uint256 public nextAuctionId; // 下一个拍卖 ID（从 0 递增分配）
    mapping(uint256 => Auction) public auctions; // 拍卖 ID → 拍卖详情
    mapping(uint256 => mapping(address => Bid[])) public bids; // 拍卖 ID → 出价者 → 该地址的多条承诺（历史）
    mapping(uint256 => address[]) public bidders; // 拍卖 ID → 曾参与投标的地址列表（用于结算时遍历退款）
    mapping(uint256 => mapping(address => bool)) public isBidder; // 是否已将该地址记入 bidders（去重）

    event AuctionCreated(
        uint256 indexed auctionId,
        address indexed seller,
        string name,
        uint256 startPrice,
        uint64 biddingEnd,
        uint64 revealEnd,
        bytes32 ruleDigest
    );

    event BidCommitted(
        uint256 indexed auctionId,
        address indexed bidder,
        bytes32 commitment,
        uint256 deposit
    );

    event BidRevealed(
        uint256 indexed auctionId,
        address indexed bidder,
        uint256 amount,
        bytes32 salt,
        bool isValid
    );

    event AuctionEnded(
        uint256 indexed auctionId,
        address indexed winner,
        uint256 amount
    );

    event AuctionPhaseEndsUpdated(
        uint256 indexed auctionId,
        uint64 biddingEnd,
        uint64 revealEnd
    );

    /// @param _token 本合约使用的 ERC20 代币地址
    constructor(IERC20 _token) {
        token = _token; // 绑定代币合约
        owner = msg.sender; // 部署者为初始 owner
        feeRecipient = msg.sender; // 初始手续费接收方为部署者
        feeBps = 200; // 默认 2% 手续费（200/10000）
    }

    /// @dev 仅 owner 可调
    modifier onlyOwner() {
        require(msg.sender == owner, "not owner");
        _;
    }

    /// @notice 设置手续费接收方与费率（基点）
    function setFeeConfig(address newRecipient, uint16 newFeeBps) external onlyOwner {
        require(newRecipient != address(0), "fee recipient is zero"); // 禁止零地址
        require(newFeeBps <= 1000, "fee too high"); // 费率上限 10%
        feeRecipient = newRecipient;
        feeBps = newFeeBps;
    }

    /// @notice 演示/应急：管理员可提前结束投标期（将 biddingEnd 设置为当前时间戳）
    function adminEndBidding(uint256 auctionId) external onlyOwner {
        Auction storage auction = auctions[auctionId]; // 取出拍卖存储引用
        require(auction.seller != address(0), "auction not found"); // 拍卖必须存在
        require(!auction.ended, "already ended"); // 已结算则不可再改阶段
        uint64 nowTs = uint64(block.timestamp); // 当前区块时间
        if (auction.biddingEnd > nowTs) {
            // 若投标尚未结束，则把投标结束时间拉到「现在」
            auction.biddingEnd = nowTs;
            if (auction.revealEnd < auction.biddingEnd) {
                // 揭示结束不得早于投标结束
                auction.revealEnd = auction.biddingEnd;
            }
            emit AuctionPhaseEndsUpdated(auctionId, auction.biddingEnd, auction.revealEnd);
        }
    }

    /// @notice 演示/应急：管理员可提前结束揭示期（将 revealEnd 设置为当前时间戳；若投标期尚未结束也一并结束）
    function adminEndReveal(uint256 auctionId) external onlyOwner {
        Auction storage auction = auctions[auctionId];
        require(auction.seller != address(0), "auction not found");
        require(!auction.ended, "already ended");
        uint64 nowTs = uint64(block.timestamp);
        bool changed = false;
        if (auction.biddingEnd > nowTs) {
            auction.biddingEnd = nowTs; // 强制结束投标
            changed = true;
        }
        if (auction.revealEnd > nowTs) {
            auction.revealEnd = nowTs; // 强制结束揭示
            changed = true;
        }
        if (auction.revealEnd < auction.biddingEnd) {
            auction.revealEnd = auction.biddingEnd; // 保证 revealEnd >= biddingEnd
            changed = true;
        }
        if (changed) {
            emit AuctionPhaseEndsUpdated(auctionId, auction.biddingEnd, auction.revealEnd);
        }
    }

    /// @param biddingDuration 投标阶段时长（秒），例如 3600 = 1 小时，180 = 3 分钟（联调）
    /// @param revealDuration 揭示阶段时长（秒），从投标结束时刻起算
    function createAuction(
        string calldata name,
        string calldata description,
        uint256 startPrice,
        uint256 biddingDuration,
        uint256 revealDuration,
        bytes32 ruleDigest
    ) external returns (uint256 auctionId) {
        // 由调用者本人作为卖方创建拍卖
        return _createAuction(msg.sender, name, description, startPrice, biddingDuration, revealDuration, ruleDigest);
    }

    /// @notice 管理员代拍卖者上链发布（用于后台审核通过后发布）
    function adminCreateAuctionFor(
        address seller,
        string calldata name,
        string calldata description,
        uint256 startPrice,
        uint256 biddingDuration,
        uint256 revealDuration,
        bytes32 ruleDigest
    ) external onlyOwner returns (uint256 auctionId) {
        require(seller != address(0), "seller is zero"); // 卖方不能为零地址
        return _createAuction(seller, name, description, startPrice, biddingDuration, revealDuration, ruleDigest);
    }

    /// @dev 内部统一创建拍卖逻辑：分配 ID、写入状态、发出事件
    function _createAuction(
        address seller,
        string calldata name,
        string calldata description,
        uint256 startPrice,
        uint256 biddingDuration,
        uint256 revealDuration,
        bytes32 ruleDigest
    ) internal returns (uint256 auctionId) {
        require(biddingDuration > 0, "bidding duration must be > 0"); // 投标期必须为正
        require(revealDuration > 0, "reveal duration must be > 0"); // 揭示期必须为正

        auctionId = nextAuctionId; // 使用当前自增 ID
        nextAuctionId = auctionId + 1; // ID 自增，保证唯一

        uint64 biddingEnd = uint64(block.timestamp + biddingDuration); // 投标结束时间 = 现在 + 投标时长
        uint64 revealEnd = uint64(uint256(biddingEnd) + revealDuration); // 揭示结束 = 投标结束 + 揭示时长

        auctions[auctionId] = Auction({
            seller: seller,
            name: name,
            description: description,
            startPrice: startPrice,
            ruleDigest: ruleDigest,
            highestBid: 0,
            highestBidder: address(0),
            forfeited: 0,
            biddingEnd: biddingEnd,
            revealEnd: revealEnd,
            ended: false
        });

        emit AuctionCreated(auctionId, seller, name, startPrice, biddingEnd, revealEnd, ruleDigest);
    }

    /// @notice 投标期提交盲化承诺并锁定押金；同一地址再次提交则退还旧押金、仅保留最新承诺
    function commitBid(uint256 auctionId, bytes32 commitment, uint256 deposit) external nonReentrant {
        Auction storage auction = auctions[auctionId];
        require(auction.seller != address(0), "auction not found"); // 拍卖存在
        require(block.timestamp < auction.biddingEnd, "bidding ended"); // 必须在投标期内
        require(deposit > 0, "deposit must be > 0"); // 押金必须大于零

        if (!isBidder[auctionId][msg.sender]) {
            isBidder[auctionId][msg.sender] = true; // 标记为投标人
            bidders[auctionId].push(msg.sender); // 加入该拍卖的投标人列表（用于后续遍历）
        }

        Bid[] storage userBids = bids[auctionId][msg.sender]; // 当前地址在该拍卖下的所有承诺
        uint256 refund = 0; // 待退还的旧押金合计

        // 投标期内若同一地址再次提交承诺，仅保留最后一次：先退还此前未处理完毕的押金
        if (userBids.length > 0) {
            for (uint256 i = 0; i < userBids.length; i++) {
                Bid storage prev = userBids[i];
                if (prev.deposit == 0) continue; // 已处理过的跳过
                refund += prev.deposit; // 累计可退金额
                prev.deposit = 0; // 清空旧条目的押金字段，表示已退款路径处理
            }
        }

        bool ok = token.transferFrom(msg.sender, address(this), deposit); // 从用户拉取新押金到本合约
        require(ok, "transferFrom failed");

        userBids.push(Bid({
            blindedBid: commitment,
            deposit: deposit
        })); // 追加新承诺

        if (refund > 0) {
            bool refundOk = token.transfer(msg.sender, refund); // 把旧承诺的押金退还给用户
            require(refundOk, "refund failed");
        }

        emit BidCommitted(auctionId, msg.sender, commitment, deposit);
    }

    /// @notice 揭示期提交真实出价与盐；合约校验 keccak 与起拍价，更新最高价或罚没/退款
    function revealBid(uint256 auctionId, uint256 amount, bytes32 salt) external nonReentrant {
        Auction storage auction = auctions[auctionId];
        require(auction.seller != address(0), "auction not found");
        require(block.timestamp >= auction.biddingEnd, "bidding not ended"); // 投标必须已结束
        require(block.timestamp < auction.revealEnd, "reveal ended"); // 必须在揭示期内

        Bid[] storage userBids = bids[auctionId][msg.sender];
        require(userBids.length > 0, "no bids found"); // 该地址必须有承诺记录

        uint256 refund = 0; // 揭示后应退给用户的代币数量
        bool found = false; // 是否找到与 (amount,salt) 匹配的未处理承诺
        bool isValid = false; // 本条揭示是否记为「有效」（用于事件；无效揭示会罚没）

        for (uint256 i = 0; i < userBids.length; i++) {
            Bid storage bidToCheck = userBids[i];
            
            // 已处理过的出价（deposit 置 0 表示已结算或已退还）跳过
            if (bidToCheck.deposit == 0) continue;

            if (bidToCheck.blindedBid == keccak256(abi.encodePacked(amount, salt))) {
                found = true;

                // 无效揭示：出价低于起拍价，或押金不足以覆盖声称金额，押金罚没（不退款）
                if (amount < auction.startPrice || bidToCheck.deposit < amount) {
                    auction.forfeited += bidToCheck.deposit; // 罚没额计入拍卖的罚没池
                    isValid = false;
                } else if (amount > auction.highestBid) {
                    if (auction.highestBidder != address(0)) {
                        bool refundPrevOk = token.transfer(auction.highestBidder, auction.highestBid); // 把上一名最高价的「声称金额」退还给前最高出价者
                        require(refundPrevOk, "refund prev failed");
                    }
                    auction.highestBid = amount; // 更新当前最高有效出价
                    auction.highestBidder = msg.sender; // 更新最高出价者
                    refund += (bidToCheck.deposit - amount); // 押金超出出价部分退还用户
                    isValid = true;
                } else {
                    // 揭示有效但未成为当前最高价：全额退还押金
                    refund += bidToCheck.deposit;
                    isValid = true;
                }

                // 标记本条承诺已处理
                bidToCheck.deposit = 0;
                // bids 为数组；找到与哈希匹配的第一条承诺后即结束循环
                break;
            }
        }
        
        require(found, "matching bid not found"); // 必须与某条未处理承诺的盲化值一致

        if (refund > 0) {
            bool refundOk = token.transfer(msg.sender, refund);
            require(refundOk, "refund failed");
        }
        
        emit BidRevealed(auctionId, msg.sender, amount, salt, isValid);
    }

    /// @notice 揭示结束后任何人可调用：向卖方与平台分账，处理未揭示押金的罚没与投标人退款
    function endAuction(uint256 auctionId) external nonReentrant {
        Auction storage auction = auctions[auctionId];
        require(auction.seller != address(0), "auction not found");
        require(block.timestamp >= auction.revealEnd, "reveal not ended"); // 揭示期必须结束
        require(!auction.ended, "already ended"); // 禁止重复结算

        auction.ended = true; // 先标记已结束，防止重入与重复执行
        
        if (auction.highestBidder == address(0)) {
            // 无人有效出价：向所有仍锁着押金的投标人全额退款
            address[] storage list = bidders[auctionId];
            for (uint256 i = 0; i < list.length; i++) {
                address bidder = list[i];
                Bid[] storage userBids = bids[auctionId][bidder];
                uint256 refund = 0;
                for (uint256 j = 0; j < userBids.length; j++) {
                    uint256 d = userBids[j].deposit;
                    if (d == 0) continue; // 已处理
                    refund += d;
                    userBids[j].deposit = 0;
                }
                if (refund > 0) {
                    bool refundOk = token.transfer(bidder, refund);
                    require(refundOk, "refund failed");
                }
            }
            auction.forfeited = 0; // 无成交则清空罚没累计（若有）
            emit AuctionEnded(auctionId, address(0), 0);
            return;
        }

        uint256 fee = (auction.highestBid * feeBps) / 10000; // 手续费 = 成交价 × 费率基点
        uint256 sellerAmount = auction.highestBid - fee; // 卖方实收 = 成交价 − 手续费

        if (sellerAmount > 0) {
            bool payOk = token.transfer(auction.seller, sellerAmount); // 支付给卖方
            require(payOk, "payout failed");
        }
        if (fee > 0) {
            bool feeOk = token.transfer(feeRecipient, fee); // 手续费转给平台
            require(feeOk, "fee transfer failed");
        }

        uint256 unrevealedForfeit = 0; // 未在揭示期处理完的剩余押金（罚没）
        address[] storage list2 = bidders[auctionId];
        for (uint256 i2 = 0; i2 < list2.length; i2++) {
            address bidder2 = list2[i2];
            Bid[] storage userBids2 = bids[auctionId][bidder2];
            for (uint256 j2 = 0; j2 < userBids2.length; j2++) {
                uint256 d2 = userBids2[j2].deposit;
                if (d2 == 0) continue;
                unrevealedForfeit += d2; // 未揭示或未匹配的押金全部罚没
                userBids2[j2].deposit = 0;
            }
        }

        uint256 totalForfeit = auction.forfeited + unrevealedForfeit; // 无效揭示罚没 + 未揭示罚没
        auction.forfeited = 0; // 清空拍卖上累计的罚没字段
        if (totalForfeit > 0) {
            bool forfeitOk = token.transfer(feeRecipient, totalForfeit); // 罚没代币转给手续费接收方
            require(forfeitOk, "forfeit transfer failed");
        }

        emit AuctionEnded(auctionId, auction.highestBidder, auction.highestBid);
    }
    
    /// @notice 只读查询：返回拍卖详情（不含 ruleDigest）
    function getAuction(uint256 auctionId) external view returns (
        address seller,
        string memory name,
        string memory description,
        uint256 startPrice,
        uint256 highestBid,
        address highestBidder,
        uint64 biddingEnd,
        uint64 revealEnd,
        bool ended
    ) {
        Auction storage auction = auctions[auctionId];
        return (
            auction.seller,
            auction.name,
            auction.description,
            auction.startPrice,
            auction.highestBid,
            auction.highestBidder,
            auction.biddingEnd,
            auction.revealEnd,
            auction.ended
        );
    }
}
