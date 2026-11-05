// SPDX-License-Identifier: LicenseRef-Degensoft-SwapVM-1.1
pragma solidity 0.8.30;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {SafeCast} from "@openzeppelin/contracts/utils/math/SafeCast.sol";
import {IAqua} from "aqua/src/interfaces/IAqua.sol";
import {ISwapVM} from "swap-vm/src/interfaces/ISwapVM.sol";
import {SwapQuery, SwapRegisters} from "swap-vm/src/libs/VM.sol";
import {MakerTraitsLib} from "swap-vm/src/libs/MakerTraits.sol";

import {LopmmPricing as Pricing} from "../lopmm/LopmmPricing.sol";
import {EventMasks as Masks} from "../lopmm/EventMasks.sol";
import {VertigoPositions} from "./VertigoPositions.sol";
import {CapacityGate} from "../identity/CapacityGate.sol";

/// @notice Stateful LOPMM engine: authoritative books, protected collateral and claims.
/// @dev The engine is the Aqua maker and the SwapVM Extruction target of its single shipped
/// strategy. A trade is one exact-out swap on the stock AquaSwapVMRouter: tokenIn is collateral,
/// tokenOut is VertigoPositions and amountOut is the position ID minted during the swap. The
/// router enforces deadline and the fee-inclusive payment cap (exact-out maxIn threshold); the
/// engine enforces state version, event lifecycle, reserves and the shared CapacityGate
/// allowance. Any later failure reverts all.
/// Vertigo integration added 2026-11-05; upstream license retained for SwapVM-dependent code.
contract LopmmEngine {
    using SafeERC20 for IERC20;
    using SafeCast for uint256;

    uint8 internal constant OPEN = 0;
    uint8 internal constant CLOSED = 1;
    uint8 internal constant RESOLVED = 2;
    uint8 internal constant VOID = 2;
    /// @dev AquaOpcodes v1.0.2 index of Extruction._extruction.
    bytes1 internal constant EXTRUCTION_OPCODE = 0x20;
    /// @dev Packed taker args: mask (2) | side (1) | expected stateVersion (8) | requested WAD (32)
    /// | auth length (2) | auth = abi.encode(CapacityVoucher, signature).
    uint256 public constant ORDER_ARGS_LENGTH = 43;

    struct EventInfo {
        bytes32 criteriaHash;
        uint64 closesAt;
        bool resolved;
        uint8 outcome;
    }

    error Unauthorized();
    error AlreadyActivated();
    error InvalidConfiguration();
    error InvalidStrategy();
    error InvalidSwap();
    error InvalidOrderArgs();
    error StaleState(uint64 expected, uint64 actual);
    error WrongPositionId(uint256 expected, uint256 actual);
    error EventNotOpen(uint8 eventId);
    error InvalidEvent(uint8 eventId);
    error NotPriced(Pricing.Status status);
    error InsufficientReserve(uint256 available, uint256 required);
    error AlreadyClaimed(uint256 positionId);
    error Unresolved(uint8 eventId);

    event EventDefined(uint8 indexed eventId, bytes32 criteriaHash, uint64 closesAt);
    event EventResolved(uint8 indexed eventId, uint8 outcome);
    event BlockUpdated(uint16 indexed subset, uint64 stateVersion);
    event TradeExecuted(
        uint256 indexed positionId,
        address indexed taker,
        uint16 mask,
        uint8 side,
        uint64 stateVersion,
        uint256 premiumUsdc,
        uint256 feeUsdc,
        uint256 maxPayoutUsdc
    );
    event Claimed(uint256 indexed positionId, address indexed owner, uint256 amountUsdc);
    event ExcessWithdrawn(address indexed to, uint256 amountUsdc);

    IAqua public immutable aqua;
    address public immutable router;
    IERC20 public immutable collateral;
    VertigoPositions public immutable positions;
    CapacityGate public immutable gate;
    address public immutable owner;
    /// @notice Trusted test resolver until the CRE receiver and squad voting land.
    address public immutable resolver;

    uint8 public immutable eventCount;
    uint128 public immutable liquidityWad;
    uint16 public immutable feeBps;
    uint64 public immutable floorWad;

    uint64 public stateVersion;
    bytes32 public strategyHash;
    /// @notice Sum of conservative maximum payouts over unclaimed positions.
    uint256 public reservedUsdc;

    mapping(uint8 => EventInfo) private events;
    mapping(uint16 => uint128[8]) private books;

    constructor(
        IAqua aqua_,
        address router_,
        IERC20 collateral_,
        VertigoPositions positions_,
        CapacityGate gate_,
        address owner_,
        address resolver_,
        Pricing.Config memory config_
    ) {
        if (
            address(aqua_).code.length == 0 || router_.code.length == 0
                || address(collateral_).code.length == 0 || address(positions_).code.length == 0
                || address(gate_).code.length == 0 || owner_ == address(0)
                || resolver_ == address(0) || config_.eventCount == 0 || config_.eventCount > 8
        ) revert InvalidConfiguration();
        // Rejects out-of-domain liquidity, fee and floor using the pricing library's own checks.
        Pricing.quote(config_, 1, _emptyBooks(1));
        aqua = aqua_;
        router = router_;
        collateral = collateral_;
        positions = positions_;
        gate = gate_;
        owner = owner_;
        resolver = resolver_;
        eventCount = config_.eventCount;
        liquidityWad = config_.liquidityWad;
        feeBps = config_.feeBps;
        floorWad = config_.floorWad;
    }

    // ---------------------------------------------------------------- strategy

    /// @notice The single Aqua strategy: an Extruction call into this engine.
    function order() public view returns (ISwapVM.Order memory) {
        MakerTraitsLib.Args memory args;
        args.maker = address(this);
        args.useAquaInsteadOfSignature = true;
        args.program = abi.encodePacked(EXTRUCTION_OPCODE, bytes1(0x14), address(this));
        return MakerTraitsLib.build(args);
    }

    /// @notice Ships the strategy. Collateral is never approved to Aqua, so Aqua can only pull
    /// positions minted to this engine during a swap.
    function activate() external {
        if (msg.sender != owner) revert Unauthorized();
        if (strategyHash != 0) revert AlreadyActivated();
        positions.setApprovalForAll(address(aqua), true);
        address[] memory tokens = new address[](2);
        tokens[0] = address(collateral);
        tokens[1] = address(positions);
        uint256[] memory amounts = new uint256[](2);
        amounts[1] = type(uint248).max;
        strategyHash = aqua.ship(router, abi.encode(order()), tokens, amounts);
    }

    // ---------------------------------------------------------------- events

    function defineEvent(uint8 eventId, bytes32 criteriaHash, uint64 closesAt) external {
        if (msg.sender != owner) revert Unauthorized();
        if (
            eventId >= eventCount || criteriaHash == 0 || closesAt <= block.timestamp
                || events[eventId].criteriaHash != 0
        ) revert InvalidEvent(eventId);
        events[eventId] = EventInfo(criteriaHash, closesAt, false, 0);
        emit EventDefined(eventId, criteriaHash, closesAt);
    }

    /// @notice Final and irreversible. Outcome 0 No, 1 Yes, 2 Void.
    function resolve(uint8 eventId, uint8 outcome) external {
        if (msg.sender != resolver) revert Unauthorized();
        EventInfo storage info = events[eventId];
        if (
            info.criteriaHash == 0 || info.resolved || block.timestamp < info.closesAt
                || outcome > VOID
        ) revert InvalidEvent(eventId);
        info.resolved = true;
        info.outcome = outcome;
        emit EventResolved(eventId, outcome);
    }

    function eventInfo(uint8 eventId) external view returns (EventInfo memory info, uint8 state) {
        info = events[eventId];
        state = info.resolved ? RESOLVED : block.timestamp < info.closesAt ? OPEN : CLOSED;
    }

    // ---------------------------------------------------------------- trading

    function config() public view returns (Pricing.Config memory) {
        return Pricing.Config(eventCount, liquidityWad, feeBps, floorWad);
    }

    function selectedBooks(uint16 mask) public view returns (uint128[][] memory blocks) {
        uint16[] memory subsets = Masks.subsets(mask, eventCount);
        blocks = new uint128[][](subsets.length);
        for (uint256 k; k < subsets.length; k++) {
            uint128[8] storage stored = books[subsets[k]];
            blocks[k] = new uint128[](uint256(1) << Masks.count(subsets[k]));
            for (uint256 p; p < blocks[k].length; p++) {
                blocks[k][p] = stored[p];
            }
        }
    }

    /// @notice Current joint probabilities over the selected events' patterns (WAD).
    function quote(uint16 mask) public view returns (uint256[] memory) {
        return Pricing.quote(config(), mask, selectedBooks(mask));
    }

    /// @notice Feasible requested-probability interval for one side of a selection.
    function bounds(uint16 mask, uint8 side) external view returns (Pricing.Bounds memory) {
        return Pricing.bounds(quote(mask), side, floorWad);
    }

    /// @notice Read-only preview against authoritative state, with the version to bind.
    function previewOrder(uint16 mask, uint8 side, uint256 requestedWad)
        external
        view
        returns (Pricing.Preview memory preview, uint64 version, uint256 positionId)
    {
        preview = Pricing.previewOrder(config(), mask, selectedBooks(mask), side, requestedWad);
        version = stateVersion;
        positionId = positions.nextId();
    }

    /// @notice SwapVM Extruction entry point for both quote (static) and swap.
    function extruction(
        bool isStaticContext,
        uint256 nextPC,
        SwapQuery calldata query,
        SwapRegisters calldata swap,
        bytes calldata,
        bytes calldata takerData
    ) external returns (uint256, uint256, SwapRegisters memory updated) {
        if (msg.sender != router) revert Unauthorized();
        if (strategyHash == 0 || query.orderHash != strategyHash || query.maker != address(this)) {
            revert InvalidStrategy();
        }
        if (
            query.isExactIn || query.tokenIn != address(collateral)
                || query.tokenOut != address(positions)
        ) revert InvalidSwap();
        if (takerData.length < ORDER_ARGS_LENGTH + 2) revert InvalidOrderArgs();
        uint16 mask = uint16(bytes2(takerData[0:2]));
        uint8 side = uint8(takerData[2]);
        uint64 expected = uint64(bytes8(takerData[3:11]));
        uint256 requested = uint256(bytes32(takerData[11:43]));
        uint256 consumed = ORDER_ARGS_LENGTH + 2 + uint16(bytes2(takerData[43:45]));
        if (takerData.length < consumed) revert InvalidOrderArgs();
        if (expected != stateVersion) revert StaleState(expected, stateVersion);
        uint256 positionId = positions.nextId();
        if (swap.amountOut != positionId) revert WrongPositionId(positionId, swap.amountOut);
        _requireOpen(mask);

        Pricing.Preview memory p =
            Pricing.previewOrder(config(), mask, selectedBooks(mask), side, requested);
        if (p.status != Pricing.Status.Priced) revert NotPriced(p.status);
        uint256 required = reservedUsdc + p.maximumPayoutUsdc;
        uint256 available = collateral.balanceOf(address(this)) + p.totalPaymentUsdc;
        if (available < required) revert InsufficientReserve(available, required);

        bytes calldata auth = takerData[ORDER_ARGS_LENGTH + 2:consumed];
        updated = swap;
        updated.amountIn = p.totalPaymentUsdc;
        if (isStaticContext) {
            gate.check(address(this), query.taker, p.totalPaymentUsdc, auth);
        } else {
            gate.consume(query.taker, p.totalPaymentUsdc, auth);
            _commit(query.taker, mask, side, requested, p, required);
        }
        return (nextPC, consumed, updated);
    }

    function _commit(
        address taker,
        uint16 mask,
        uint8 side,
        uint256 requested,
        Pricing.Preview memory p,
        uint256 required
    ) private {
        uint64 version = stateVersion;
        uint64 nextVersion = version + 1;
        stateVersion = nextVersion;
        reservedUsdc = required;
        for (uint256 k; k < p.subsets.length; k++) {
            uint128[8] storage stored = books[p.subsets[k]];
            for (uint256 i; i < p.nextBlocksWad[k].length; i++) {
                stored[i] = p.nextBlocksWad[k][i];
            }
            emit BlockUpdated(p.subsets[k], nextVersion);
        }
        uint256 positionId = positions.mint(
            address(this),
            VertigoPositions.Position({
                mask: mask,
                side: side,
                claimed: false,
                stateVersion: version,
                createdAt: uint64(block.timestamp),
                premiumUsdc: p.premiumUsdc.toUint128(),
                feeUsdc: p.feeUsdc.toUint128(),
                maxPayoutUsdc: p.maximumPayoutUsdc.toUint128(),
                claimedUsdc: 0,
                requestedWad: requested,
                payoutsWad: p.payoutsWad
            })
        );
        emit TradeExecuted(
            positionId, taker, mask, side, version, p.premiumUsdc, p.feeUsdc, p.maximumPayoutUsdc
        );
    }

    // ---------------------------------------------------------------- claims

    /// @notice Pays the position holder from stored payouts once, after every leg resolves.
    function claim(uint256 positionId) external returns (uint256 amount) {
        address holder = positions.ownerOf(positionId);
        if (msg.sender != holder) revert Unauthorized();
        VertigoPositions.Position memory record = positions.position(positionId);
        if (record.claimed) revert AlreadyClaimed(positionId);
        uint8[] memory ids = positions.legs(positionId);
        uint8[] memory outcomes = new uint8[](ids.length);
        for (uint256 i; i < ids.length; i++) {
            EventInfo storage info = events[ids[i]];
            if (!info.resolved) revert Unresolved(ids[i]);
            outcomes[i] = info.outcome;
        }
        amount = Pricing.settle(record.payoutsWad, outcomes);
        reservedUsdc -= record.maxPayoutUsdc;
        positions.markClaimed(positionId, amount);
        if (amount != 0) collateral.safeTransfer(holder, amount);
        emit Claimed(positionId, holder, amount);
    }

    /// @notice Withdraw only collateral above outstanding conservative liabilities.
    function withdrawExcess(address to, uint256 amount) external {
        if (msg.sender != owner) revert Unauthorized();
        uint256 balance = collateral.balanceOf(address(this));
        if (balance < reservedUsdc + amount) {
            revert InsufficientReserve(balance, reservedUsdc + amount);
        }
        collateral.safeTransfer(to, amount);
        emit ExcessWithdrawn(to, amount);
    }

    // ---------------------------------------------------------------- internals

    function _requireOpen(uint16 mask) private view {
        for (uint8 id; id < eventCount; id++) {
            if (mask & (uint16(1) << id) == 0) continue;
            EventInfo storage info = events[id];
            if (info.criteriaHash == 0 || info.resolved || block.timestamp >= info.closesAt) {
                revert EventNotOpen(id);
            }
        }
    }

    function _emptyBooks(uint16 mask) private pure returns (uint128[][] memory blocks) {
        blocks = new uint128[][](1);
        blocks[0] = new uint128[](uint256(1) << Masks.count(mask));
    }
}
