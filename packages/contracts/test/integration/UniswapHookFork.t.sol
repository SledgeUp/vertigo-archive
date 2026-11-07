// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {Test} from "forge-std/Test.sol";
import {stdJson} from "forge-std/StdJson.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {UpgradeableBeacon} from "@openzeppelin/contracts/proxy/beacon/UpgradeableBeacon.sol";
import {IPoolManager} from "@uniswap/v4-core/src/interfaces/IPoolManager.sol";
import {PoolKey} from "@uniswap/v4-core/src/types/PoolKey.sol";
import {PoolId, PoolIdLibrary} from "@uniswap/v4-core/src/types/PoolId.sol";
import {Currency} from "@uniswap/v4-core/src/types/Currency.sol";
import {StateLibrary} from "@uniswap/v4-core/src/libraries/StateLibrary.sol";
import {SwapQuery, SwapRegisters} from "swap-vm/src/libs/VM.sol";
import {ISwapVM} from "swap-vm/src/interfaces/ISwapVM.sol";
import {AquaSwapVMRouter} from "swap-vm/src/routers/AquaSwapVMRouter.sol";
import {TakerTraitsLib} from "swap-vm/src/libs/TakerTraits.sol";
import {LopmmEngine} from "../../src/engine/LopmmEngine.sol";
import {LopmmEngineLens} from "../../src/lopmm/LopmmEngineLens.sol";
import {VertigoPositions} from "../../src/engine/VertigoPositions.sol";
import {CapacityGate} from "../../src/identity/CapacityGate.sol";
import {LopmmPricing as Pricing} from "../../src/lopmm/LopmmPricing.sol";
import {
    VertigoUniswapHook,
    IVertigoEngine
} from "../../src/adapters/uniswap/VertigoUniswapHook.sol";

interface IUniversalRouter {
    function execute(bytes calldata commands, bytes[] calldata inputs, uint256 deadline)
        external
        payable;
}

interface IPermit2 {
    function approve(address token, address spender, uint160 amount, uint48 expiration) external;
}

/// @dev V4Router single-hop params as deployed in Universal Router 2.0 on Sepolia.
struct ExactInputSingleParams {
    PoolKey poolKey;
    bool zeroForOne;
    uint128 amountIn;
    uint128 amountOutMinimum;
    bytes hookData;
}

struct ExactOutputSingleParams {
    PoolKey poolKey;
    bool zeroForOne;
    uint128 amountOut;
    uint128 amountInMaximum;
    bytes hookData;
}

