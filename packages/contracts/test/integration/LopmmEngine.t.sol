// SPDX-License-Identifier: LicenseRef-Degensoft-SwapVM-1.1
pragma solidity 0.8.30;

import {Test} from "forge-std/Test.sol";
import {Aqua} from "aqua/src/Aqua.sol";
import {IAqua} from "aqua/src/interfaces/IAqua.sol";
import {ISwapVM} from "swap-vm/src/interfaces/ISwapVM.sol";
import {AquaSwapVMRouter} from "swap-vm/src/routers/AquaSwapVMRouter.sol";
import {TakerTraitsLib} from "swap-vm/src/libs/TakerTraits.sol";
import {SwapQuery, SwapRegisters} from "swap-vm/src/libs/VM.sol";
import {LopmmPricing as Pricing} from "../../src/lopmm/LopmmPricing.sol";
import {LopmmEngine} from "../../src/engine/LopmmEngine.sol";
import {LopmmEngineLens} from "../../src/lopmm/LopmmEngineLens.sol";
import {VertigoPositions} from "../../src/engine/VertigoPositions.sol";
import {VertigoTestCollateral} from "../../src/spike/VertigoTestCollateral.sol";
import {CapacityGate} from "../../src/identity/CapacityGate.sol";
import {VertigoFactory} from "../../src/squads/VertigoFactory.sol";
import {ERC1967Proxy} from "@openzeppelin/contracts/proxy/ERC1967/ERC1967Proxy.sol";
import {UpgradeableBeacon} from "@openzeppelin/contracts/proxy/beacon/UpgradeableBeacon.sol";

abstract contract EngineFixture is Test {
    IAqua internal aqua;
    AquaSwapVMRouter internal router;
    VertigoTestCollateral internal usdc;
    VertigoPositions internal positions;
    LopmmEngine internal engine;
    CapacityGate internal gate;
    VertigoFactory internal factory;
    UpgradeableBeacon internal engineBeacon;
    UpgradeableBeacon internal positionsBeacon;
    uint256 internal constant SIGNER_KEY = 0x5157;
    ISwapVM.Order internal order;
    address internal operator = makeAddr("operator");
    address internal resolver = makeAddr("resolver");
    address internal alice = makeAddr("alice");
    address internal bob = makeAddr("bob");
    uint256 internal constant FUNDING = 1_000e6;
    uint64 internal closesAt;

    function deploy(IAqua aqua_, AquaSwapVMRouter router_) internal {
        aqua = aqua_;
        router = router_;
        usdc = new VertigoTestCollateral();
        gate = CapacityGate(
            address(
                new ERC1967Proxy(
                    address(new CapacityGate()),
                    abi.encodeCall(CapacityGate.initialize, (operator, vm.addr(SIGNER_KEY), 40e6))
                )
            )
        );
        engineBeacon =
            new UpgradeableBeacon(address(new LopmmEngine(new LopmmEngineLens())), operator);
        positionsBeacon = new UpgradeableBeacon(address(new VertigoPositions()), operator);
        factory = VertigoFactory(
            address(
                new ERC1967Proxy(
                    address(new VertigoFactory()),
                    abi.encodeCall(
                        VertigoFactory.initialize,
                        (
                            address(engineBeacon),
                            address(positionsBeacon),
                            aqua,
                            address(router),
                            usdc,
                            gate,
                            operator,
                            20e6
                        )
                    )
                )
            )
        );
        closesAt = uint64(block.timestamp + 1 days);
        usdc.mint(operator, FUNDING);
        vm.startPrank(operator);
        gate.setRegistrar(address(factory), true);
        usdc.approve(address(factory), FUNDING);
        (address created, address token) =
            factory.createPublicEngine(createParams("Vertigo Public", resolver, FUNDING));
        vm.stopPrank();
        engine = LopmmEngine(created);
        positions = VertigoPositions(token);
        order = engine.order();
        usdc.mint(alice, 100e6);
        usdc.mint(bob, 100e6);
        vm.prank(alice);
        usdc.approve(address(router), type(uint256).max);
        vm.prank(bob);
        usdc.approve(address(router), type(uint256).max);
    }

    function createParams(string memory name, address eventResolver, uint256 funding)
        internal
        view
        returns (VertigoFactory.CreateParams memory p)
    {
        p.name = name;
        p.config = Pricing.Config(8, 10e18, 30, 2e16);
        p.funding = funding;
        p.events = new LopmmEngine.EventSpec[](3);
        for (uint8 id; id < 3; id++) {
            p.events[id] = LopmmEngine.EventSpec(
                id, keccak256(abi.encode("event", id)), closesAt, eventResolver
            );
        }
    }

    function voucher(address wallet, uint256 nonce)
        internal
        view
        returns (CapacityGate.CapacityVoucher memory)
    {
        return CapacityGate.CapacityVoucher({
            poolId: gate.poolIdOf(address(engine)),
            humanId: keccak256(abi.encode("human", wallet)),
            wallet: wallet,
            tier: 1,
            epoch: gate.currentEpoch(),
            maxSpend: 20e6,
            expiresAt: uint64(block.timestamp + 600),
            nonce: nonce
        });
    }

    function sign(CapacityGate.CapacityVoucher memory v) internal view returns (bytes memory) {
        (uint8 sv, bytes32 r, bytes32 s_) = vm.sign(SIGNER_KEY, gate.digest(v));
        return abi.encode(v, abi.encodePacked(r, s_, sv));
    }

    function traits(
        uint16 mask,
        uint8 side,
        uint64 version,
        uint256 requested,
        uint256 maxIn,
        uint40 deadline
    ) internal view returns (bytes memory) {
        return traitsWith(
            sign(voucher(alice, uint160(address(engine)))),
            mask,
            side,
            version,
            requested,
            maxIn,
            deadline
        );
    }

    function traitsWith(
        bytes memory auth,
        uint16 mask,
        uint8 side,
        uint64 version,
        uint256 requested,
        uint256 maxIn,
        uint40 deadline
    ) internal pure returns (bytes memory) {
        TakerTraitsLib.Args memory args;
        args.isExactIn = false;
        args.isFirstTransferFromTaker = true;
        args.useTransferFromAndAquaPush = true;
        args.threshold = abi.encode(maxIn);
        args.deadline = deadline;
        args.instructionsArgs =
            abi.encodePacked(mask, side, version, requested, uint16(auth.length), auth);
        return TakerTraitsLib.build(args);
    }

    function buy(address who, uint16 mask, uint8 side, uint256 requested)
        internal
        returns (uint256 positionId, Pricing.Preview memory p)
    {
        uint64 version;
        (p, version, positionId) = engine.previewOrder(mask, side, requested);
        bytes memory data = traitsWith(
            sign(voucher(who, uint160(address(engine)))),
            mask,
            side,
            version,
            requested,
            p.totalPaymentUsdc,
            uint40(block.timestamp + 60)
        );
        vm.prank(who);
        router.swap(order, address(usdc), address(positions), positionId, data);
    }
}

