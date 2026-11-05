// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {SafeCast} from "@openzeppelin/contracts/utils/math/SafeCast.sol";

/// @notice Bounded integer arithmetic matching @vertigo/lopmm-core. No external calls.
library WadMath {
    using SafeCast for uint256;
    using SafeCast for int256;
    uint256 internal constant WAD = 1e18;
    uint256 internal constant TOKEN_SCALE = 1e12;
    uint256 internal constant PRECISION = 1e36;
    int256 internal constant LN2 = 693147180559945309417232121458176568;
    int256 internal constant MAX_SPREAD = 36e18;
    error InvalidMathInput();
    error NumericDomain();

    function floorDiv(int256 a, int256 b) internal pure returns (int256) {
        if (b <= 0) revert InvalidMathInput();
        int256 quotient = a / b;
        return a < 0 && a % b != 0 ? quotient - 1 : quotient;
    }

    function ceilDiv(uint256 a, uint256 b) internal pure returns (uint256) {
        if (b == 0) revert InvalidMathInput();
        return a / b + (a % b == 0 ? 0 : 1);
    }

    function lnWad(uint256 value) internal pure returns (int256) {
        if (value == 0) revert InvalidMathInput();
        uint256 x = value * 1e18;
        int256 power = 0;
        while (x < PRECISION) {
            x *= 2;
            power--;
        }
        while (x >= 2 * PRECISION) {
            x /= 2;
            power++;
        }
        uint256 z = (x - PRECISION) * PRECISION / (x + PRECISION);
        // This intermediate truncation is part of the exact cross-language arithmetic policy.
        // forge-lint: disable-next-line(divide-before-multiply)
        uint256 square = z * z / PRECISION;
        uint256 term = z;
        uint256 sum = z;
        for (uint256 denominator = 3; term != 0; denominator += 2) {
            // Retain the same truncation after each series multiplication as TypeScript.
            // forge-lint: disable-next-line(divide-before-multiply)
            term = term * square / PRECISION;
            sum += term / denominator;
        }
        // sum is bounded by ln(2)/2 * 1e36 after range reduction.
        // sum contains the deliberately quantized series terms; do not reorder its divisions.
        // forge-lint: disable-next-line(divide-before-multiply)
        return floorDiv((2 * sum).toInt256() + power * LN2, 1e18);
    }

    function expWad(int256 value) internal pure returns (uint256) {
        if (value < -MAX_SPREAD || value > MAX_SPREAD) revert NumericDomain();
        int256 input = value * 1e18;
        int256 power = floorDiv(input, LN2);
        uint256 remainder = (input - power * LN2).toUint256();
        uint256 term = PRECISION;
        uint256 sum = term;
        for (uint256 n = 1; term != 0; n++) {
            term = term * remainder / (PRECISION * n);
            sum += term;
        }
        uint256 scaled = power >= 0
            ? sum * (uint256(1) << power.toUint256())
            : sum / (uint256(1) << (-power).toUint256());
        return scaled / 1e18;
    }

    function apportion(uint256[] memory weights, uint256 total)
        internal
        pure
        returns (uint256[] memory parts)
    {
        if (weights.length == 0 || weights.length > 8 || total > WAD) {
            revert InvalidMathInput();
        }
        uint256 sum = 0;
        for (uint256 i = 0; i < weights.length; i++) {
            if (weights[i] == 0 || weights[i] > WAD) revert InvalidMathInput();
            sum += weights[i];
        }
        parts = new uint256[](weights.length);
        uint256[] memory remainders = new uint256[](weights.length);
        bool[] memory used = new bool[](weights.length);
        uint256 assigned = 0;
        for (uint256 i = 0; i < weights.length; i++) {
            parts[i] = weights[i] * total / sum;
            remainders[i] = weights[i] * total % sum;
            assigned += parts[i];
        }
        for (uint256 left = total - assigned; left != 0; left--) {
            uint256 best = 0;
            bool found = false;
            for (uint256 i = 0; i < weights.length; i++) {
                if (!used[i] && (!found || remainders[i] > remainders[best])) {
                    best = i;
                    found = true;
                }
            }
            used[best] = true;
            parts[best]++;
        }
    }

    function distribution(uint256[] memory values, uint256 minimum) internal pure {
        if (values.length < 2 || values.length > 8) revert InvalidMathInput();
        uint256 sum = 0;
        for (uint256 i = 0; i < values.length; i++) {
            if (values[i] < minimum || values[i] > WAD) revert InvalidMathInput();
            sum += values[i];
        }
        if (sum != WAD) revert InvalidMathInput();
    }

    function weightsFor(uint256[] memory q, uint256 liquidity)
        private
        pure
        returns (uint256[] memory weights, uint256 maximum)
    {
        if (q.length < 2 || q.length > 8 || liquidity == 0) revert InvalidMathInput();
        uint256 minimum = q[0];
        maximum = q[0];
        for (uint256 i = 0; i < q.length; i++) {
            // Seven stored blocks plus one paid own-block delta, before canonicalization.
            if (q[i] > 8 * uint256(type(uint128).max)) revert NumericDomain();
            if (q[i] > maximum) maximum = q[i];
            if (q[i] < minimum) minimum = q[i];
        }
        if ((maximum - minimum) * WAD > 36e18 * liquidity) revert NumericDomain();
        weights = new uint256[](q.length);
        for (uint256 i = 0; i < q.length; i++) {
            weights[i] = expWad(
                floorDiv((q[i].toInt256() - maximum.toInt256()) * 1e18, liquidity.toInt256())
            );
        }
    }

    function quote(uint256[] memory q, uint256 liquidity)
        internal
        pure
        returns (uint256[] memory result)
    {
        (uint256[] memory weights,) = weightsFor(q, liquidity);
        result = apportion(weights, WAD);
        distribution(result, 1);
    }

    function cost(uint256[] memory q, uint256 liquidity) internal pure returns (uint256) {
        (uint256[] memory weights, uint256 maximum) = weightsFor(q, liquidity);
        uint256 sum = 0;
        for (uint256 i = 0; i < weights.length; i++) {
            sum += weights[i];
        }
        return maximum + floorDiv(liquidity.toInt256() * lnWad(sum), 1e18).toUint256();
    }
}
