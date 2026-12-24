// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

/// @dev Minimal ERC-721 for local tests only. Never deployed anywhere real.
contract MockERC721 {
    string public name = "Mock TapeCode";
    mapping(uint256 => address) private _owners;
    mapping(uint256 => address) private _tokenApprovals;
    mapping(address => mapping(address => bool)) private _operatorApprovals;

    function mint(address to, uint256 tokenId) external { _owners[tokenId] = to; }
    function ownerOf(uint256 tokenId) external view returns (address o) {
        o = _owners[tokenId];
        require(o != address(0), "none");
    }
    function approve(address to, uint256 tokenId) external {
        require(_owners[tokenId] == msg.sender, "not owner");
        _tokenApprovals[tokenId] = to;
    }
    function setApprovalForAll(address operator, bool approved) external { _operatorApprovals[msg.sender][operator] = approved; }
    function getApproved(uint256 tokenId) external view returns (address) { return _tokenApprovals[tokenId]; }
    function isApprovedForAll(address o, address op) external view returns (bool) { return _operatorApprovals[o][op]; }
    function transferFrom(address from, address to, uint256 tokenId) external {
        require(_owners[tokenId] == from, "wrong from");
        require(msg.sender == from || _tokenApprovals[tokenId] == msg.sender || _operatorApprovals[from][msg.sender], "not approved");
        _owners[tokenId] = to;
        delete _tokenApprovals[tokenId];
    }
}

/// @dev Recipient that rejects native coin, to test pull-payment fallback.
contract RejectETH {
    function buyFrom(address market, uint256 tokenId) external payable {
        (bool ok, ) = market.call{value: msg.value}(abi.encodeWithSignature("buy(uint256)", tokenId));
        require(ok, "buy failed");
    }
    function listOn(address market, address nft, uint256 tokenId, uint128 price) external {
        (bool a, ) = nft.call(abi.encodeWithSignature("setApprovalForAll(address,bool)", market, true));
        require(a, "approve failed");
        (bool ok, ) = market.call(abi.encodeWithSignature("list(uint256,uint128)", tokenId, price));
        require(ok, "list failed");
    }
    receive() external payable { revert("no eth"); }
}