/// @dev Real stock AquaSwapVMRouter v1.0.2 executing LOPMM trades through Extruction.
contract LopmmEngineTest is EngineFixture {
    function setUp() public {
        IAqua local = IAqua(address(new Aqua()));
        deploy(
            local,
            new AquaSwapVMRouter(
                address(local), address(0xBEEF), address(this), "Vertigo SwapVM", "1.0.2"
            )
        );
    }

    function testStrategyHashMatchesRouterAndShippedRows() public view {
        bytes32 hash = router.hash(order);
        assertEq(engine.strategyHash(), hash);
        (uint248 collateralRow, uint8 count) =
            aqua.rawBalances(address(engine), address(router), hash, address(usdc));
        assertEq(collateralRow, 0);
        assertEq(count, 2);
        assertEq(usdc.allowance(address(engine), address(aqua)), 0);
    }

    function testQuoteMatchesSwapAndMintsPositionTokenWithFullRecord() public {
        uint256 requested = 6e17;
        (Pricing.Preview memory p, uint64 version, uint256 id) =
            engine.previewOrder(1, 1, requested);
        assertEq(id, 1);
        bytes memory data =
            traits(1, 1, version, requested, p.totalPaymentUsdc, uint40(block.timestamp + 60));
        vm.prank(alice);
        (uint256 quotedIn, uint256 quotedOut,) =
            router.quote(order, address(usdc), address(positions), id, data);
        assertEq(quotedIn, p.totalPaymentUsdc);
        assertEq(quotedOut, id);
        assertEq(engine.stateVersion(), 0, "quote must not write");

        vm.prank(alice);
        (uint256 paid, uint256 out,) =
            router.swap(order, address(usdc), address(positions), id, data);
        assertEq(paid, quotedIn);
        assertEq(out, id);
        assertEq(positions.ownerOf(id), alice);
        assertEq(usdc.balanceOf(alice), 100e6 - paid);
        assertEq(usdc.balanceOf(address(engine)), FUNDING + paid);
        assertEq(engine.stateVersion(), 1);
        assertEq(engine.reservedUsdc(), p.maximumPayoutUsdc);

        VertigoPositions.Position memory record = positions.position(id);
        assertEq(record.mask, 1);
        assertEq(record.side, 1);
        assertEq(record.stateVersion, 0);
        assertEq(record.premiumUsdc, p.premiumUsdc);
        assertEq(record.feeUsdc, p.feeUsdc);
        assertEq(record.maxPayoutUsdc, p.maximumPayoutUsdc);
        assertEq(record.requestedWad, requested);
        assertEq(record.payoutsWad, p.payoutsWad);
        assertFalse(record.claimed);
        assertGt(p.feeUsdc, 0);
        assertEq(positions.legs(id).length, 1);

        uint128[][] memory stored = engine.selectedBooks(1);
        assertEq(abi.encode(stored), abi.encode(p.nextBlocksWad));
        (Pricing.Preview memory after_,,) = engine.previewOrder(1, 1, requested);
        assertEq(after_.quoteAfterWad, p.quoteAfterWad);
        assertTrue(after_.noOp);
    }

    function testTokenUriEncodesPositionOnchain() public {
        (uint256 id,) = buy(alice, 5, 3, 4e17);
        string memory uri = positions.tokenURI(id);
        assertEq(bytes(uri).length > 30, true);
        assertEq(
            keccak256(bytes(substring(uri, 0, 29))), keccak256("data:application/json;base64,")
        );
    }

    function testThreeLegTradeStoresSevenBooksAndReportsGas() public {
        (Pricing.Preview memory p, uint64 version, uint256 id) = engine.previewOrder(7, 7, 2e17);
        bytes memory data =
            traits(7, 7, version, 2e17, p.totalPaymentUsdc, uint40(block.timestamp + 60));
        vm.prank(alice);
        uint256 before = gasleft();
        router.swap(order, address(usdc), address(positions), id, data);
        emit log_named_uint("three-leg router swap gas", before - gasleft());
        assertEq(p.subsets.length, 7);
        assertEq(positions.position(id).payoutsWad.length, 8);
        assertEq(positions.legs(id)[2], 2);
        assertEq(engine.stateVersion(), 1);
    }

    function testStaleVersionRevertsWithoutStateChange() public {
        (, Pricing.Preview memory first) = buy(alice, 1, 1, 6e17);
        bytes memory stale =
            traits(1, 1, 0, 7e17, first.totalPaymentUsdc * 10, uint40(block.timestamp + 60));
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(LopmmEngine.StaleState.selector, 0, 1));
        router.swap(order, address(usdc), address(positions), 2, stale);
        assertEq(usdc.balanceOf(bob), 100e6);
        assertEq(positions.nextId(), 2);
    }

    function testPaymentCapAndDeadlineEnforcedByRouter() public {
        (Pricing.Preview memory p, uint64 version, uint256 id) = engine.previewOrder(1, 1, 6e17);
        bytes memory capped =
            traits(1, 1, version, 6e17, p.totalPaymentUsdc - 1, uint40(block.timestamp + 60));
        vm.prank(alice);
        vm.expectRevert();
        router.swap(order, address(usdc), address(positions), id, capped);

        vm.warp(1000);
        bytes memory expired = traits(1, 1, version, 6e17, p.totalPaymentUsdc, 999);
        vm.prank(alice);
        vm.expectRevert(TakerTraitsLib.TakerTraitsDeadlineExpired.selector);
        router.swap(order, address(usdc), address(positions), id, expired);
        assertEq(engine.stateVersion(), 0);
        assertEq(usdc.balanceOf(alice), 100e6);
    }

    function testWrongPositionIdAndReversedDirectionRejected() public {
        (Pricing.Preview memory p, uint64 version,) = engine.previewOrder(1, 1, 6e17);
        bytes memory data =
            traits(1, 1, version, 6e17, p.totalPaymentUsdc, uint40(block.timestamp + 60));
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(LopmmEngine.WrongPositionId.selector, 1, 2));
        router.swap(order, address(usdc), address(positions), 2, data);

        vm.prank(alice);
        vm.expectRevert(LopmmEngine.InvalidSwap.selector);
        router.swap(order, address(positions), address(usdc), 1, data);
    }

    function testDirectExtructionCallRejected() public {
        SwapQuery memory query;
        SwapRegisters memory regs;
        vm.prank(alice);
        vm.expectRevert(LopmmEngine.Unauthorized.selector);
        engine.extruction(false, 0, query, regs, "", "");
    }

    function testUnderfundedEngineRejectsTrade() public {
        vm.prank(operator);
        engine.withdrawExcess(operator, FUNDING);
        (Pricing.Preview memory p, uint64 version, uint256 id) = engine.previewOrder(1, 1, 6e17);
        bytes memory data =
            traits(1, 1, version, 6e17, p.totalPaymentUsdc, uint40(block.timestamp + 60));
        vm.prank(alice);
        vm.expectRevert(
            abi.encodeWithSelector(
                LopmmEngine.InsufficientReserve.selector, p.totalPaymentUsdc, p.maximumPayoutUsdc
            )
        );
        router.swap(order, address(usdc), address(positions), id, data);
        assertEq(engine.reservedUsdc(), 0);
    }

    function testClosedEventRejectsTrade() public {
        (Pricing.Preview memory p, uint64 version, uint256 id) = engine.previewOrder(1, 1, 6e17);
        vm.warp(closesAt);
        bytes memory data =
            traits(1, 1, version, 6e17, p.totalPaymentUsdc, uint40(block.timestamp + 60));
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(LopmmEngine.EventNotOpen.selector, 0));
        router.swap(order, address(usdc), address(positions), id, data);
    }

    function testWinningClaimPaysOnceAndReleasesReserve() public {
        (uint256 id, Pricing.Preview memory p) = buy(alice, 3, 3, 4e17);
        vm.warp(closesAt);
        vm.startPrank(resolver);
        engine.resolve(0, 1);
        engine.resolve(1, 1);
        vm.stopPrank();
        uint256 balance = usdc.balanceOf(alice);
        vm.prank(alice);
        uint256 amount = engine.claim(id);
        assertEq(amount, p.payoutsUsdc[3]);
        assertGt(amount, p.totalPaymentUsdc);
        assertEq(usdc.balanceOf(alice), balance + amount);
        assertEq(engine.reservedUsdc(), 0);
        assertTrue(positions.position(id).claimed);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(LopmmEngine.AlreadyClaimed.selector, id));
        engine.claim(id);
    }

    function testPartialMatchPaysScenarioRow() public {
        (uint256 id, Pricing.Preview memory p) = buy(alice, 3, 3, 4e17);
        vm.warp(closesAt);
        vm.startPrank(resolver);
        engine.resolve(0, 1);
        engine.resolve(1, 0);
        vm.stopPrank();
        vm.prank(alice);
        assertEq(engine.claim(id), p.payoutsUsdc[2]);
    }

    function testVoidAveragesStoredPayoutsBeforeRounding() public {
        (uint256 id, Pricing.Preview memory p) = buy(alice, 3, 3, 4e17);
        vm.warp(closesAt);
        vm.startPrank(resolver);
        engine.resolve(0, 2);
        engine.resolve(1, 1);
        vm.stopPrank();
        vm.prank(alice);
        assertEq(engine.claim(id), (p.payoutsWad[1] + p.payoutsWad[3]) / 2e12);
    }

    function testTransferredTokenMovesClaimRight() public {
        (uint256 id,) = buy(alice, 1, 1, 6e17);
        vm.prank(alice);
        positions.transferFrom(alice, bob, id);
        vm.warp(closesAt);
        vm.prank(resolver);
        engine.resolve(0, 1);
        vm.prank(alice);
        vm.expectRevert(LopmmEngine.Unauthorized.selector);
        engine.claim(id);
        vm.prank(bob);
        assertGt(engine.claim(id), 0);
    }

    function testClaimBeforeResolutionReverts() public {
        (uint256 id,) = buy(alice, 1, 1, 6e17);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(LopmmEngine.Unresolved.selector, 0));
        engine.claim(id);
    }

    function testResolutionIsFinalAndTimed() public {
        vm.prank(resolver);
        vm.expectRevert(abi.encodeWithSelector(LopmmEngine.InvalidEvent.selector, 0));
        engine.resolve(0, 1);
        vm.warp(closesAt);
        vm.prank(alice);
        vm.expectRevert(LopmmEngine.Unauthorized.selector);
        engine.resolve(0, 1);
        vm.startPrank(resolver);
        engine.resolve(0, 1);
        vm.expectRevert(abi.encodeWithSelector(LopmmEngine.InvalidEvent.selector, 0));
        engine.resolve(0, 0);
        vm.stopPrank();
    }

    function testWithdrawCannotTouchReservedLiabilities() public {
        (, Pricing.Preview memory p) = buy(alice, 1, 1, 6e17);
        uint256 excess = usdc.balanceOf(address(engine)) - p.maximumPayoutUsdc;
        vm.startPrank(operator);
        vm.expectRevert();
        engine.withdrawExcess(operator, excess + 1);
        engine.withdrawExcess(operator, excess);
        vm.stopPrank();
        assertEq(usdc.balanceOf(address(engine)), engine.reservedUsdc());
    }

    function testOnlyEngineMintsAndDirectAquaPullCannotTakeCollateral() public {
        VertigoPositions.Position memory record;
        vm.expectRevert(VertigoPositions.Unauthorized.selector);
        positions.mint(alice, record);
        bytes32 hash = engine.strategyHash();
        vm.prank(address(router));
        vm.expectRevert();
        aqua.pull(address(engine), hash, address(usdc), 1, alice);
    }

    function testTradeConsumesGateAllowanceForPayingWallet() public {
        (, Pricing.Preview memory p) = buy(alice, 1, 1, 6e17);
        bytes32 human = keccak256(abi.encode("human", alice));
        uint64 epoch = gate.currentEpoch();
        assertEq(gate.poolSpent(gate.poolIdOf(address(engine)), human, epoch), p.totalPaymentUsdc);
        assertEq(gate.promotionalSpent(human, epoch), p.totalPaymentUsdc);
        assertEq(gate.walletOf(human), alice);
    }

    function testTradeWithoutValidVoucherRevertsAndQuoteAgrees() public {
        (Pricing.Preview memory p, uint64 version, uint256 id) = engine.previewOrder(1, 1, 6e17);
        uint40 deadline = uint40(block.timestamp + 60);
        bytes memory none = traitsWith("", 1, 1, version, 6e17, p.totalPaymentUsdc, deadline);
        vm.prank(alice);
        vm.expectRevert();
        router.swap(order, address(usdc), address(positions), id, none);

        bytes memory aliceVoucher = traits(1, 1, version, 6e17, p.totalPaymentUsdc, deadline);
        vm.prank(bob);
        vm.expectRevert(CapacityGate.VoucherMismatch.selector);
        router.quote(order, address(usdc), address(positions), id, aliceVoucher);
        vm.prank(bob);
        vm.expectRevert(CapacityGate.VoucherMismatch.selector);
        router.swap(order, address(usdc), address(positions), id, aliceVoucher);
        assertEq(engine.stateVersion(), 0);
        assertEq(usdc.balanceOf(bob), 100e6);
    }

    function testDailyCapStopsFurtherTradesAtomically() public {
        uint256 spent;
        uint256 target = 55e16;
        while (true) {
            (Pricing.Preview memory p, uint64 version, uint256 id) =
                engine.previewOrder(1, 1, target);
            bytes memory data =
                traits(1, 1, version, target, p.totalPaymentUsdc, uint40(block.timestamp + 60));
            if (spent + p.totalPaymentUsdc > 20e6) {
                vm.prank(alice);
                vm.expectRevert(
                    abi.encodeWithSelector(
                        CapacityGate.PersonalCapExceeded.selector, spent + p.totalPaymentUsdc, 20e6
                    )
                );
                router.swap(order, address(usdc), address(positions), id, data);
                break;
            }
            vm.prank(alice);
            router.swap(order, address(usdc), address(positions), id, data);
            spent += p.totalPaymentUsdc;
            target += 5e16;
        }
        assertEq(usdc.balanceOf(alice), 100e6 - spent);
    }

    function testQuoteAndBoundsViewsTrackTrades() public {
        uint256[] memory fresh = engine.quote(5);
        assertEq(fresh.length, 4);
        assertEq(fresh[0] + fresh[1] + fresh[2] + fresh[3], 1e18);
        Pricing.Bounds memory b = engine.bounds(5, 3);
        assertTrue(b.available);
        assertEq(b.currentWad, fresh[3]);
        (, Pricing.Preview memory p) = buy(alice, 5, 3, b.currentWad + 1e17);
        assertEq(engine.quote(5), p.quoteAfterWad);
    }

    function testRuntimeSizesFitEip170() public view {
        assertLe(address(engine).code.length, 24_576);
        assertLe(address(positions).code.length, 24_576);
    }

    function substring(string memory s, uint256 start, uint256 end)
        internal
        pure
        returns (string memory)
    {
        bytes memory b = bytes(s);
        bytes memory out = new bytes(end - start);
        for (uint256 i; i < out.length; i++) {
            out[i] = b[start + i];
        }
        return string(out);
    }
}