/// @notice Sepolia fork: the live engine (upgraded in-fork to the venue-aware implementation),
/// the live CapacityGate, and the official Uniswap v4 PoolManager + Universal Router.
/// Run with SEPOLIA_RPC set; skipped otherwise.
contract UniswapHookForkTest is Test {
    using stdJson for string;
    using PoolIdLibrary for PoolKey;
    using StateLibrary for IPoolManager;

    IPoolManager internal constant POOL_MANAGER =
        IPoolManager(0xE03A1074c86CFeDd5C142C4F04F1a1536e203543);
    address internal constant UNIVERSAL_ROUTER = 0x3A9D48AB9751398BbFa63ad67599Bb04e4BdF98b;
    IPermit2 internal constant PERMIT2 = IPermit2(0x000000000022D473030F116dDEE9F6B43aC78BA3);
    uint256 internal constant SIGNER_KEY = 0xA11CE5;
    bytes1 internal constant V4_SWAP = 0x10;
    uint8 internal constant SWAP_EXACT_IN_SINGLE = 0x06;
    uint8 internal constant SETTLE = 0x0b;
    uint8 internal constant SWAP_EXACT_OUT_SINGLE = 0x08;
    uint8 internal constant TAKE_ALL = 0x0f;

    LopmmEngine internal engine;
    VertigoPositions internal positions;
    CapacityGate internal gate;
    IERC20 internal usdc;
    VertigoUniswapHook internal hook;
    PoolKey internal key;
    address internal trader = makeAddr("trader");
    uint8 internal openEvent;

    function setUp() public {
        string memory rpc = vm.envOr("SEPOLIA_RPC", string(""));
        if (bytes(rpc).length == 0) vm.skip(true);
        vm.createSelectFork(rpc);
        string memory json = vm.readFile("../../deployments/11155111.json");
        engine = LopmmEngine(json.readAddress(".squadEngine"));
        positions = engine.positions();
        gate = engine.gate();
        usdc = engine.collateral();

        UpgradeableBeacon beacon = UpgradeableBeacon(json.readAddress(".engineBeacon"));
        address implementation = address(new LopmmEngine(new LopmmEngineLens()));
        vm.prank(beacon.owner());
        beacon.upgradeTo(implementation);
        UpgradeableBeacon positionsBeacon = UpgradeableBeacon(json.readAddress(".positionsBeacon"));
        address positionsImplementation = address(new VertigoPositions());
        vm.prank(positionsBeacon.owner());
        positionsBeacon.upgradeTo(positionsImplementation);
        vm.prank(gate.owner());
        gate.rotateSigner(vm.addr(SIGNER_KEY));

        address at = address(uint160(0x4444 << 144) | hookFlags());
        deployCodeTo(
            "VertigoUniswapHook.sol:VertigoUniswapHook", abi.encode(POOL_MANAGER, address(this)), at
        );
        hook = VertigoUniswapHook(at);
        hook.setRouter(UNIVERSAL_ROUTER, true);
        hook.registerEngine(IVertigoEngine(address(engine)));
        key = hook.poolKeyOf(address(engine));
        vm.prank(engine.owner());
        engine.setVenue(2, address(hook));

        openEvent = findOpenEvent();
        deal(address(usdc), trader, 100e6);
        vm.startPrank(trader);
        usdc.approve(address(PERMIT2), type(uint256).max);
        PERMIT2.approve(address(usdc), UNIVERSAL_ROUTER, type(uint160).max, type(uint48).max);
        vm.stopPrank();
    }

    function hookFlags() internal pure returns (uint160) {
        return uint160((1 << 13) | (1 << 11) | (1 << 7) | (1 << 3));
    }

    function findOpenEvent() internal view returns (uint8) {
        for (uint8 id; id < engine.eventCount(); id++) {
            (, uint8 state) = engine.eventInfo(id);
            (LopmmEngine.EventInfo memory info,) = engine.eventInfo(id);
            if (info.criteriaHash != 0 && state == 0) return id;
        }
        revert("no open event on the Mumbai engine");
    }

    function takerData(uint16 mask, uint8 side, uint256 requested, uint256 nonce)
        internal
        view
        returns (bytes memory)
    {
        CapacityGate.CapacityVoucher memory v = CapacityGate.CapacityVoucher({
            poolId: gate.poolIdOf(address(engine)),
            humanId: keccak256(abi.encode("human", trader)),
            wallet: trader,
            tier: 1,
            epoch: gate.currentEpoch(),
            maxSpend: 20e6,
            expiresAt: uint64(block.timestamp + 600),
            nonce: nonce
        });
        (uint8 sv, bytes32 r, bytes32 s) = vm.sign(SIGNER_KEY, gate.digest(v));
        bytes memory auth = abi.encode(v, abi.encodePacked(r, s, sv));
        return
            abi.encodePacked(
                mask, side, engine.stateVersion(), requested, uint16(auth.length), auth
            );
    }

    function swapViaRouter(uint256 amountIn, bytes memory data) internal {
        bool zeroForOne = Currency.unwrap(key.currency0) == address(usdc);
        bytes[] memory params = new bytes[](2);
        params[0] = abi.encode(zeroForOne ? key.currency0 : key.currency1, amountIn, true);
        params[1] = abi.encode(
            ExactInputSingleParams({
                poolKey: key,
                zeroForOne: zeroForOne,
                amountIn: uint128(amountIn),
                amountOutMinimum: 0,
                hookData: data
            })
        );
        bytes[] memory inputs = new bytes[](1);
        inputs[0] = abi.encode(abi.encodePacked(SETTLE, SWAP_EXACT_IN_SINGLE), params);
        vm.prank(trader);
        IUniversalRouter(UNIVERSAL_ROUTER)
            .execute(abi.encodePacked(V4_SWAP), inputs, block.timestamp + 300);
    }

    function sellViaRouter(uint256 id, uint256 refund) internal {
        bool zeroForOne = Currency.unwrap(key.currency0) == address(positions);
        bytes[] memory params = new bytes[](2);
        params[0] = abi.encode(
            ExactOutputSingleParams({
                poolKey: key,
                zeroForOne: zeroForOne,
                amountOut: uint128(refund),
                amountInMaximum: 0,
                hookData: abi.encode(id)
            })
        );
        params[1] = abi.encode(address(usdc), refund);
        bytes[] memory inputs = new bytes[](1);
        inputs[0] = abi.encode(abi.encodePacked(SWAP_EXACT_OUT_SINGLE, TAKE_ALL), params);
        vm.prank(trader);
        IUniversalRouter(UNIVERSAL_ROUTER)
            .execute(abi.encodePacked(V4_SWAP), inputs, block.timestamp + 300);
    }

    function sellQuote(uint256 id) internal view returns (uint256 refund) {
        VertigoPositions.Position memory r = positions.position(id);
        (refund,,) = engine.lens()
            .previewSell(engine.config(), engine.selectedBooks(r.mask)[0], r.payoutsWad);
    }

    function buyViaUniswap(uint16 mask, uint256 nonce)
        internal
        returns (uint256 id, Pricing.Preview memory p)
    {
        uint256 requested;
        (requested, p) = preview(mask, 1);
        id = positions.nextId();
        swapViaRouter(p.totalPaymentUsdc, takerData(mask, 1, requested, nonce));
    }

    /// @dev Sell back through the Universal Router: exact output of the refund, zero input. The
    /// engine takes the NFT from the seller and the pool curve still never moves.
    function testUniswapSellPaysRefundAndReleasesReserve() public {
        uint16 mask = uint16(1) << openEvent;
        (uint256 id, Pricing.Preview memory p) = buyViaUniswap(mask, 11);
        uint256 reserved = engine.reservedUsdc();
        uint64 version = engine.stateVersion();
        (uint160 priceBefore,,,) = POOL_MANAGER.getSlot0(key.toId());
        uint256 refund = sellQuote(id);
        uint256 balance = usdc.balanceOf(trader);

        vm.prank(trader);
        positions.approve(address(engine), id);
        sellViaRouter(id, refund);

        assertEq(usdc.balanceOf(trader), balance + refund);
        assertLe(refund, p.totalPaymentUsdc);
        assertEq(positions.ownerOf(id), address(engine));
        assertTrue(positions.position(id).claimed);
        assertEq(engine.reservedUsdc(), reserved - p.maximumPayoutUsdc);
        assertEq(engine.stateVersion(), version + 1);
        (uint64 soldVersion,, uint128 soldFor) = positions.sales(id);
        assertEq(soldVersion, version);
        assertEq(soldFor, refund);
        (uint160 priceAfter,,,) = POOL_MANAGER.getSlot0(key.toId());
        assertEq(priceAfter, priceBefore, "pool curve must not move");
    }

    function testUniswapSellRejectsWrongRefundAndNonHolder() public {
        uint16 mask = uint16(1) << openEvent;
        (uint256 id,) = buyViaUniswap(mask, 12);
        uint256 refund = sellQuote(id);
        vm.prank(trader);
        positions.approve(address(engine), id);
        vm.expectRevert();
        sellViaRouter(id, refund + 1);

        address other = makeAddr("other");
        bool zeroForOne = Currency.unwrap(key.currency0) == address(positions);
        bytes[] memory params = new bytes[](2);
        params[0] = abi.encode(
            ExactOutputSingleParams({
                poolKey: key,
                zeroForOne: zeroForOne,
                amountOut: uint128(refund),
                amountInMaximum: 0,
                hookData: abi.encode(id)
            })
        );
        params[1] = abi.encode(address(usdc), refund);
        bytes[] memory inputs = new bytes[](1);
        inputs[0] = abi.encode(abi.encodePacked(SWAP_EXACT_OUT_SINGLE, TAKE_ALL), params);
        vm.prank(other);
        vm.expectRevert();
        IUniversalRouter(UNIVERSAL_ROUTER)
            .execute(abi.encodePacked(V4_SWAP), inputs, block.timestamp + 300);
        assertEq(positions.ownerOf(id), trader);
    }

    /// @dev The same Uniswap-bought position sold on 1inch: exact-in of the NFT for collateral
    /// through the live AquaSwapVMRouter, against the live engine's shipped strategy.
    function testAquaSellOnLiveRouter() public {
        uint16 mask = uint16(1) << openEvent;
        (uint256 id, Pricing.Preview memory p) = buyViaUniswap(mask, 13);
        uint256 refund = sellQuote(id);
        TakerTraitsLib.Args memory args;
        args.isExactIn = true;
        args.isFirstTransferFromTaker = true;
        args.useTransferFromAndAquaPush = true;
        args.threshold = abi.encode(refund);
        args.deadline = uint40(block.timestamp + 60);
        args.instructionsArgs = abi.encodePacked(engine.stateVersion());
        AquaSwapVMRouter router = AquaSwapVMRouter(payable(engine.router()));
        ISwapVM.Order memory order = engine.order();
        uint256 balance = usdc.balanceOf(trader);
        vm.startPrank(trader);
        positions.approve(address(router), id);
        (, uint256 out,) =
            router.swap(order, address(positions), address(usdc), id, TakerTraitsLib.build(args));
        vm.stopPrank();
        assertEq(out, refund);
        assertEq(usdc.balanceOf(trader), balance + refund);
        assertLe(refund, p.totalPaymentUsdc);
        assertEq(positions.ownerOf(id), address(engine));
        assertEq(usdc.allowance(address(engine), engine.router()), 0);
    }

    /// @dev Graded targets on the live Mumbai engine: a parlay bought through Uniswap and one
    /// bought through 1inch both pay more for every correct leg, and least when all legs miss.
    function testGradedParlayOnBothVenues() public {
        uint16 mask;
        uint256 legs;
        for (uint8 id; id < engine.eventCount() && legs < 3; id++) {
            (LopmmEngine.EventInfo memory info, uint8 state) = engine.eventInfo(id);
            if (info.criteriaHash != 0 && state == 0) {
                mask |= uint16(1) << id;
                legs++;
            }
        }
        if (legs < 2) vm.skip(true);
        uint8 side = uint8((1 << legs) - 1);
        if (!engine.gradedTargets()) {
            vm.prank(engine.owner());
            engine.enableGradedTargets();
        }

        (uint256 requested, Pricing.Preview memory p) = preview(mask, side);
        uint256 uniId = positions.nextId();
        swapViaRouter(p.totalPaymentUsdc, takerData(mask, side, requested, 21));
        assertGraded(positions.position(uniId).payoutsWad, side, legs);

        (uint256 requested2, Pricing.Preview memory p2) = preview(mask, side);
        uint256 aquaId = positions.nextId();
        TakerTraitsLib.Args memory args;
        args.isFirstTransferFromTaker = true;
        args.useTransferFromAndAquaPush = true;
        args.threshold = abi.encode(p2.totalPaymentUsdc);
        args.deadline = uint40(block.timestamp + 60);
        args.instructionsArgs = takerData(mask, side, requested2, 22);
        AquaSwapVMRouter router = AquaSwapVMRouter(payable(engine.router()));
        vm.startPrank(trader);
        usdc.approve(address(router), p2.totalPaymentUsdc);
        router.swap(
            engine.order(), address(usdc), address(positions), aquaId, TakerTraitsLib.build(args)
        );
        vm.stopPrank();
        assertGraded(positions.position(aquaId).payoutsWad, side, legs);
    }

    function assertGraded(uint256[] memory payouts, uint8 side, uint256 legs) internal pure {
        uint256[4] memory least;
        uint256[4] memory most;
        for (uint256 j; j < payouts.length; j++) {
            uint256 m;
            for (uint256 i; i < legs; i++) {
                if ((j >> i) & 1 == (side >> i) & 1) m++;
            }
            if (least[m] == 0 || payouts[j] < least[m]) least[m] = payouts[j];
            if (payouts[j] > most[m]) most[m] = payouts[j];
        }
        // Every extra correct leg pays strictly more than any pattern with fewer correct legs.
        for (uint256 m = 1; m <= legs; m++) {
            require(least[m] > most[m - 1], "payouts must rise with correct legs");
        }
    }

    function preview(uint16 mask, uint8 side)
        internal
        view
        returns (uint256, Pricing.Preview memory)
    {
        uint256 current = engine.quote(mask)[side];
        uint256 requested = current + 1e16;
        (Pricing.Preview memory p,,) = engine.previewOrder(mask, side, requested);
        return (requested, p);
    }

    function testUniversalRouterSwapMintsPositionToTrader() public {
        uint16 mask = uint16(1) << openEvent;
        (uint256 requested, Pricing.Preview memory p) = preview(mask, 1);
        uint256 nextId = positions.nextId();
        uint64 version = engine.stateVersion();
        uint256 engineBefore = usdc.balanceOf(address(engine));
        uint256 reservedBefore = engine.reservedUsdc();
        (uint160 priceBefore,,,) = POOL_MANAGER.getSlot0(key.toId());

        swapViaRouter(p.totalPaymentUsdc, takerData(mask, 1, requested, 1));

        assertEq(positions.ownerOf(nextId), trader);
        assertEq(usdc.balanceOf(trader), 100e6 - p.totalPaymentUsdc);
        assertEq(usdc.balanceOf(address(engine)), engineBefore + p.totalPaymentUsdc);
        assertEq(engine.stateVersion(), version + 1);
        assertEq(engine.reservedUsdc(), reservedBefore + p.maximumPayoutUsdc);
        (uint160 priceAfter,,,) = POOL_MANAGER.getSlot0(key.toId());
        assertEq(priceAfter, priceBefore, "pool curve must not move");
        assertEq(positions.position(nextId).premiumUsdc, p.premiumUsdc);
    }

    /// @dev Both venues on the same upgraded live engine: a 1inch Aqua trade through the live
    /// SwapVM router, then a Uniswap v4 trade, sharing one book and stateVersion.
    function testAquaStillTradesInBothModeAndSharesTheBook() public {
        uint16 mask = uint16(1) << openEvent;
        (uint256 requested, Pricing.Preview memory p) = preview(mask, 1);
        uint256 aquaId = positions.nextId();
        bytes memory inner = takerData(mask, 1, requested, 7);
        TakerTraitsLib.Args memory args;
        args.isExactIn = false;
        args.isFirstTransferFromTaker = true;
        args.useTransferFromAndAquaPush = true;
        args.threshold = abi.encode(p.totalPaymentUsdc);
        args.deadline = uint40(block.timestamp + 60);
        args.instructionsArgs = inner;
        AquaSwapVMRouter router = AquaSwapVMRouter(payable(engine.router()));
        ISwapVM.Order memory order = engine.order();
        vm.startPrank(trader);
        usdc.approve(address(router), p.totalPaymentUsdc);
        router.swap(order, address(usdc), address(positions), aquaId, TakerTraitsLib.build(args));
        vm.stopPrank();
        assertEq(positions.ownerOf(aquaId), trader);

        uint64 afterAqua = engine.stateVersion();
        (uint256 requested2, Pricing.Preview memory p2) = preview(mask, 1);
        uint256 uniId = positions.nextId();
        swapViaRouter(p2.totalPaymentUsdc, takerData(mask, 1, requested2, 8));
        assertEq(positions.ownerOf(uniId), trader);
        assertEq(engine.stateVersion(), afterAqua + 1);
    }

    /// @dev Full lifecycle for a Uniswap-bought position: trade through the Universal Router,
    /// the event resolves, and the NFT holder claims the stored payout from the engine.
    function testUniswapPositionResolvesAndClaims() public {
        uint16 mask = uint16(1) << openEvent;
        (uint256 requested, Pricing.Preview memory p) = preview(mask, 1);
        uint256 id = positions.nextId();
        swapViaRouter(p.totalPaymentUsdc, takerData(mask, 1, requested, 9));
        assertEq(positions.ownerOf(id), trader);

        vm.prank(engine.owner());
        engine.closeAndResolve(openEvent, 1);

        uint256 before = usdc.balanceOf(trader);
        uint256 reservedBefore = engine.reservedUsdc();
        vm.prank(trader);
        uint256 paid = engine.claim(id);
        assertGt(paid, p.totalPaymentUsdc, "a winning Yes pays more than it cost");
        assertEq(usdc.balanceOf(trader), before + paid);
        assertEq(engine.reservedUsdc(), reservedBefore - p.maximumPayoutUsdc);
        assertTrue(positions.position(id).claimed);
        vm.prank(trader);
        vm.expectRevert(abi.encodeWithSelector(LopmmEngine.AlreadyClaimed.selector, id));
        engine.claim(id);
    }

    function testWrongPaymentReverts() public {
        uint16 mask = uint16(1) << openEvent;
        (uint256 requested, Pricing.Preview memory p) = preview(mask, 1);
        bytes memory data = takerData(mask, 1, requested, 2);
        vm.expectRevert();
        swapViaRouter(p.totalPaymentUsdc + 1, data);
    }

    function testStaleVersionReverts() public {
        uint16 mask = uint16(1) << openEvent;
        (uint256 requested, Pricing.Preview memory p) = preview(mask, 1);
        bytes memory stale = takerData(mask, 1, requested, 3);
        swapViaRouter(p.totalPaymentUsdc, takerData(mask, 1, requested, 4));
        vm.expectRevert();
        swapViaRouter(p.totalPaymentUsdc, stale);
    }

    function testOneInchOnlyModeBlocksUniswap() public {
        vm.prank(engine.owner());
        engine.setVenue(0, address(0));
        uint16 mask = uint16(1) << openEvent;
        (uint256 requested, Pricing.Preview memory p) = preview(mask, 1);
        bytes memory data = takerData(mask, 1, requested, 5);
        vm.expectRevert();
        swapViaRouter(p.totalPaymentUsdc, data);
    }

    function testUniswapOnlyModeBlocksAquaExtruction() public {
        vm.prank(engine.owner());
        engine.setVenue(1, address(hook));
        vm.prank(engine.router());
        vm.expectRevert(LopmmEngine.VenueDisabled.selector);
        SwapQuery memory q;
        SwapRegisters memory r;
        engine.extruction(false, 0, q, r, "", "");
    }

    function testOnlyOwnerSetsVenue() public {
        vm.expectRevert(LopmmEngine.Unauthorized.selector);
        engine.setVenue(2, address(hook));
        vm.prank(engine.owner());
        vm.expectRevert(LopmmEngine.InvalidConfiguration.selector);
        engine.setVenue(1, address(0));
    }

    function testDirectHookAndEngineCallsRejected() public {
        vm.expectRevert(LopmmEngine.Unauthorized.selector);
        engine.tradeFromHook(trader, "", 1);
        vm.expectRevert(VertigoUniswapHook.NotPoolManager.selector);
        hook.beforeSwap(
            UNIVERSAL_ROUTER,
            key,
            IPoolManager.SwapParams({zeroForOne: true, amountSpecified: -1, sqrtPriceLimitX96: 0}),
            ""
        );
    }

    function testOutsiderCannotCreatePoolsOrAddLiquidity() public {
        PoolKey memory other = key;
        other.tickSpacing = 10;
        vm.expectRevert();
        POOL_MANAGER.initialize(other, 79_228_162_514_264_337_593_543_950_336);
        vm.prank(trader);
        vm.expectRevert(VertigoUniswapHook.Unauthorized.selector);
        hook.registerEngine(IVertigoEngine(address(engine)));
        vm.prank(address(POOL_MANAGER));
        vm.expectRevert(VertigoUniswapHook.NoLiquidity.selector);
        hook.beforeAddLiquidity(
            trader,
            key,
            IPoolManager.ModifyLiquidityParams({
                tickLower: -10, tickUpper: 10, liquidityDelta: 1e18, salt: 0
            }),
            ""
        );
    }

    function testUntrustedRouterRejected() public {
        hook.setRouter(UNIVERSAL_ROUTER, false);
        uint16 mask = uint16(1) << openEvent;
        (uint256 requested, Pricing.Preview memory p) = preview(mask, 1);
        bytes memory data = takerData(mask, 1, requested, 6);
        vm.expectRevert();
        swapViaRouter(p.totalPaymentUsdc, data);
    }
}
