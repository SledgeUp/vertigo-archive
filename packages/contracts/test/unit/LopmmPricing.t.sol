// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {Test} from "forge-std/Test.sol";
import {LopmmPricing as Pricing} from "../../src/lopmm/LopmmPricing.sol";
import {LopmmQuoter} from "../../src/lopmm/LopmmQuoter.sol";
import {EventMasks as Masks} from "../../src/lopmm/EventMasks.sol";
import {WadMath as Fixed} from "../../src/lopmm/WadMath.sol";

contract ArithmeticHarness {
    function ln(uint256 x) external pure returns (int256) {
        return Fixed.lnWad(x);
    }

    function exp(int256 x) external pure returns (uint256) {
        return Fixed.expWad(x);
    }

    function floor(int256 x, int256 y) external pure returns (int256) {
        return Fixed.floorDiv(x, y);
    }

    function allocate(uint256[] memory weights, uint256 total)
        external
        pure
        returns (uint256[] memory)
    {
        return Fixed.apportion(weights, total);
    }

    function quote(uint256[] memory q, uint256 b) external pure returns (uint256[] memory) {
        return Fixed.quote(q, b);
    }
}

contract LopmmPricingTest is Test {
    LopmmQuoter internal quoter;
    ArithmeticHarness internal math;
    Pricing.Config internal config;

    function setUp() public {
        quoter = new LopmmQuoter();
        math = new ArithmeticHarness();
        config = Pricing.Config(8, 1e18, 0, 2e16);
    }

    function empty(uint16 mask) internal view returns (uint128[][] memory books) {
        uint16[] memory selected = Masks.subsets(mask, config.eventCount);
        books = new uint128[][](selected.length);
        for (uint256 k; k < books.length; k++) {
            books[k] = new uint128[](uint256(1) << Masks.count(selected[k]));
        }
    }

    function values4(uint256 a, uint256 b, uint256 c, uint256 d)
        internal
        pure
        returns (uint256[] memory v)
    {
        v = new uint256[](4);
        v[0] = a;
        v[1] = b;
        v[2] = c;
        v[3] = d;
    }

    function testV1ExactOwnBlockCostsPayoutsAndRepeatedTarget() public view {
        uint256[] memory target = values4(1e17, 2e17, 2e17, 5e17);
        Pricing.Preview memory p = quoter.previewDistribution(config, 3, empty(3), target);
        assertEq(p.costWad, 1070441411701413369);
        assertEq(p.premiumUsdc, 1070442);
        assertEq(p.costsWad[0], 510825623765990683);
        assertEq(p.deltasWad[2][0], 154150679827258304);
        assertEq(p.deltasWad[2][3], 68992871486951451);
        assertEq(p.quoteAfterWad, target);
        assertEq(p.subsets[0], 1);
        assertEq(p.subsets[1], 2);
        assertEq(p.subsets[2], 3);
        Pricing.Preview memory again =
            quoter.previewDistribution(config, 3, p.nextBlocksWad, target);
        assertTrue(again.noOp);
        assertEq(again.costWad, 0);
        assertEq(keccak256(abi.encode(again.nextBlocksWad)), keccak256(abi.encode(p.nextBlocksWad)));
    }

    function testV2FixedTruthSequenceAndRepeat() public view {
        Pricing.Preview memory first =
            quoter.previewDistribution(config, 3, empty(3), values4(25e16, 25e16, 15e16, 35e16));
        uint128[][] memory books = empty(7);
        books[0] = first.nextBlocksWad[0];
        books[1] = first.nextBlocksWad[1];
        books[3] = first.nextBlocksWad[2];
        uint256[] memory truth = new uint256[](8);
        truth[0] = 20e16;
        truth[1] = 5e16;
        truth[2] = 10e16;
        truth[3] = 15e16;
        truth[4] = 5e16;
        truth[5] = 10e16;
        truth[6] = 5e16;
        truth[7] = 30e16;
        Pricing.Preview memory second = quoter.previewDistribution(config, 7, books, truth);
        assertApproxEqAbs(first.costWad, 510825623765990100, 1000);
        assertApproxEqAbs(second.costWad, 1578666253767346400, 2000);
        int256 worst = type(int256).min;
        for (uint256 p; p < 8; p++) {
            int256 loss = int256(second.payoutsWad[p] + first.payoutsWad[p >> 1])
                - int256(first.costWad + second.costWad);
            if (loss > worst) worst = loss;
        }
        assertApproxEqAbs(worst, 906240396020654000, 2000);
        Pricing.Preview memory again =
            quoter.previewDistribution(config, 7, second.nextBlocksWad, truth);
        assertTrue(again.noOp);
        assertEq(again.costWad, 0);
    }

    function testV3FeeAndPartialMatchScenarioTable() public view {
        Pricing.Config memory feeConfig = config;
        feeConfig.feeBps = 30;
        Pricing.Preview memory p = quoter.previewOrder(feeConfig, 3, empty(3), 3, 5e17);
        assertApproxEqAbs(p.costWad, 1098612288668109691, 10);
        assertEq(p.premiumUsdc, 1098613);
        assertEq(p.feeUsdc, 3296);
        assertEq(p.totalPaymentUsdc, 1101909);
        for (uint256 i; i < 3; i++) {
            assertApproxEqAbs(p.payoutsWad[i], 693147180559945309, 10);
        }
        assertApproxEqAbs(p.payoutsWad[3], 1791759469228055001, 10);
        assertEq(p.netUsdc[0], int256(p.payoutsUsdc[0]) - 1101909);
    }

    function testConsumerNoOpAfterConnectedRepricingDoesNotChargeReconciliation() public view {
        Pricing.Preview memory pair =
            quoter.previewDistribution(config, 3, empty(3), values4(4e17, 1e17, 1e17, 4e17));
        uint128[][] memory single = new uint128[][](1);
        single[0] = pair.nextBlocksWad[0];
        uint256[] memory target = new uint256[](2);
        target[0] = 2e17;
        target[1] = 8e17;
        Pricing.Preview memory changed = quoter.previewDistribution(config, 1, single, target);
        pair.nextBlocksWad[0] = changed.nextBlocksWad[0];
        uint256[] memory current = quoter.quote(config, 3, pair.nextBlocksWad);
        Pricing.Preview memory noOp =
            quoter.previewOrder(config, 3, pair.nextBlocksWad, 3, current[3]);
        assertEq(noOp.costWad, 0);
        assertEq(uint8(noOp.status), uint8(Pricing.Status.NoOp));
        assertEq(
            keccak256(abi.encode(noOp.nextBlocksWad)), keccak256(abi.encode(pair.nextBlocksWad))
        );
        Pricing.Preview memory reroute =
            quoter.previewDistribution(config, 3, pair.nextBlocksWad, current);
        assertEq(reroute.costWad, 631908214619539599);
    }

    function testFreshThreeLegTargetCapAndInvalidRequestedProbability() public {
        Pricing.Bounds memory bound = quoter.bounds(config, 7, empty(7), 7);
        assertEq(bound.maximumWad, 86e16);
        vm.expectRevert(Pricing.InvalidTarget.selector);
        quoter.previewOrder(config, 7, empty(7), 7, 98e16);
        Pricing.Preview memory p = quoter.previewOrder(config, 7, empty(7), 7, 86e16);
        assertEq(p.targetWad[7], 86e16);
        for (uint256 i; i < 7; i++) {
            assertEq(p.targetWad[i], 2e16);
        }
        vm.expectRevert(Pricing.InvalidTarget.selector);
        quoter.previewOrder(config, 7, empty(7), 7, type(uint256).max);
    }

    function testNoncontiguousMasksAndAllVoidAssignmentsUseStoredShares() public view {
        Pricing.Preview memory p = quoter.previewOrder(config, 37, empty(37), 5, 6e17);
        uint16[7] memory expected = [uint16(1), 4, 32, 5, 33, 36, 37];
        for (uint256 k; k < 7; k++) {
            assertEq(p.subsets[k], expected[k]);
        }
        assertEq(Masks.restrict(37, 5, 33), 3);
        for (uint8 a; a < 3; a++) {
            for (uint8 b; b < 3; b++) {
                for (uint8 c; c < 3; c++) {
                    uint8[] memory outcomes = new uint8[](3);
                    outcomes[0] = a;
                    outcomes[1] = b;
                    outcomes[2] = c;
                    uint256 payout = quoter.settle(p.payoutsWad, outcomes);
                    assertLe(payout, p.maximumPayoutUsdc);
                }
            }
        }
        uint8[] memory allVoid = new uint8[](3);
        allVoid[0] = 2;
        allVoid[1] = 2;
        allVoid[2] = 2;
        uint256 sum;
        for (uint256 i; i < 8; i++) {
            sum += p.payoutsWad[i];
        }
        assertEq(quoter.settle(p.payoutsWad, allVoid), sum / (8e12));
    }

    function testInfeasibleRippleStillAllowsUnchangedConsumerOrder() public {
        Pricing.Preview memory triple = quoter.previewOrder(config, 7, empty(7), 7, 86e16);
        uint128[][] memory single = new uint128[][](1);
        single[0] = triple.nextBlocksWad[0];
        Pricing.Preview memory move = quoter.previewOrder(config, 1, single, 1, 98e16);
        triple.nextBlocksWad[0] = move.nextBlocksWad[0];
        uint256[] memory current = quoter.quote(config, 7, triple.nextBlocksWad);
        Pricing.Bounds memory interval = quoter.bounds(config, 7, triple.nextBlocksWad, 7);
        assertFalse(interval.available);
        Pricing.Preview memory unchanged =
            quoter.previewOrder(config, 7, triple.nextBlocksWad, 7, current[7]);
        assertEq(unchanged.totalPaymentUsdc, 0);
        assertTrue(unchanged.noOp);
        vm.expectRevert(Pricing.InvalidTarget.selector);
        quoter.previewOrder(config, 7, triple.nextBlocksWad, 7, current[7] + 1000);
    }

    function testPricingGasReport() public {
        uint128[][] memory one = empty(1);
        uint128[][] memory two = empty(3);
        uint128[][] memory three = empty(7);
        uint256 start = gasleft();
        Pricing.Preview memory a = quoter.previewOrder(config, 1, one, 1, 7e17);
        uint256 singleGas = start - gasleft();
        start = gasleft();
        Pricing.Preview memory b = quoter.previewOrder(config, 3, two, 3, 5e17);
        uint256 pairGas = start - gasleft();
        start = gasleft();
        Pricing.Preview memory c = quoter.previewOrder(config, 7, three, 7, 6e17);
        uint256 tripleGas = start - gasleft();
        assertGt(a.costWad, 0);
        assertGt(b.costWad, 0);
        assertGt(c.costWad, 0);
        emit log_named_uint("single-leg stateless pricing call", singleGas);
        emit log_named_uint("two-leg stateless pricing call", pairGas);
        emit log_named_uint("three-leg stateless pricing call", tripleGas);
    }

    function testInvalidConfigMasksAndBlocksRejectWithoutTruncation() public {
        Pricing.Config memory bad = config;
        bad.liquidityWad = 1;
        vm.expectRevert(Pricing.InvalidConfig.selector);
        quoter.previewOrder(bad, 1, empty(1), 1, 7e17);
        vm.expectRevert(Masks.InvalidSelection.selector);
        quoter.quote(config, 0, new uint128[][](0));
        vm.expectRevert(Pricing.InvalidBlocks.selector);
        quoter.quote(config, 3, new uint128[][](0));
        uint128[][] memory books = empty(1);
        books[0][0] = 1;
        books[0][1] = 1;
        vm.expectRevert(Pricing.InvalidBlocks.selector);
        quoter.quote(config, 1, books);
        vm.expectRevert(Pricing.InvalidTarget.selector);
        quoter.previewOrder(config, 1, empty(1), 2, 7e17);
    }

    function testMathDomainExactAllocationAndSignedFloor() public {
        assertEq(math.floor(-5, 2), -3);
        assertEq(math.floor(5, 2), 2);
        assertEq(math.ln(1e18), 0);
        assertEq(math.exp(0), 1e18);
        uint256[] memory weights = new uint256[](3);
        weights[0] = 1;
        weights[1] = 1;
        weights[2] = 1;
        uint256[] memory shares = math.allocate(weights, 1e18);
        assertEq(shares[0], 333333333333333334);
        assertEq(shares[1], 333333333333333333);
        vm.expectRevert(Fixed.InvalidMathInput.selector);
        math.ln(0);
        vm.expectRevert(Fixed.NumericDomain.selector);
        math.exp(37e18);
        uint256[] memory q = new uint256[](2);
        q[1] = 37e18;
        vm.expectRevert(Fixed.NumericDomain.selector);
        math.quote(q, 1e18);
    }

    function testMicrotokenLiquidityIsClassifiedDust() public view {
        Pricing.Config memory thin = config;
        thin.liquidityWad = 1e12;
        thin.feeBps = 30;
        Pricing.Preview memory p = quoter.previewOrder(thin, 1, empty(1), 1, 7e17);
        assertEq(p.premiumUsdc, 1);
        assertEq(p.feeUsdc, 1);
        assertEq(uint8(p.status), uint8(Pricing.Status.Dust));
        assertEq(p.payoutsUsdc[0], 0);
        assertEq(p.payoutsUsdc[1], 0);
    }

    function testQuoterWithinDeploymentLimit() public view {
        assertLe(address(quoter).code.length, 24576);
    }

    function testFuzz_LogExpRoundTrip(uint64 input) public view {
        uint256 x = uint256(input) + 1;
        int256 logarithm = math.ln(x);
        if (logarithm < -36e18) return;
        assertApproxEqAbs(math.exp(logarithm), x, x * 8 / 1e18 + 16);
    }
}