/// @dev Fork checks against live Ethereum contracts. Skipped without RPC; not public broadcasts.
abstract contract EngineForkScenario is EngineFixture {
    address internal constant REGISTRY = 0x1111113CCf1426A8E30e2bfF5E005d929bF6a90a;
    bytes32 internal constant REGISTRY_CODEHASH =
        0x720bc02d220db318164dc3bade86eec1f3655bdc00fc1174de7d816a95c341f8;

    /// @dev Forks the latest block unless `blockEnv` pins one (pinned history needs an archive
    /// RPC). Code-hash checks prove the live official contracts are the ones exercised.
    function forkOrSkip(string memory env, string memory blockEnv) internal {
        string memory rpc = vm.envOr(env, string(""));
        if (bytes(rpc).length == 0) vm.skip(true);
        uint256 pinned = vm.envOr(blockEnv, uint256(0));
        if (pinned == 0) vm.createSelectFork(rpc);
        else vm.createSelectFork(rpc, pinned);
        assertEq(REGISTRY.codehash, REGISTRY_CODEHASH);
    }

    /// @dev Two wallets, one- and three-leg positions, mixed outcomes, real token movement.
    function tradeResolveAndClaim() internal {
        (uint256 aliceId, Pricing.Preview memory a) = buy(alice, 7, 7, 2e17);
        uint256 current = Pricing.quote(engine.config(), 1, engine.selectedBooks(1))[1];
        (uint256 bobId, Pricing.Preview memory b) = buy(bob, 1, 1, current + 1e17);
        bytes32 hash = engine.strategyHash();
        assertEq(hash, router.hash(order));
        assertEq(positions.ownerOf(aliceId), alice);
        assertEq(positions.ownerOf(bobId), bob);
        (uint248 positionRow,) =
            aqua.rawBalances(address(engine), address(router), hash, address(positions));
        assertEq(positionRow, type(uint248).max - aliceId - bobId);
        uint256 paid = a.totalPaymentUsdc + b.totalPaymentUsdc;
        assertEq(usdc.balanceOf(address(engine)), FUNDING + paid);
        assertEq(engine.reservedUsdc(), a.maximumPayoutUsdc + b.maximumPayoutUsdc);

        vm.warp(closesAt);
        vm.startPrank(resolver);
        engine.resolve(0, 1);
        engine.resolve(1, 1);
        engine.resolve(2, 0);
        vm.stopPrank();
        vm.prank(alice);
        uint256 aliceClaim = engine.claim(aliceId);
        vm.prank(bob);
        uint256 bobClaim = engine.claim(bobId);
        assertEq(aliceClaim, a.payoutsUsdc[6]);
        assertEq(bobClaim, b.payoutsUsdc[1]);
        assertEq(usdc.balanceOf(alice), 100e6 - a.totalPaymentUsdc + aliceClaim);
        assertEq(usdc.balanceOf(address(engine)), FUNDING + paid - aliceClaim - bobClaim);
        assertEq(engine.reservedUsdc(), 0);
    }
}

