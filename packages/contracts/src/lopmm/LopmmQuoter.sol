// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {LopmmPricing} from "./LopmmPricing.sol";

/// @notice Stateless calculation utility; supplied books are not authenticated engine state.
/// @dev Does not transfer tokens, issue positions, resolve events or authorize claims.
contract LopmmQuoter {
    function previewDistribution(
        LopmmPricing.Config memory config,
        uint16 mask,
        uint128[][] memory books,
        uint256[] memory target
    ) external pure returns (LopmmPricing.Preview memory) {
        return LopmmPricing.previewDistribution(config, mask, books, target);
    }

    function previewOrder(
        LopmmPricing.Config memory config,
        uint16 mask,
        uint128[][] memory books,
        uint8 side,
        uint256 requested
    ) external pure returns (LopmmPricing.Preview memory) {
        return LopmmPricing.previewOrder(config, mask, books, side, requested);
    }

    function quote(LopmmPricing.Config memory config, uint16 mask, uint128[][] memory books)
        external
        pure
        returns (uint256[] memory)
    {
        return LopmmPricing.quote(config, mask, books);
    }

    function bounds(
        LopmmPricing.Config memory config,
        uint16 mask,
        uint128[][] memory books,
        uint8 side
    ) external pure returns (LopmmPricing.Bounds memory) {
        return LopmmPricing.bounds(LopmmPricing.quote(config, mask, books), side, config.floorWad);
    }

    function settle(uint256[] memory payoutsWad, uint8[] memory outcomes)
        external
        pure
        returns (uint256)
    {
        return LopmmPricing.settle(payoutsWad, outcomes);
    }
}
