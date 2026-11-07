// SPDX-License-Identifier: LicenseRef-Degensoft-SwapVM-1.1
pragma solidity 0.8.30;

import {Aqua} from "aqua/src/Aqua.sol";
import {IAqua} from "aqua/src/interfaces/IAqua.sol";
import {AquaSwapVMRouter} from "swap-vm/src/routers/AquaSwapVMRouter.sol";
import {LopmmPricing as Pricing} from "../../src/lopmm/LopmmPricing.sol";
import {LopmmEngine} from "../../src/engine/LopmmEngine.sol";
import {VertigoPositions} from "../../src/engine/VertigoPositions.sol";
import {EngineFixture} from "./LopmmEngine.t.sol";

/// @dev The graded target rule on the real stock AquaSwapVMRouter: after the owner switches an
/// engine, multi-event payouts rise in equal steps with the number of correct legs.
contract GradedTargetsTest is EngineFixture {
    function setUp() public {
        IAqua local = IAqua(address(new Aqua()));
        deploy(
            local,
            new AquaSwapVMRouter(
                address(local), address(0xBEEF), address(this), "Vertigo SwapVM", "1.0.2"
            )
        );
    }

    function matches(uint256 j, uint256 s, uint256 legs) internal pure returns (uint256 m) {
        for (uint256 i; i < legs; i++) {
            if ((j >> i) & 1 == (s >> i) & 1) m++;
        }
    }

    function testOnlyOwnerSwitchesOnce() public {
        vm.prank(alice);
        vm.expectRevert(LopmmEngine.Unauthorized.selector);
        engine.enableGradedTargets();
        buy(alice, 1, 1, 6e17);
        uint64 version = engine.stateVersion();
        vm.prank(operator);
        engine.enableGradedTargets();
        assertTrue(engine.gradedTargets());
        assertEq(engine.gradedFromVersion(), version);
        vm.prank(operator);
        vm.expectRevert(LopmmEngine.InvalidConfiguration.selector);
        engine.enableGradedTargets();
    }

    function testParlayPaysInEqualStepsByCorrectLegs() public {
        vm.prank(operator);
        engine.enableGradedTargets();
        Pricing.Bounds memory b = engine.bounds(7, 7);
        assertTrue(b.available);
        uint256 requested = (b.minimumPaidWad + uint256(b.maximumWad)) / 2;
        (uint256 id, Pricing.Preview memory p) = buy(alice, 7, 7, requested);
        uint256[] memory payouts = positions.position(id).payoutsWad;
        // All wrong pays least, all right pays most, and every pattern with the same number of
        // correct legs pays the same: equal steps (to a few WAD quanta of rounding).
        uint256[4] memory byMatches;
        for (uint256 j; j < 8; j++) {
            uint256 m = matches(j, 7, 3);
            if (byMatches[m] == 0) byMatches[m] = payouts[j];
            assertApproxEqAbs(payouts[j], byMatches[m], 1e6);
        }
        assertEq(byMatches[0], payouts[0]);
        assertLt(byMatches[0], byMatches[1]);
        assertLt(byMatches[1], byMatches[2]);
        assertLt(byMatches[2], byMatches[3]);
        uint256 step = byMatches[1] - byMatches[0];
        assertApproxEqRel(byMatches[2] - byMatches[1], step, 1e12);
        assertApproxEqRel(byMatches[3] - byMatches[2], step, 1e12);
        assertEq(engine.reservedUsdc(), p.maximumPayoutUsdc);
    }

    function testEarlierPositionsKeepTheirPayouts() public {
        Pricing.Bounds memory b = engine.bounds(7, 7);
        (uint256 before,) = buy(alice, 7, 7, b.minimumPaidWad + 5e16);
        uint256[] memory stored = positions.position(before).payoutsWad;
        // Proportional rule: every non-chosen pattern pays the same (to rounding quanta).
        for (uint256 j = 1; j < 7; j++) {
            assertApproxEqAbs(stored[j], stored[0], 1e6);
        }
        vm.prank(operator);
        engine.enableGradedTargets();
        buy(bob, 7, 7, engine.bounds(7, 7).minimumPaidWad + 2e16);
        uint256[] memory after_ = positions.position(before).payoutsWad;
        for (uint256 j; j < 8; j++) {
            assertEq(after_[j], stored[j]);
        }
    }

    function testGradedAfterCorrelatedLegacyTradeCanKeepABasePayout() public {
        buy(alice, 3, 3, 5e17);
        vm.prank(operator);
        engine.enableGradedTargets();
        Pricing.Bounds memory b = engine.bounds(7, 7);
        (Pricing.Preview memory p,,) =
            engine.previewOrder(7, 7, (b.minimumPaidWad + uint256(b.maximumWad)) / 2);
        assertGt(p.payoutsWad[0], 1e12, "historical book offsets leave a real base payout");
        uint256 step = p.payoutsWad[1] - p.payoutsWad[0];
        for (uint256 j; j < 8; j++) {
            assertApproxEqAbs(p.payoutsWad[j], p.payoutsWad[0] + matches(j, 7, 3) * step, 1e6);
        }
    }

    function testSingleEventOrdersAreUnchanged() public {
        (Pricing.Preview memory proportional,,) = engine.previewOrder(1, 1, 6e17);
        Pricing.Bounds memory before = engine.bounds(1, 1);
        vm.prank(operator);
        engine.enableGradedTargets();
        (Pricing.Preview memory graded,,) = engine.previewOrder(1, 1, 6e17);
        Pricing.Bounds memory after_ = engine.bounds(1, 1);
        assertEq(keccak256(abi.encode(graded)), keccak256(abi.encode(proportional)));
        assertEq(after_.maximumWad, before.maximumWad);
    }

    function testBoundsMaximumIsExactlyFeasible() public {
        vm.prank(operator);
        engine.enableGradedTargets();
        Pricing.Bounds memory b = engine.bounds(7, 7);
        (Pricing.Preview memory top,,) = engine.previewOrder(7, 7, uint256(b.maximumWad));
        assertEq(uint8(top.status), uint8(Pricing.Status.Priced));
        vm.expectRevert(Pricing.InvalidTarget.selector);
        engine.previewOrder(7, 7, uint256(b.maximumWad) + 1);
    }
}
