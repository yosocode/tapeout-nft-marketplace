// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

/// @title TapeOutMarketplaceOKB
/// @notice Fixed-price NFT marketplace for ONE ERC-721 collection (TapeCode-Test1 on X Layer,
///         0x0e91460D6823C711643e650A9a4C0cc21DE41614), priced in the native coin (OKB on X Layer).
/// @dev    Non-custodial listings: the NFT stays in the seller's wallet until it is bought. A sale only
///         succeeds while the seller still owns the token and the marketplace is approved.
///         Offers escrow native OKB in this contract until accepted, cancelled, or outbid/invalidated.
///         Listings made on other marketplaces (for example OKX) are NOT stored here and cannot be
///         bought through this contract.
///         Unofficial community contract. Not audited.
interface IERC721Minimal {
    function ownerOf(uint256 tokenId) external view returns (address);
    function getApproved(uint256 tokenId) external view returns (address);
    function isApprovedForAll(address owner, address operator) external view returns (bool);
    function transferFrom(address from, address to, uint256 tokenId) external;
}

contract TapeOutMarketplaceOKB {
    struct Listing {
        address seller;
        uint128 price; // wei of native coin (OKB)
        uint64 listedAt;
    }

    struct Offer {
        address bidder;
        uint128 amount; // wei escrowed in this contract
        uint64 expiresAt; // unix seconds, 0 = no expiry
    }

    IERC721Minimal public immutable nft;
    address public owner;
    address public feeRecipient;
    uint96 public feeBps; // 100 = 1%
    uint96 public constant MAX_FEE_BPS = 500; // hard cap 5%
    bool public paused;

    mapping(uint256 => Listing) private _listings;
    mapping(uint256 => Offer) private _offers;
    mapping(address => uint256) public pendingWithdrawals;

    uint256 private _locked = 1;

    event Listed(uint256 indexed tokenId, address indexed seller, uint256 price);
    event ListingUpdated(uint256 indexed tokenId, address indexed seller, uint256 price);
    event ListingCancelled(uint256 indexed tokenId, address indexed seller);
    event Sold(uint256 indexed tokenId, address indexed seller, address indexed buyer, uint256 price, uint256 fee);
    event OfferMade(uint256 indexed tokenId, address indexed bidder, uint256 amount, uint64 expiresAt);
    event OfferCancelled(uint256 indexed tokenId, address indexed bidder, uint256 amount);
    event OfferAccepted(uint256 indexed tokenId, address indexed seller, address indexed bidder, uint256 amount, uint256 fee);
    event FeeChanged(uint96 feeBps, address feeRecipient);
    event PausedSet(bool paused);
    event Withdrawn(address indexed account, uint256 amount);
    event OwnershipTransferred(address indexed previousOwner, address indexed newOwner);

    error NotOwner();
    error NotTokenOwner();
    error NotApproved();
    error NotSeller();
    error NotListed();
    error AlreadyListed();
    error PriceZero();
    error WrongPayment();
    error ListingStale();
    error CannotBuyOwn();
    error OfferTooLow();
    error NoOffer();
    error NotBidder();
    error OfferExpired();
    error BadExpiry();
    error FeeTooHigh();
    error ZeroAddress();
    error Paused();
    error NothingToWithdraw();
    error TransferFailed();
    error Reentrant();

    modifier onlyOwner() {
        if (msg.sender != owner) revert NotOwner();
        _;
    }

    modifier nonReentrant() {
        if (_locked != 1) revert Reentrant();
        _locked = 2;
        _;
        _locked = 1;
    }

    modifier whenNotPaused() {
        if (paused) revert Paused();
        _;
    }

    constructor(address nftCollection, address feeRecipient_, uint96 feeBps_) {
        if (nftCollection == address(0) || feeRecipient_ == address(0)) revert ZeroAddress();
        if (feeBps_ > MAX_FEE_BPS) revert FeeTooHigh();
        nft = IERC721Minimal(nftCollection);
        owner = msg.sender;
        feeRecipient = feeRecipient_;
        feeBps = feeBps_;
    }

    // ---------------------------------------------------------------- listings

    function list(uint256 tokenId, uint128 price) external whenNotPaused {
        if (price == 0) revert PriceZero();
        _requireTokenOwnerAndApproval(tokenId);
        Listing storage l = _listings[tokenId];
        if (l.seller == msg.sender) revert AlreadyListed();
        _listings[tokenId] = Listing({seller: msg.sender, price: price, listedAt: uint64(block.timestamp)});
        emit Listed(tokenId, msg.sender, price);
    }

    function updateListing(uint256 tokenId, uint128 price) external whenNotPaused {
        if (price == 0) revert PriceZero();
        Listing storage l = _listings[tokenId];
        if (l.seller == address(0)) revert NotListed();
        if (l.seller != msg.sender) revert NotSeller();
        _requireTokenOwnerAndApproval(tokenId);
        l.price = price;
        emit ListingUpdated(tokenId, msg.sender, price);
    }

    /// @notice The seller can cancel any time. Anyone can clear a listing that is stale
    ///         (seller no longer owns the token, or approval was revoked).
    function cancelListing(uint256 tokenId) external {
        Listing memory l = _listings[tokenId];
        if (l.seller == address(0)) revert NotListed();
        if (l.seller != msg.sender && _isListingValid(tokenId, l)) revert NotSeller();
        delete _listings[tokenId];
        emit ListingCancelled(tokenId, l.seller);
    }

    function buy(uint256 tokenId) external payable nonReentrant whenNotPaused {
        Listing memory l = _listings[tokenId];
        if (l.seller == address(0)) revert NotListed();
        if (msg.value != l.price) revert WrongPayment();
        if (msg.sender == l.seller) revert CannotBuyOwn();
        if (!_isListingValid(tokenId, l)) revert ListingStale();

        delete _listings[tokenId];
        nft.transferFrom(l.seller, msg.sender, tokenId);

        uint256 fee = (uint256(l.price) * feeBps) / 10000;
        _payOrCredit(l.seller, uint256(l.price) - fee);
        if (fee > 0) _payOrCredit(feeRecipient, fee);

        // If the buyer had an escrowed offer on this token, refund it.
        Offer memory o = _offers[tokenId];
        if (o.bidder == msg.sender) {
            delete _offers[tokenId];
            _payOrCredit(o.bidder, o.amount);
        }
        emit Sold(tokenId, l.seller, msg.sender, l.price, fee);
    }

    // ---------------------------------------------------------------- offers (OKB escrow)

    /// @notice Escrow an OKB offer on a token. A new offer by the same bidder replaces the old one.
    ///         Another bidder must beat the current offer; the previous bidder is credited a refund.
    function makeOffer(uint256 tokenId, uint64 expiresAt) external payable nonReentrant whenNotPaused {
        if (msg.value == 0) revert OfferTooLow();
        if (expiresAt != 0 && expiresAt <= block.timestamp) revert BadExpiry();
        address tokenOwner = nft.ownerOf(tokenId);
        if (tokenOwner == msg.sender) revert CannotBuyOwn();

        Offer memory prev = _offers[tokenId];
        bool prevActive = prev.bidder != address(0) && (prev.expiresAt == 0 || prev.expiresAt > block.timestamp);
        if (prevActive && prev.bidder != msg.sender && msg.value <= prev.amount) revert OfferTooLow();
        if (prev.bidder == msg.sender && msg.value <= prev.amount) revert OfferTooLow();

        _offers[tokenId] = Offer({bidder: msg.sender, amount: uint128(msg.value), expiresAt: expiresAt});
        if (prev.bidder != address(0)) _payOrCredit(prev.bidder, prev.amount);
        emit OfferMade(tokenId, msg.sender, msg.value, expiresAt);
    }

    function cancelOffer(uint256 tokenId) external nonReentrant {
        Offer memory o = _offers[tokenId];
        if (o.bidder == address(0)) revert NoOffer();
        if (o.bidder != msg.sender) revert NotBidder();
        delete _offers[tokenId];
        _payOrCredit(o.bidder, o.amount);
        emit OfferCancelled(tokenId, o.bidder, o.amount);
    }

    /// @notice Token owner accepts the escrowed offer. Works even while paused, so bidders' funds are never stuck.
    function acceptOffer(uint256 tokenId) external nonReentrant {
        Offer memory o = _offers[tokenId];
        if (o.bidder == address(0)) revert NoOffer();
        if (o.expiresAt != 0 && o.expiresAt <= block.timestamp) revert OfferExpired();
        _requireTokenOwnerAndApproval(tokenId);

        delete _offers[tokenId];
        Listing memory l = _listings[tokenId];
        if (l.seller != address(0)) {
            delete _listings[tokenId];
            emit ListingCancelled(tokenId, l.seller);
        }
        nft.transferFrom(msg.sender, o.bidder, tokenId);

        uint256 fee = (uint256(o.amount) * feeBps) / 10000;
        _payOrCredit(msg.sender, uint256(o.amount) - fee);
        if (fee > 0) _payOrCredit(feeRecipient, fee);
        emit OfferAccepted(tokenId, msg.sender, o.bidder, o.amount, fee);
    }

    /// @notice Anyone can refund an expired offer to its bidder.
    function refundExpiredOffer(uint256 tokenId) external nonReentrant {
        Offer memory o = _offers[tokenId];
        if (o.bidder == address(0)) revert NoOffer();
        if (o.expiresAt == 0 || o.expiresAt > block.timestamp) revert BadExpiry();
        delete _offers[tokenId];
        _payOrCredit(o.bidder, o.amount);
        emit OfferCancelled(tokenId, o.bidder, o.amount);
    }

    /// @notice Withdraw refunds/proceeds that could not be pushed (e.g. a contract recipient that rejected OKB).
    function withdraw() external nonReentrant {
        uint256 amount = pendingWithdrawals[msg.sender];
        if (amount == 0) revert NothingToWithdraw();
        pendingWithdrawals[msg.sender] = 0;
        (bool ok, ) = msg.sender.call{value: amount}("");
        if (!ok) revert TransferFailed();
        emit Withdrawn(msg.sender, amount);
    }

    // ---------------------------------------------------------------- views

    function getListing(uint256 tokenId)
        external
        view
        returns (address seller, uint256 price, uint64 listedAt, bool valid)
    {
        Listing memory l = _listings[tokenId];
        return (l.seller, l.price, l.listedAt, l.seller != address(0) && _isListingValid(tokenId, l));
    }

    function getOffer(uint256 tokenId)
        external
        view
        returns (address bidder, uint256 amount, uint64 expiresAt, bool active)
    {
        Offer memory o = _offers[tokenId];
        return (o.bidder, o.amount, o.expiresAt, o.bidder != address(0) && (o.expiresAt == 0 || o.expiresAt > block.timestamp));
    }

    // ---------------------------------------------------------------- admin

    function setFee(uint96 feeBps_, address feeRecipient_) external onlyOwner {
        if (feeBps_ > MAX_FEE_BPS) revert FeeTooHigh();
        if (feeRecipient_ == address(0)) revert ZeroAddress();
        feeBps = feeBps_;
        feeRecipient = feeRecipient_;
        emit FeeChanged(feeBps_, feeRecipient_);
    }

    /// @notice Pause stops new listings, buys and offers. Cancel listing, cancel/refund offers,
    ///         accept offers and withdrawals still work.
    function setPaused(bool paused_) external onlyOwner {
        paused = paused_;
        emit PausedSet(paused_);
    }

    function transferOwnership(address newOwner) external onlyOwner {
        if (newOwner == address(0)) revert ZeroAddress();
        emit OwnershipTransferred(owner, newOwner);
        owner = newOwner;
    }

    // ---------------------------------------------------------------- internal

    function _requireTokenOwnerAndApproval(uint256 tokenId) internal view {
        if (nft.ownerOf(tokenId) != msg.sender) revert NotTokenOwner();
        if (nft.getApproved(tokenId) != address(this) && !nft.isApprovedForAll(msg.sender, address(this))) {
            revert NotApproved();
        }
    }

    function _isListingValid(uint256 tokenId, Listing memory l) internal view returns (bool) {
        try nft.ownerOf(tokenId) returns (address currentOwner) {
            if (currentOwner != l.seller) return false;
        } catch {
            return false;
        }
        return nft.getApproved(tokenId) == address(this) || nft.isApprovedForAll(l.seller, address(this));
    }

    function _payOrCredit(address to, uint256 amount) internal {
        if (amount == 0) return;
        (bool ok, ) = to.call{value: amount}("");
        if (!ok) pendingWithdrawals[to] += amount;
    }
}
