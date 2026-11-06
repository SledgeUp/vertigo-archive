// SPDX-License-Identifier: LicenseRef-Degensoft-SwapVM-1.1
pragma solidity 0.8.30;

import {Vm} from "forge-std/Vm.sol";
import {Aqua} from "aqua/src/Aqua.sol";
import {IAqua} from "aqua/src/interfaces/IAqua.sol";
import {AquaSwapVMRouter} from "swap-vm/src/routers/AquaSwapVMRouter.sol";
import {TakerTraitsLib} from "swap-vm/src/libs/TakerTraits.sol";
import {LopmmPricing as Pricing} from "../../src/lopmm/LopmmPricing.sol";
import {LopmmEngineLens} from "../../src/lopmm/LopmmEngineLens.sol";
import {LopmmEngine} from "../../src/engine/LopmmEngine.sol";
import {VertigoPositions} from "../../src/engine/VertigoPositions.sol";
import {EngineFixture} from "./LopmmEngine.t.sol";

/// @dev Selling single-event positions back through the real stock AquaSwapVMRouter v1.0.2: an
/// exact-in swap of the position NFT for collateral against the same shipped Aqua strategy.
contract LopmmSellTest is EngineFixture {
    function setUp() public {
        IAqua local = IAqua(address(new Aqua()));
        deploy(
            local,
            new AquaSwapVMRouter(
                address(local), address(0xBEEF), address(this), "Vertigo SwapVM", "1.0.2"
            )
        );
    }

    function sellTraits(uint64 version, uint256 minOut) internal view returns (bytes memory) {
        TakerTraitsLib.Args memory args;
        args.isExactIn = true;
        args.isFirstTransferFromTaker = true;
        args.useTransferFromAndAquaPush = true;
        args.threshold = abi.encode(minOut);
        args.deadline = uint40(block.timestamp + 60);
        args.instructionsArgs = abi.encodePacked(version);
        return TakerTraitsLib.build(args);
    }

    function lensQuote(uint256 id) internal view returns (uint256 refund, uint256 fee) {
        VertigoPositions.Position memory r = positions.position(id);
        (refund, fee,) = engine.lens()
            .previewSell(engine.config(), engine.selectedBooks(r.mask)[0], r.payoutsWad);
    }

    function sell(address who, uint256 id) internal returns (uint256 refund) {
        (uint256 quoted,) = lensQuote(id);
        vm.startPrank(who);
        positions.approve(address(router), id);
        (, refund,) = router.swap(
            order, address(positions), address(usdc), id, sellTraits(engine.stateVersion(), quoted)
        );
        vm.stopPrank();
    }

    function testRoundTripReturnsPremiumLessFeesAndRestoresTheBook() public {
        uint256[] memory before = engine.quote(1);
        uint256 start = usdc.balanceOf(alice);
        (uint256 id, Pricing.Preview memory p) = buy(alice, 1, 1, 6e17);
        assertEq(engine.reservedUsdc(), p.maximumPayoutUsdc);

        (uint256 quoted, uint256 fee) = lensQuote(id);
        bytes memory quoteData = sellTraits(engine.stateVersion(), 0);
        vm.prank(alice);
        (uint256 routerIn, uint256 routerOut,) =
            router.quote(order, address(positions), address(usdc), id, quoteData);
        assertEq(routerIn, id);
        assertEq(routerOut, quoted);

        uint64 version = engine.stateVersion();
        vm.recordLogs();
        uint256 refund = sell(alice, id);
        Vm.Log[] memory logs = vm.getRecordedLogs();
        bool sold;
        for (uint256 i; i < logs.length; i++) {
            if (
                logs[i].emitter == address(engine)
                    && logs[i].topics[0] == LopmmEngine.PositionSold.selector
            ) {
                assertEq(logs[i].topics[1], bytes32(id));
                assertEq(logs[i].data, abi.encode(version, quoted, fee));
                sold = true;
            }
        }
        assertTrue(sold);

        assertEq(refund, quoted);
        // Selling the same shares back returns the premium, less the buy fee and the sell fee.
        assertLe(refund, p.premiumUsdc - fee);
        assertGe(refund + 1, p.premiumUsdc - fee);
        assertEq(usdc.balanceOf(alice), start - p.totalPaymentUsdc + refund);
        assertEq(engine.reservedUsdc(), 0);
        assertEq(engine.stateVersion(), version + 1);
        assertEq(positions.ownerOf(id), address(engine));
        VertigoPositions.Position memory r = positions.position(id);
        assertTrue(r.claimed);
        assertEq(r.claimedUsdc, refund);
        (uint64 soldVersion,, uint128 soldFor) = positions.sales(id);
        assertEq(soldVersion, version);
        assertEq(soldFor, refund);
        uint256[] memory restored = engine.quote(1);
        assertApproxEqAbs(restored[1], before[1], 1e6);
        // Just-in-time approval: Aqua pulled exactly the refund, nothing is left approved.
        assertEq(usdc.allowance(address(engine), address(aqua)), 0);
    }

    function testSellAfterPriceMovesUpPaysMoreThanPaid() public {
        (uint256 id, Pricing.Preview memory p) = buy(alice, 1, 1, 55e16);
        buy(bob, 1, 1, 75e16);
        uint256 refund = sell(alice, id);
        assertGt(refund, p.totalPaymentUsdc);
    }

    function testSoldPositionCannotBeClaimedOrSoldAgain() public {
        (uint256 id,) = buy(alice, 1, 1, 6e17);
        sell(alice, id);
        vm.warp(closesAt);
        vm.prank(resolver);
        engine.resolve(0, 1);
        vm.prank(address(engine));
        positions.transferFrom(address(engine), alice, id);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(LopmmEngine.AlreadyClaimed.selector, id));
        engine.claim(id);
    }

    function testMultiEventPositionIsHeldToResolution() public {
        (uint256 id,) = buy(alice, 3, 3, 4e17);
        vm.startPrank(alice);
        positions.approve(address(router), id);
        bytes memory data = sellTraits(engine.stateVersion(), 0);
        vm.expectRevert(abi.encodeWithSelector(LopmmEngine.NotSellable.selector, id));
        router.swap(order, address(positions), address(usdc), id, data);
        vm.stopPrank();
    }

    function testOnlyTheHolderCanSell() public {
        (uint256 id,) = buy(alice, 1, 1, 6e17);
        vm.prank(alice);
        positions.setApprovalForAll(address(router), true);
        vm.prank(bob);
        bytes memory data = sellTraits(engine.stateVersion(), 0);
        vm.expectRevert(abi.encodeWithSelector(LopmmEngine.NotSellable.selector, id));
        router.swap(order, address(positions), address(usdc), id, data);
    }

    function testStaleVersionAndMinimumOutProtectTheSeller() public {
        (uint256 id,) = buy(alice, 1, 1, 6e17);
        uint64 version = engine.stateVersion();
        (uint256 quoted,) = lensQuote(id);
        buy(bob, 1, 0, 55e16);
        vm.startPrank(alice);
        positions.approve(address(router), id);
        vm.expectRevert(
            abi.encodeWithSelector(LopmmEngine.StaleState.selector, version, version + 1)
        );
        router.swap(order, address(positions), address(usdc), id, sellTraits(version, quoted));
        vm.expectRevert();
        router.swap(order, address(positions), address(usdc), id, sellTraits(version + 1, quoted));
        vm.stopPrank();
    }

    function testClosedEventCannotBeSold() public {
        (uint256 id,) = buy(alice, 1, 1, 6e17);
        vm.warp(closesAt);
        vm.startPrank(alice);
        positions.approve(address(router), id);
        bytes memory data = sellTraits(engine.stateVersion(), 0);
        vm.expectRevert(abi.encodeWithSelector(LopmmEngine.EventNotOpen.selector, 0));
        router.swap(order, address(positions), address(usdc), id, data);
        vm.stopPrank();
    }

    function testUniswapOnlyModeBlocksAquaSells() public {
        (uint256 id,) = buy(alice, 1, 1, 6e17);
        vm.prank(operator);
        engine.setVenue(1, address(this));
        vm.startPrank(alice);
        positions.approve(address(router), id);
        bytes memory data = sellTraits(engine.stateVersion(), 0);
        vm.expectRevert(LopmmEngine.VenueDisabled.selector);
        router.swap(order, address(positions), address(usdc), id, data);
        vm.stopPrank();
    }

    function testFuzzRoundTripNeverProfits(uint256 seed) public {
        uint256 requested = 52e16 + (seed % 30e16);
        uint8 side = uint8(seed >> 128) & 1;
        (uint256 id, Pricing.Preview memory p) = buy(alice, 1, side, requested);
        uint256 refund = sell(alice, id);
        assertLe(refund, p.totalPaymentUsdc);
        assertLe(refund, p.maximumPayoutUsdc);
    }

    function testLensRejectsMultiEventBooks() public {
        LopmmEngineLens lens = engine.lens();
        uint128[] memory book = new uint128[](4);
        uint256[] memory payouts = new uint256[](4);
        Pricing.Config memory config = engine.config();
        vm.expectRevert(LopmmEngineLens.NotSellable.selector);
        lens.previewSell(config, book, payouts);
    }
}