/// @dev Trades through the live official production router on Ethereum mainnet.
contract LopmmEngineMainnetForkTest is EngineForkScenario {
    address internal constant ROUTER = 0x111111338c5091E8440b67B168bAe16a668AC0De;

    function testLiveOfficialRouterTradesAndClaimsPositionTokens() public {
        forkOrSkip("MAINNET_RPC_URL", "MAINNET_FORK_BLOCK");
        assertEq(
            ROUTER.codehash, 0x1ffc57300722e5a2c523b5131e17c01950f447718449e1c9fd2ab382b3e340f9
        );
        AquaSwapVMRouter live = AquaSwapVMRouter(payable(ROUTER));
        assertEq(address(live.AQUA()), REGISTRY);
        deploy(IAqua(REGISTRY), live);
        tradeResolveAndClaim();
    }
}

/// @dev Sepolia deployment path: official registry plus our redeployed stock v1.0.2 router.
contract LopmmEngineSepoliaForkTest is EngineForkScenario {
    function testOfficialRegistryWithRedeployedStockRouter() public {
        forkOrSkip("SEPOLIA_RPC", "SEPOLIA_FORK_BLOCK");
        deploy(
            IAqua(REGISTRY),
            new AquaSwapVMRouter(
                REGISTRY, address(0xBEEF), address(this), "Vertigo SwapVM", "1.0.2"
            )
        );
        tradeResolveAndClaim();
    }
}
