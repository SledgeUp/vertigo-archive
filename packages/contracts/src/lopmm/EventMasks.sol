// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

library EventMasks {
    error InvalidSelection();

    function count(uint16 mask) internal pure returns (uint256 n) {
        while (mask != 0) {
            mask &= mask - 1;
            n++;
        }
    }

    function validate(uint16 mask, uint8 events) internal pure returns (uint256 n) {
        if (events == 0 || events > 8 || mask == 0 || uint256(mask) >= (uint256(1) << events)) {
            revert InvalidSelection();
        }
        n = count(mask);
        if (n > 3) revert InvalidSelection();
    }

    function subsets(uint16 mask, uint8 events) internal pure returns (uint16[] memory result) {
        uint256 n = validate(mask, events);
        result = new uint16[]((uint256(1) << n) - 1);
        uint256 index = 0;
        for (uint16 subset = mask; subset != 0; subset = (subset - 1) & mask) {
            result[index++] = subset;
        }
        for (uint256 i = 1; i < result.length; i++) {
            uint16 value = result[i];
            uint256 size = count(value);
            uint256 j = i;
            while (
                j > 0
                    && (count(result[j - 1]) > size
                        || (count(result[j - 1]) == size && result[j - 1] > value))
            ) {
                result[j] = result[j - 1];
                j--;
            }
            result[j] = value;
        }
    }

    /// @notice Lowest event ID is the most significant outcome bit.
    function restrict(uint16 mask, uint256 pattern, uint16 subset)
        internal
        pure
        returns (uint256 out)
    {
        if (subset == 0 || (subset & mask) != subset || pattern >= uint256(1) << count(mask)) {
            revert InvalidSelection();
        }
        uint256 cursor = count(mask);
        for (uint16 bit = 1; bit <= 128; bit <<= 1) {
            if ((mask & bit) == 0) continue;
            cursor--;
            if ((subset & bit) != 0) out = out * 2 + ((pattern >> cursor) & 1);
        }
    }

    function marginal(uint16 mask, uint256[] memory target, uint16 subset)
        internal
        pure
        returns (uint256[] memory out)
    {
        out = new uint256[](uint256(1) << count(subset));
        for (uint256 p; p < target.length; p++) {
            out[restrict(mask, p, subset)] += target[p];
        }
    }
}
