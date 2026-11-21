// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {ERC721} from "@openzeppelin/contracts/token/ERC721/ERC721.sol";
import {Base64} from "@openzeppelin/contracts/utils/Base64.sol";
import {Strings} from "@openzeppelin/contracts/utils/Strings.sol";
import {SafeCast} from "@openzeppelin/contracts/utils/math/SafeCast.sol";

// =================================================================================================
// ★ 1INCH TOUCHPOINT 4/6 · THE POSITION NFT IS THE SWAP OUTPUT
//   SwapVM needs a positive token output; a prediction position is not a fungible token.
//   ERC-20  transferFrom(address,address,uint256)  → selector 0x23b872dd
//   ERC-721 transferFrom(address,address,uint256)  → selector 0x23b872dd   (identical)
//   So when Aqua "transfers amount X of token positions" it calls transferFrom(engine, taker, X),
//   and because X is the NFT ID (touchpoint 3b), it moves exactly that NFT.
//   Plain transferFrom: no ERC-721 receiver callback runs, so no reentrancy surface.
// =================================================================================================
/// @notice One ERC-721 per purchased LOPMM position, carrying the full immutable record onchain.
/// @dev Minted only by the bound engine. The SwapVM output leg moves it with the ERC-20-shaped
/// `transferFrom(maker, taker, positionId)` call, which shares the ERC-721 selector.
contract VertigoPositions is ERC721 {
    using Strings for uint256;
    using SafeCast for uint256;

    struct Position {
        uint16 mask;
        uint8 side;
        bool claimed;
        uint64 stateVersion;
        uint64 createdAt;
        uint128 premiumUsdc;
        uint128 feeUsdc;
        uint128 maxPayoutUsdc;
        uint128 claimedUsdc;
        uint256 requestedWad;
        uint256[] payoutsWad;
    }

    error Unauthorized();
    error AlreadyInitialized();
    error UnknownPosition();

    event PositionRecorded(
        uint256 indexed positionId,
        uint16 mask,
        uint8 side,
        uint64 stateVersion,
        uint256 requestedWad,
        uint256[] payoutsWad
    );
    event PositionClaimed(uint256 indexed positionId, uint256 amountUsdc);
    event PositionSold(uint256 indexed positionId, uint64 stateVersion, uint256 refundUsdc);

    /// @notice A position sold back to its engine before resolution.
    struct Sale {
        uint64 stateVersion;
        uint64 soldAt;
        uint128 refundUsdc;
    }

    // Set once by initialize(). Every positions contract is a BeaconProxy of one upgradeable
    // implementation: storage is append-only after the inherited ERC721 layout.
    address public engine;
    uint256 public nextId;
    string private tokenName;
    string private tokenSymbol;
    mapping(uint256 => Position) private records;
    /// @notice Sale record by position ID; stateVersion is the engine version the sale replaced.
    mapping(uint256 => Sale) public sales;

    /// @dev Locks the implementation (non-zero nextId); proxies are initialized by the factory.
    constructor() ERC721("", "") {
        nextId = 1;
    }

    modifier onlyEngine() {
        if (msg.sender != engine) revert Unauthorized();
        _;
    }

    function initialize(address engine_, string calldata name_, string calldata symbol_) external {
        if (nextId != 0) revert AlreadyInitialized();
        if (engine_ == address(0)) revert Unauthorized();
        engine = engine_;
        nextId = 1;
        tokenName = name_;
        tokenSymbol = symbol_;
    }

    function name() public view override returns (string memory) {
        return tokenName;
    }

    function symbol() public view override returns (string memory) {
        return tokenSymbol;
    }

    function mint(address to, Position memory record)
        external
        onlyEngine
        returns (uint256 positionId)
    {
        positionId = nextId++;
        record.claimed = false;
        record.claimedUsdc = 0;
        records[positionId] = record;
        _mint(to, positionId);
        emit PositionRecorded(
            positionId,
            record.mask,
            record.side,
            record.stateVersion,
            record.requestedWad,
            record.payoutsWad
        );
    }

    function markClaimed(uint256 positionId, uint256 amountUsdc) external onlyEngine {
        Position storage record = records[positionId];
        record.claimed = true;
        record.claimedUsdc = amountUsdc.toUint128();
        emit PositionClaimed(positionId, amountUsdc);
    }

    /// @notice Closes a position sold back before resolution; it can no longer be claimed.
    function markSold(uint256 positionId, uint256 refundUsdc, uint64 stateVersion)
        external
        onlyEngine
    {
        Position storage record = records[positionId];
        record.claimed = true;
        record.claimedUsdc = refundUsdc.toUint128();
        sales[positionId] = Sale(stateVersion, uint64(block.timestamp), refundUsdc.toUint128());
        emit PositionSold(positionId, stateVersion, refundUsdc);
    }

    function position(uint256 positionId) external view returns (Position memory) {
        _requireOwned(positionId);
        return records[positionId];
    }

    /// @notice Event IDs in ascending order; the first ID is the most significant pattern bit.
    function legs(uint256 positionId) public view returns (uint8[] memory ids) {
        _requireOwned(positionId);
        uint16 mask = records[positionId].mask;
        uint256 n;
        for (uint16 m = mask; m != 0; m &= m - 1) {
            n++;
        }
        ids = new uint8[](n);
        uint256 index;
        for (uint8 bit; bit < 16; bit++) {
            if (mask & (uint16(1) << bit) != 0) ids[index++] = bit;
        }
    }

    function tokenURI(uint256 positionId) public view override returns (string memory) {
        uint8[] memory ids = legs(positionId);
        Position storage record = records[positionId];
        string memory json = string.concat(
            '{"name":"Vertigo position #',
            positionId.toString(),
            '","description":"LOPMM subset-claim portfolio. Partial matches can pay; see payouts.",',
            '"engine":"',
            Strings.toHexString(engine),
            '","events":[',
            _eventList(ids),
            '],"side":"',
            _label(record.side, ids.length),
            '","stateVersion":',
            uint256(record.stateVersion).toString(),
            ',"paidUsdc":"',
            _usdc(uint256(record.premiumUsdc) + record.feeUsdc),
            '","feeUsdc":"',
            _usdc(record.feeUsdc),
            '","maxPayoutUsdc":"',
            _usdc(record.maxPayoutUsdc),
            '","claimed":',
            record.claimed ? "true" : "false",
            ',"payouts":[',
            _payouts(record.payoutsWad, ids.length),
            "]}"
        );
        return string.concat("data:application/json;base64,", Base64.encode(bytes(json)));
    }

    function _eventList(uint8[] memory ids) private pure returns (string memory out) {
        for (uint256 i; i < ids.length; i++) {
            out = string.concat(out, i == 0 ? "" : ",", uint256(ids[i]).toString());
        }
    }

    function _payouts(uint256[] storage payoutsWad, uint256 n)
        private
        view
        returns (string memory out)
    {
        for (uint256 p; p < payoutsWad.length; p++) {
            out = string.concat(
                out,
                p == 0 ? "" : ",",
                '{"scenario":"',
                _label(p, n),
                '","payoutUsdc":"',
                _usdc(payoutsWad[p] / 1e12),
                '"}'
            );
        }
    }

    /// @dev Y/N per leg, lowest event ID first.
    function _label(uint256 pattern, uint256 n) private pure returns (string memory) {
        bytes memory out = new bytes(n);
        for (uint256 i; i < n; i++) {
            out[i] = (pattern >> (n - 1 - i)) & 1 == 1 ? bytes1("Y") : bytes1("N");
        }
        return string(out);
    }

    function _usdc(uint256 raw) private pure returns (string memory) {
        bytes memory fraction = bytes((raw % 1e6).toString());
        bytes memory padded = new bytes(6);
        for (uint256 i; i < 6; i++) {
            padded[i] = i < 6 - fraction.length ? bytes1("0") : fraction[i - (6 - fraction.length)];
        }
        return string.concat((raw / 1e6).toString(), ".", string(padded));
    }
}
