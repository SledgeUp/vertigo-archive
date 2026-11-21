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
import {LopmmEngineLens} from "../lopmm/LopmmEngineLens.sol";
import {VertigoPositions} from "./VertigoPositions.sol";
import {CapacityGate} from "../identity/CapacityGate.sol";

/// @notice Stateful LOPMM engine: authoritative books, protected collateral and claims.
/// @dev The engine is the Aqua maker and the SwapVM Extruction target of its single shipped
/// strategy. A trade is one exact-out swap on the stock AquaSwapVMRouter: tokenIn is collateral,
/// tokenOut is VertigoPositions and amountOut is the position ID minted during the swap. The
/// router enforces deadline and the fee-inclusive payment cap (exact-out maxIn threshold); the
/// engine enforces state version, event lifecycle, reserves and the shared CapacityGate
/// allowance. Any later failure reverts all. A single-event position can be sold back while its
/// event is open: on Aqua as an exact-in swap of the position for collateral, or through the
/// Uniswap hook; the refund comes from `lens` and releases the position's reserve.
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
        address resolver;
    }

    struct EventSpec {
        uint8 eventId;
        bytes32 criteriaHash;
        uint64 closesAt;
        address resolver;
    }

    struct InitParams {
        IAqua aqua;
        address router;
        IERC20 collateral;
        VertigoPositions positions;
        CapacityGate gate;
        address owner;
        Pricing.Config config;
    }

    error Unauthorized();
    error AlreadyInitialized();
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
    error VenueDisabled();
    error NotSellable(uint256 positionId);

    event Initialized(address indexed owner, address positions, bytes32 strategyHash);
    event EventDefined(
        uint8 indexed eventId, bytes32 criteriaHash, uint64 closesAt, address resolver
    );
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
    event VenueChanged(uint8 mode, address hook);
    event TargetRuleChanged(bool graded, uint64 fromVersion);
    event PositionSold(
        uint256 indexed positionId,
        address indexed seller,
        uint64 stateVersion,
        uint256 refundUsdc,
        uint256 feeUsdc
    );

    // Set once by initialize(). Every engine is a BeaconProxy of one upgradeable implementation:
    // storage is append-only, never reorder or remove variables below.
    IAqua public aqua;
    address public router;
    IERC20 public collateral;
    VertigoPositions public positions;
    CapacityGate public gate;
    address public owner;
    uint8 public eventCount;
    uint128 public liquidityWad;
    uint16 public feeBps;
    uint64 public floorWad;
    bool private initialized;

    uint64 public stateVersion;
    bytes32 public strategyHash;
    /// @notice Sum of conservative maximum payouts over unclaimed positions.
    uint256 public reservedUsdc;

    mapping(uint8 => EventInfo) private events;
    mapping(uint16 => uint128[8]) private books;

    /// @notice Trading venue: 0 = 1inch Aqua/SwapVM only, 1 = Uniswap v4 only, 2 = both.
    uint8 public venueMode;
    /// @notice The Uniswap v4 hook allowed to call tradeFromHook.
    address public uniswapHook;
    /// @notice True once the owner switched multi-event orders to the graded target rule, where
    /// payouts rise in equal steps with the number of correct legs. Positions bought before keep
    /// their stored payouts; gradedFromVersion is the first stateVersion priced with the new rule.
    bool public gradedTargets;
    uint64 public gradedFromVersion;

    /// @notice Pure sell pricing and preview encoding, fixed per implementation.
    LopmmEngineLens public immutable lens;

    /// @dev Locks the implementation; proxies are initialized by the factory.
    constructor(LopmmEngineLens lens_) {
        initialized = true;
        lens = lens_;
    }

    /// @notice One-time setup: settings, initial events and the shipped Aqua strategy.
    function initialize(InitParams calldata p, EventSpec[] calldata initialEvents) external {
        if (initialized) revert AlreadyInitialized();
        initialized = true;
        if (
            address(p.aqua).code.length == 0 || p.router.code.length == 0
                || address(p.collateral).code.length == 0 || address(p.positions).code.length == 0
                || address(p.gate).code.length == 0 || p.owner == address(0)
                || p.config.eventCount == 0 || p.config.eventCount > 8
        ) revert InvalidConfiguration();
        // Rejects out-of-domain liquidity, fee and floor using the pricing library's own checks.
        lens.quote(p.config, 1, _emptyBooks(1));
        aqua = p.aqua;
        router = p.router;
        collateral = p.collateral;
        positions = p.positions;
        gate = p.gate;
        owner = p.owner;
        eventCount = p.config.eventCount;
        liquidityWad = p.config.liquidityWad;
        feeBps = p.config.feeBps;
        floorWad = p.config.floorWad;
        for (uint256 i; i < initialEvents.length; i++) {
            EventSpec calldata e = initialEvents[i];
            _define(e.eventId, e.criteriaHash, e.closesAt, e.resolver);
        }
        // =========================================================================================
        // ★ 1INCH TOUCHPOINT 1/6 · SHIP THE STRATEGY TO AQUA (once, when the factory creates a squad)
        //   - The engine becomes an Aqua maker for two tokens: vTEST collateral and position NFTs.
        //   - Aqua may move POSITIONS only. Collateral is never approved to Aqua, so the strategy
        //     can only release positions minted to this engine during a swap (sells use a
        //     just-in-time approval, see touchpoint 5).
        //   - Positions get a virtual balance of uint248.max: NFTs are minted on demand, not stocked.
        //   - The returned strategyHash pins every later swap to exactly this strategy.
        // =========================================================================================
        p.positions.setApprovalForAll(address(p.aqua), true);
        address[] memory tokens = new address[](2);
        tokens[0] = address(p.collateral);
        tokens[1] = address(p.positions);
        uint256[] memory amounts = new uint256[](2);
        amounts[1] = type(uint248).max;
        strategyHash = p.aqua.ship(p.router, abi.encode(order()), tokens, amounts);
        emit Initialized(p.owner, address(p.positions), strategyHash);
    }

    // ---------------------------------------------------------------- strategy

    // =============================================================================================
    // ★ 1INCH TOUCHPOINT 2/6 · THE SWAPVM PROGRAM (read by Aqua at ship time and by the client)
    //   One instruction: Extruction (opcode 0x20) + 20-byte argument (0x14) = this engine's
    //   address. SwapVM therefore calls back into extruction() below for every quote and swap.
    //   useAquaInsteadOfSignature: the Aqua shipment authorises the order, so nobody signs orders.
    // =============================================================================================
    /// @notice The single Aqua strategy: an Extruction call into this engine.
    function order() public view returns (ISwapVM.Order memory) {
        MakerTraitsLib.Args memory args;
        args.maker = address(this);
        args.useAquaInsteadOfSignature = true;
        args.program = abi.encodePacked(EXTRUCTION_OPCODE, bytes1(0x14), address(this));
        return MakerTraitsLib.build(args);
    }

    // ---------------------------------------------------------------- events

    /// @notice Criteria, close time and resolver are frozen at definition, before any trade.
    function defineEvent(uint8 eventId, bytes32 criteriaHash, uint64 closesAt, address resolver)
        external
    {
        if (msg.sender != owner) revert Unauthorized();
        _define(eventId, criteriaHash, closesAt, resolver);
    }

    /// @notice Final and irreversible; only the event's resolver. Outcome 0 No, 1 Yes, 2 Void.
    function resolve(uint8 eventId, uint8 outcome) external {
        EventInfo storage info = events[eventId];
        if (msg.sender != info.resolver || info.resolver == address(0)) revert Unauthorized();
        if (info.resolved || block.timestamp < info.closesAt || outcome > VOID) {
            revert InvalidEvent(eventId);
        }
        info.resolved = true;
        info.outcome = outcome;
        emit EventResolved(eventId, outcome);
    }

    /// @notice Admin override for demo control: ends trading now and posts the final outcome.
    /// @dev Owner only. Final results stay immutable; positions, books and funds are untouched.
    function closeAndResolve(uint8 eventId, uint8 outcome) external {
        if (msg.sender != owner) revert Unauthorized();
        EventInfo storage info = events[eventId];
        if (info.criteriaHash == 0 || info.resolved || outcome > VOID) {
            revert InvalidEvent(eventId);
        }
        if (block.timestamp < info.closesAt) info.closesAt = uint64(block.timestamp);
        info.resolved = true;
        info.outcome = outcome;
        emit EventResolved(eventId, outcome);
    }

    function _define(uint8 eventId, bytes32 criteriaHash, uint64 closesAt, address resolver)
        private
    {
        if (
            eventId >= eventCount || criteriaHash == 0 || closesAt <= block.timestamp
                || resolver == address(0) || events[eventId].criteriaHash != 0
        ) revert InvalidEvent(eventId);
        events[eventId] = EventInfo(criteriaHash, closesAt, false, 0, resolver);
        emit EventDefined(eventId, criteriaHash, closesAt, resolver);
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
        return lens.quote(config(), mask, selectedBooks(mask));
    }

    /// @notice Feasible requested-probability interval for one side of a selection.
    function bounds(uint16 mask, uint8 side) external view returns (Pricing.Bounds memory) {
        return lens.bounds(quote(mask), side, floorWad, gradedTargets);
    }

    /// @notice One-time, owner-only switch to the graded target rule for new orders.
    function enableGradedTargets() external {
        if (msg.sender != owner) revert Unauthorized();
        if (gradedTargets) revert InvalidConfiguration();
        gradedTargets = true;
        gradedFromVersion = stateVersion;
        emit TargetRuleChanged(true, stateVersion);
    }

    // ★ LOPMM PRICING · public quote for clients: same lens call as a trade, never writes. The
    // returned stateVersion is what an order must carry (stale → StaleState revert in _trade).
    // The engine forwards the lens's ABI-encoded return data in assembly, so it never links the
    // large Preview encoder (this is what keeps the engine under the EIP-170 size limit).
    /// @notice Read-only preview against authoritative state, with the version to bind.
    function previewOrder(uint16 mask, uint8 side, uint256 requestedWad)
        external
        view
        returns (Pricing.Preview memory, uint64, uint256)
    {
        // The lens encodes the return data; forwarding it keeps the encoder out of this contract.
        (bool ok, bytes memory data) = address(lens)
            .staticcall(
                abi.encodeCall(
                    LopmmEngineLens.previewOrder,
                    (
                        config(),
                        mask,
                        selectedBooks(mask),
                        side,
                        requestedWad,
                        stateVersion,
                        positions.nextId(),
                        gradedTargets
                    )
                )
            );
        assembly ("memory-safe") {
            if iszero(ok) { revert(add(data, 0x20), mload(data)) }
            return(add(data, 0x20), mload(data))
        }
    }

    /// @notice Selects the trading venue. Mode 0 = 1inch only, 1 = Uniswap v4 only, 2 = both.
    function setVenue(uint8 mode, address hook) external {
        if (msg.sender != owner) revert Unauthorized();
        if (mode > 2 || (mode != 0 && hook.code.length == 0)) revert InvalidConfiguration();
        venueMode = mode;
        uniswapHook = hook;
        emit VenueChanged(mode, hook);
    }

    // =============================================================================================
    // ★ 1INCH TOUCHPOINT 3/6 · EXTRUCTION: WHERE EVERY 1INCH TRADE IS PRICED
    //   Called by the AquaSwapVMRouter while it runs the program (touchpoint 2), on every quote
    //   (isStaticContext = true, nothing is written) and every swap (same code, committed).
    //   Guards: only our router, 1inch venue enabled for this squad, exact shipped strategy.
    //   Returns updated swap registers: SwapVM then moves the tokens through Aqua.
    // =============================================================================================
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
        if (venueMode == 1) revert VenueDisabled();
        if (strategyHash == 0 || query.orderHash != strategyHash || query.maker != address(this)) {
            revert InvalidStrategy();
        }
        updated = swap;
        // ★ 3a · SELL = EXACT-IN SWAP: position NFT in (amountIn = its ID), vTEST out.
        // takerData carries the expected state version (stale quote → revert). _sell prices the
        // exact LMSR inverse and sets amountOut = refund. Aqua pushes the position in and pulls
        // the refund out.
        if (
            query.isExactIn && query.tokenIn == address(positions)
                && query.tokenOut == address(collateral)
        ) {
            if (takerData.length < 8) revert InvalidOrderArgs();
            uint64 expected = uint64(bytes8(takerData[0:8]));
            if (expected != stateVersion) revert StaleState(expected, stateVersion);
            updated.amountOut = _sell(query.taker, swap.amountIn, 0, !isStaticContext, address(0));
            return (nextPC, 8, updated);
        }
        if (
            query.isExactIn || query.tokenIn != address(collateral)
                || query.tokenOut != address(positions)
        ) revert InvalidSwap();
        // ★ 3b · BUY = EXACT-OUT SWAP: vTEST in, position NFT out.
        // THE TRICK: amountOut is not a quantity, it is the ID of the NFT about to be minted.
        // Requiring amountOut == nextId means the trader receives exactly this new NFT and nothing
        // else can ever be pulled from the engine.
        uint256 positionId = positions.nextId();
        if (swap.amountOut != positionId) revert WrongPositionId(positionId, swap.amountOut);
        // _trade: decode the bet from takerData, price it with LOPMM (lens), check the reserve and
        // the World ID allowance, mint the NFT to this engine. amountIn = fee-inclusive payment.
        // Aqua pushes the payment after this call, so the reserve check counts it as incoming.
        (uint256 consumed, uint256 payment) =
            _trade(query.taker, takerData, !isStaticContext, false, address(this), 0);
        updated.amountIn = payment;
        return (nextPC, consumed, updated);
    }

    /// @notice Uniswap v4 entry point. The hook has already moved `payment` collateral into this
    /// engine from the PoolManager; the position NFT is minted straight to the taker.
    function tradeFromHook(address taker, bytes calldata takerData, uint256 payment)
        external
        returns (uint256 positionId)
    {
        if (msg.sender != uniswapHook || uniswapHook == address(0)) revert Unauthorized();
        if (venueMode == 0) revert VenueDisabled();
        positionId = positions.nextId();
        _trade(taker, takerData, true, true, taker, payment);
    }

    /// @notice Uniswap v4 sell entry point. The seller has approved this engine for the position;
    /// the refund, which must equal `refund` exactly, is paid to `to` (the PoolManager).
    function sellFromHook(address seller, uint256 positionId, uint256 refund, address to) external {
        if (msg.sender != uniswapHook || uniswapHook == address(0)) revert Unauthorized();
        if (venueMode == 0) revert VenueDisabled();
        positions.transferFrom(seller, address(this), positionId);
        _sell(seller, positionId, refund, true, to);
    }

    /// @dev Shared sell core: the holder's open single-event position is priced by the lens,
    /// its shares leave the book, its reserve is released and it is marked sold. With `to` unset
    /// the refund is approved to Aqua for the pull that follows the Extruction.
    function _sell(
        address seller,
        uint256 positionId,
        uint256 expectedRefund,
        bool commit,
        address to
    ) private returns (uint256 refund) {
        VertigoPositions.Position memory r = positions.position(positionId);
        if (
            (positions.ownerOf(positionId) != seller && to == address(0)) || r.claimed
                || r.mask & (r.mask - 1) != 0
        ) revert NotSellable(positionId);
        _requireOpen(r.mask);
        uint128[] memory book = selectedBooks(r.mask)[0];
        uint256 fee;
        // ★ LOPMM PRICING 2/2 → lens.previewSell (exact LMSR inverse of the purchase).
        (refund, fee, book) = lens.previewSell(config(), book, r.payoutsWad);
        if (expectedRefund != 0 && refund != expectedRefund) revert InvalidSwap();
        if (!commit) return refund;
        uint64 version = stateVersion;
        stateVersion = version + 1;
        books[r.mask][0] = book[0];
        books[r.mask][1] = book[1];
        emit BlockUpdated(r.mask, version + 1);
        reservedUsdc -= r.maxPayoutUsdc;
        positions.markSold(positionId, refund, version);
        // ★ 1INCH TOUCHPOINT 5/6 · JUST-IN-TIME APPROVAL (1inch sells only, to == address(0))
        // Approve Aqua for exactly the refund; the router's pull right after the Extruction uses
        // it up, so no standing allowance on the pool's collateral ever exists.
        if (to == address(0)) collateral.forceApprove(address(aqua), refund);
        else collateral.safeTransfer(to, refund);
        emit PositionSold(positionId, seller, version, refund, fee);
    }

    /// @dev Shared core of both venues: parse taker args, check state, price, reserve and the
    /// capacity voucher, then (when committing) consume the allowance and record the position.
    /// `prepaid` means the payment is already in this engine's balance; `expectedPayment`, when
    /// nonzero, must equal the fee-inclusive price exactly.
    function _trade(
        address taker,
        bytes calldata takerData,
        bool commit,
        bool prepaid,
        address recipient,
        uint256 expectedPayment
    ) private returns (uint256 consumed, uint256 payment) {
        if (takerData.length < ORDER_ARGS_LENGTH + 2) {
            revert InvalidOrderArgs();
        }
        uint16 mask = uint16(bytes2(takerData[0:2]));
        uint8 side = uint8(takerData[2]);
        uint64 expected = uint64(bytes8(takerData[3:11]));
        uint256 requested = uint256(bytes32(takerData[11:43]));
        consumed = ORDER_ARGS_LENGTH + 2 + uint16(bytes2(takerData[43:45]));
        if (takerData.length < consumed) revert InvalidOrderArgs();
        if (expected != stateVersion) revert StaleState(expected, stateVersion);
        _requireOpen(mask);

        // ★ LOPMM PRICING 1/2 → lens.previewOrder (full-trade). Then: exact payment check, and the
        // full-reserve rule: balance (+ incoming payment) must cover every open max payout.
        (Pricing.Preview memory p,,) = lens.previewOrder(
            config(), mask, selectedBooks(mask), side, requested, 0, 0, gradedTargets
        );
        if (p.status != Pricing.Status.Priced) revert NotPriced(p.status);
        payment = p.totalPaymentUsdc;
        if (expectedPayment != 0 && payment != expectedPayment) revert InvalidSwap();
        uint256 required = reservedUsdc + p.maximumPayoutUsdc;
        uint256 available = collateral.balanceOf(address(this)) + (prepaid ? 0 : payment);
        if (available < required) revert InsufficientReserve(available, required);

        bytes calldata auth = takerData[ORDER_ARGS_LENGTH + 2:consumed];
        if (commit) {
            gate.consume(taker, payment, auth);
            _commit(taker, recipient, mask, side, requested, p, required);
        } else {
            gate.check(address(this), taker, payment, auth);
        }
    }

    function _commit(
        address taker,
        address recipient,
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
            recipient,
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
        amount = lens.settle(record.payoutsWad, outcomes);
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
