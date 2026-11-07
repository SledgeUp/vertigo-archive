// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {SafeCast} from "@openzeppelin/contracts/utils/math/SafeCast.sol";

import {WadMath as Fixed} from "./WadMath.sol";
import {EventMasks as Masks} from "./EventMasks.sol";

/// @notice Pure selected-book calculation. No token custody, authorization or stored engine state.
library LopmmPricing {
    using SafeCast for uint256;
    using SafeCast for int256;
    uint256 internal constant WAD = 1e18;
    uint256 internal constant TOKEN_SCALE = 1e12;
    /// @dev Graded rule (see gradedTarget): tilt bracket, tilt and bound bisection steps. These
    /// match packages/lopmm-core/src/target.ts exactly.
    uint256 internal constant GRADED_MAX_TILT = 1_000_000e18;
    uint256 internal constant GRADED_TILT_ITERATIONS = 96;
    uint256 internal constant GRADED_BOUND_ITERATIONS = 64;
    enum Status {
        NoOp,
        Dust,
        Priced
    }

    struct Config {
        uint8 eventCount;
        uint128 liquidityWad;
        uint16 feeBps;
        uint64 floorWad;
    }

    struct Bounds {
        uint256 currentWad;
        uint256 minimumPaidWad;
        int256 maximumWad;
        bool available;
    }

    struct Preview {
        uint16[] subsets;
        uint256[] targetWad;
        uint256[] quoteAfterWad;
        uint128[][] deltasWad;
        uint128[][] nextBlocksWad;
        uint256[] costsWad;
        uint256 costWad;
        uint256 premiumUsdc;
        uint256 feeUsdc;
        uint256 totalPaymentUsdc;
        uint256[] payoutsWad;
        uint256[] payoutsUsdc;
        int256[] netUsdc;
        uint256 maximumPayoutUsdc;
        bool noOp;
        Status status;
    }
    error InvalidConfig();
    error InvalidBlocks();
    error InvalidTarget();
    error ShareOverflow();
    error NegativeCost();
    error InvalidOutcome();

    function validate(Config memory config, uint16 mask, uint128[][] memory blocks)
        private
        pure
        returns (uint16[] memory selected)
    {
        if (
            config.liquidityWad < TOKEN_SCALE || config.liquidityWad > type(uint128).max / 1024
                || config.feeBps > 10000 || config.floorWad == 0
                || uint256(config.floorWad) * 8 >= WAD
        ) revert InvalidConfig();
        selected = Masks.subsets(mask, config.eventCount);
        if (blocks.length != selected.length) revert InvalidBlocks();
        for (uint256 k = 0; k < selected.length; k++) {
            if (blocks[k].length != uint256(1) << Masks.count(selected[k])) revert InvalidBlocks();
            bool zero = false;
            for (uint256 i = 0; i < blocks[k].length; i++) {
                if (blocks[k][i] == 0) zero = true;
            }
            if (!zero) revert InvalidBlocks();
        }
    }

    function lower(uint256 k, uint16[] memory selected, uint128[][] memory blocks)
        private
        pure
        returns (uint256[] memory out)
    {
        uint16 mask = selected[k];
        out = new uint256[](uint256(1) << Masks.count(mask));
        for (uint256 j = 0; j < k; j++) {
            if ((selected[j] & mask) != selected[j]) continue;
            for (uint256 p = 0; p < out.length; p++) {
                out[p] += blocks[j][Masks.restrict(mask, p, selected[j])];
            }
        }
    }

    function aggregate(uint256 k, uint16[] memory selected, uint128[][] memory blocks)
        private
        pure
        returns (uint256[] memory q)
    {
        q = lower(k, selected, blocks);
        for (uint256 p = 0; p < q.length; p++) {
            q[p] += blocks[k][p];
        }
    }

    function quote(Config memory config, uint16 mask, uint128[][] memory blocks)
        internal
        pure
        returns (uint256[] memory)
    {
        uint16[] memory selected = validate(config, mask, blocks);
        return Fixed.quote(aggregate(selected.length - 1, selected, blocks), config.liquidityWad);
    }

    function bounds(uint256[] memory currentQuote, uint8 side, uint256 floor)
        internal
        pure
        returns (Bounds memory result)
    {
        Fixed.distribution(currentQuote, 1);
        if (side >= currentQuote.length || floor == 0 || floor * currentQuote.length >= WAD) {
            revert InvalidTarget();
        }
        uint256 least = WAD;
        for (uint256 i = 0; i < currentQuote.length; i++) {
            if (i != side && currentQuote[i] < least) least = currentQuote[i];
        }
        result.currentWad = currentQuote[side];
        result.minimumPaidWad = result.currentWad + 9 > floor ? result.currentWad + 9 : floor;
        result.maximumWad =
            1e18 - Fixed.ceilDiv(floor * (WAD - result.currentWad), least).toInt256();
        result.available = result.maximumWad >= result.minimumPaidWad.toInt256();
    }

    function isNoChange(uint256 current, uint256 requested) internal pure returns (bool) {
        return requested > 0 && requested < WAD
            && (current > requested ? current - requested : requested - current) <= 8;
    }

    function buildTarget(
        uint256[] memory currentQuote,
        uint8 side,
        uint256 requested,
        uint256 floor
    ) internal pure returns (uint256[] memory target, bool unchanged) {
        Bounds memory interval = bounds(currentQuote, side, floor);
        if (isNoChange(interval.currentWad, requested)) return (currentQuote, true);
        if (
            requested >= WAD || !interval.available || requested < interval.minimumPaidWad
                || requested.toInt256() > interval.maximumWad
        ) revert InvalidTarget();
        uint256[] memory others = new uint256[](currentQuote.length - 1);
        uint256 index = 0;
        for (uint256 i = 0; i < currentQuote.length; i++) {
            if (i != side) others[index++] = currentQuote[i];
        }
        others = Fixed.apportion(others, WAD - requested);
        target = new uint256[](currentQuote.length);
        index = 0;
        for (uint256 i = 0; i < target.length; i++) {
            target[i] = i == side ? requested : others[index++];
        }
        Fixed.distribution(target, floor);
    }

    function matchingLegs(uint256 j, uint256 s, uint256 legs) private pure returns (uint256) {
        uint256 diff = (j ^ s) & ((uint256(1) << legs) - 1);
        uint256 n = 0;
        for (; diff != 0; diff &= diff - 1) {
            n++;
        }
        return legs - n;
    }

    function powWad(uint256 w, uint256 m) private pure returns (uint256 r) {
        r = WAD;
        for (uint256 i = 0; i < m; i++) {
            r = r * w / WAD;
        }
    }

    function tiltHigh(uint256[4] memory groups, uint256 legs, uint256 qs, uint256 p, uint256 w)
        private
        pure
        returns (bool)
    {
        uint256 sum = 0;
        uint256 power = WAD;
        for (uint256 m = 0; m <= legs; m++) {
            sum += groups[m] * power;
            if (m < legs) power = power * w / WAD;
        }
        return qs * power * WAD >= p * sum;
    }

    /// @notice Graded (linear) target: t_s = p and t_j ∝ q_j · w^{m_j} for the others, where m_j
    /// counts the legs pattern j gets right and w >= 1 solves q_s·w^k = p·Σ q_j·w^{m_j}. LMSR
    /// payouts then rise in equal steps with the number of correct legs. Returns ok = false
    /// instead of reverting when infeasible, so bounds can search with it.
    function gradedTarget(uint256[] memory q, uint8 side, uint256 p, uint256 floor)
        internal
        pure
        returns (bool ok, uint256[] memory target)
    {
        uint256 n = q.length;
        uint256 legs = 0;
        while ((uint256(1) << legs) < n) {
            legs++;
        }
        if ((uint256(1) << legs) != n || legs == 0 || legs > 3 || side >= n || p == 0 || p >= WAD) {
            return (false, target);
        }
        uint256[4] memory groups;
        for (uint256 j = 0; j < n; j++) {
            groups[matchingLegs(j, side, legs)] += q[j];
        }
        uint256 qs = q[side];
        if (!tiltHigh(groups, legs, qs, p, GRADED_MAX_TILT)) return (false, target);
        uint256 lo = WAD;
        uint256 hi = GRADED_MAX_TILT;
        for (uint256 i = 0; i < GRADED_TILT_ITERATIONS; i++) {
            uint256 mid = (lo + hi) / 2;
            if (tiltHigh(groups, legs, qs, p, mid)) hi = mid;
            else lo = mid;
        }
        uint256[] memory weights = new uint256[](n - 1);
        uint256 largest = 0;
        uint256 index = 0;
        for (uint256 j = 0; j < n; j++) {
            if (j == side) continue;
            weights[index] = q[j] * powWad(hi, matchingLegs(j, side, legs)) / WAD;
            if (weights[index] > largest) largest = weights[index];
            index++;
        }
        uint256 scale = largest / WAD + 1;
        for (uint256 i = 0; i < weights.length; i++) {
            weights[i] /= scale;
            if (weights[i] == 0) return (false, target);
        }
        uint256[] memory others = Fixed.apportion(weights, WAD - p);
        target = new uint256[](n);
        index = 0;
        for (uint256 j = 0; j < n; j++) {
            target[j] = j == side ? p : others[index++];
            if (target[j] < floor) return (false, target);
        }
        ok = true;
    }

    function buildGradedTarget(
        uint256[] memory currentQuote,
        uint8 side,
        uint256 requested,
        uint256 floor
    ) internal pure returns (uint256[] memory target, bool unchanged) {
        if (currentQuote.length == 2) {
            return buildTarget(currentQuote, side, requested, floor);
        }
        Bounds memory interval = bounds(currentQuote, side, floor);
        if (isNoChange(interval.currentWad, requested)) return (currentQuote, true);
        if (requested < interval.minimumPaidWad) revert InvalidTarget();
        bool ok;
        (ok, target) = gradedTarget(currentQuote, side, requested, floor);
        if (!ok) revert InvalidTarget();
        Fixed.distribution(target, floor);
    }

    /// @notice Feasible paid interval under the graded rule: the proportional minimum, and the
    /// largest p whose graded target keeps every entry at or above the floor.
    function gradedBounds(uint256[] memory currentQuote, uint8 side, uint256 floor)
        internal
        pure
        returns (Bounds memory result)
    {
        result = bounds(currentQuote, side, floor);
        if (currentQuote.length == 2) return result;
        uint256 minimum = result.minimumPaidWad;
        (bool feasible,) = minimum < WAD
            ? gradedTarget(currentQuote, side, minimum, floor)
            : (false, new uint256[](0));
        if (!feasible) {
            result.maximumWad = minimum.toInt256() - 1;
            result.available = false;
            return result;
        }
        uint256 lo = minimum;
        uint256 hi = WAD - floor * (currentQuote.length - 1) + 1;
        for (uint256 i = 0; i < GRADED_BOUND_ITERATIONS && hi - lo > 1; i++) {
            uint256 mid = (lo + hi) / 2;
            (bool ok,) = gradedTarget(currentQuote, side, mid, floor);
            if (ok) lo = mid;
            else hi = mid;
        }
        result.maximumWad = lo.toInt256();
        result.available = true;
    }

    function start(uint16[] memory selected, uint128[][] memory blocks, uint256[] memory target)
        private
        pure
        returns (Preview memory result)
    {
        result.subsets = selected;
        result.targetWad = target;
        result.deltasWad = new uint128[][](selected.length);
        result.nextBlocksWad = new uint128[][](selected.length);
        result.costsWad = new uint256[](selected.length);
        for (uint256 k = 0; k < selected.length; k++) {
            result.deltasWad[k] = new uint128[](blocks[k].length);
            result.nextBlocksWad[k] = new uint128[](blocks[k].length);
            for (uint256 p = 0; p < blocks[k].length; p++) {
                result.nextBlocksWad[k][p] = blocks[k][p];
            }
        }
    }

    function route(Config memory config, uint16 mask, Preview memory result) private pure {
        for (uint256 k = 0; k < result.subsets.length; k++) {
            uint256[] memory t = Masks.marginal(mask, result.targetWad, result.subsets[k]);
            uint256[] memory low = lower(k, result.subsets, result.nextBlocksWad);
            uint128[] memory old = result.nextBlocksWad[k];
            int256[] memory raw = new int256[](t.length);
            int256 minimum = type(int256).max;
            for (uint256 p = 0; p < t.length; p++) {
                raw[p] = Fixed.floorDiv(
                        uint256(config.liquidityWad).toInt256() * Fixed.lnWad(t[p]), 1e18
                    ) - low[p].toInt256() - uint256(old[p]).toInt256();
                if (raw[p] < minimum) minimum = raw[p];
            }
            uint256[] memory before = new uint256[](t.length);
            uint256[] memory afterMove = new uint256[](t.length);
            uint256[] memory updated = new uint256[](t.length);
            uint256 offset = type(uint256).max;
            for (uint256 p = 0; p < t.length; p++) {
                uint256 delta = (raw[p] - minimum).toUint256();
                if (delta > type(uint128).max) revert ShareOverflow();
                result.deltasWad[k][p] = delta.toUint128();
                before[p] = low[p] + old[p];
                afterMove[p] = before[p] + delta;
                updated[p] = uint256(old[p]) + delta;
                if (updated[p] < offset) offset = updated[p];
            }
            uint256 costBefore = Fixed.cost(before, config.liquidityWad);
            uint256 costAfter = Fixed.cost(afterMove, config.liquidityWad);
            if (costAfter < costBefore) revert NegativeCost();
            result.costsWad[k] = costAfter - costBefore;
            for (uint256 p = 0; p < t.length; p++) {
                uint256 value = updated[p] - offset;
                if (value > type(uint128).max) revert ShareOverflow();
                result.nextBlocksWad[k][p] = value.toUint128();
            }
        }
    }

    function finish(Config memory config, uint16 mask, Preview memory result) private pure {
        result.noOp = true;
        for (uint256 k = 0; k < result.subsets.length; k++) {
            result.costWad += result.costsWad[k];
            for (uint256 p = 0; p < result.deltasWad[k].length; p++) {
                if (result.deltasWad[k][p] != 0) result.noOp = false;
            }
        }
        result.premiumUsdc = Fixed.ceilDiv(result.costWad, TOKEN_SCALE);
        result.feeUsdc = Fixed.ceilDiv(result.premiumUsdc * config.feeBps, 10000);
        result.totalPaymentUsdc = result.premiumUsdc + result.feeUsdc;
        result.quoteAfterWad = Fixed.quote(
            aggregate(result.subsets.length - 1, result.subsets, result.nextBlocksWad),
            config.liquidityWad
        );
        result.payoutsWad = new uint256[](result.targetWad.length);
        result.payoutsUsdc = new uint256[](result.targetWad.length);
        result.netUsdc = new int256[](result.targetWad.length);
        uint256 maximum = 0;
        bool roundedPayout = false;
        for (uint256 p = 0; p < result.targetWad.length; p++) {
            for (uint256 k = 0; k < result.subsets.length; k++) {
                result.payoutsWad[
                    p
                ] += result.deltasWad[k][Masks.restrict(mask, p, result.subsets[k])];
            }
            result.payoutsUsdc[p] = result.payoutsWad[p] / TOKEN_SCALE;
            result.netUsdc[p] =
                result.payoutsUsdc[p].toInt256() - result.totalPaymentUsdc.toInt256();
            if (result.payoutsWad[p] > maximum) maximum = result.payoutsWad[p];
            if (result.payoutsUsdc[p] != 0) roundedPayout = true;
        }
        result.maximumPayoutUsdc = Fixed.ceilDiv(maximum, TOKEN_SCALE);
        result.status = result.noOp
            ? Status.NoOp
            : (result.costWad == 0 || !roundedPayout) ? Status.Dust : Status.Priced;
    }

    function previewDistribution(
        Config memory config,
        uint16 mask,
        uint128[][] memory blocks,
        uint256[] memory target
    ) internal pure returns (Preview memory result) {
        uint16[] memory selected = validate(config, mask, blocks);
        if (target.length != uint256(1) << Masks.count(mask)) revert InvalidTarget();
        Fixed.distribution(target, config.floorWad);
        result = start(selected, blocks, target);
        route(config, mask, result);
        finish(config, mask, result);
    }

    function previewOrder(
        Config memory config,
        uint16 mask,
        uint128[][] memory blocks,
        uint8 side,
        uint256 requested
    ) internal pure returns (Preview memory result) {
        return previewOrder(config, mask, blocks, side, requested, false);
    }

    /// @notice Order preview under the proportional rule or, with `graded`, the graded rule.
    function previewOrder(
        Config memory config,
        uint16 mask,
        uint128[][] memory blocks,
        uint8 side,
        uint256 requested,
        bool graded
    ) internal pure returns (Preview memory result) {
        uint16[] memory selected = validate(config, mask, blocks);
        uint256[] memory currentQuote =
            Fixed.quote(aggregate(selected.length - 1, selected, blocks), config.liquidityWad);
        (uint256[] memory target, bool unchanged) = graded
            ? buildGradedTarget(currentQuote, side, requested, config.floorWad)
            : buildTarget(currentQuote, side, requested, config.floorWad);
        result = start(selected, blocks, target);
        if (!unchanged) route(config, mask, result);
        finish(config, mask, result);
    }

    function settle(uint256[] memory payoutsWad, uint8[] memory outcomes)
        internal
        pure
        returns (uint256)
    {
        if (
            outcomes.length == 0 || outcomes.length > 3
                || payoutsWad.length != uint256(1) << outcomes.length
        ) revert InvalidOutcome();
        for (uint256 i = 0; i < outcomes.length; i++) {
            if (outcomes[i] > 2) revert InvalidOutcome();
        }
        uint256 total = 0;
        uint256 matches = 0;
        for (uint256 p = 0; p < payoutsWad.length; p++) {
            bool matched = true;
            for (uint256 i = 0; i < outcomes.length; i++) {
                if (outcomes[i] != 2 && outcomes[i] != ((p >> (outcomes.length - 1 - i)) & 1)) {
                    matched = false;
                }
            }
            if (matched) {
                total += payoutsWad[p];
                matches++;
            }
        }
        return total / (matches * TOKEN_SCALE);
    }
}
