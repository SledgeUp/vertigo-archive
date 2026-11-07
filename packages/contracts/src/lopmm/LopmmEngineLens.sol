// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {WadMath as Fixed} from "./WadMath.sol";
import {LopmmPricing as Pricing} from "./LopmmPricing.sol";

/// @notice Pure pricing executed for LopmmEngine, which would otherwise exceed the contract size
/// limit: the LopmmPricing calls the engine makes, plus sell-back pricing for single-event
/// positions. Stateless; the engine passes its authoritative books and config on every call.
/// @dev A single-event position bought exactly one own-block delta, equal to its stored payouts,
/// so selling removes those shares from the same block: the LMSR inverse of the purchase. The
/// gross refund is the cost-function drop, rounded down to collateral units; the fee rounds up.
/// Because cost(q) - cost(q - payout) <= max(payout), a refund never exceeds the position's
/// reserved maximum payout. Multi-event positions spread their purchase over lower-order blocks
/// that their payouts cannot be split back into, so they are held to resolution.
contract LopmmEngineLens {
    error NotSellable();
    error BelowFloor();

    function quote(Pricing.Config memory config, uint16 mask, uint128[][] memory books)
        external
        pure
        returns (uint256[] memory)
    {
        return Pricing.quote(config, mask, books);
    }

    /// @param graded true for the graded (linear partial-match) target rule.
    function bounds(uint256[] memory currentQuote, uint8 side, uint256 floor, bool graded)
        external
        pure
        returns (Pricing.Bounds memory)
    {
        return graded
            ? Pricing.gradedBounds(currentQuote, side, floor)
            : Pricing.bounds(currentQuote, side, floor);
    }

    function settle(uint256[] memory payoutsWad, uint8[] memory outcomes)
        external
        pure
        returns (uint256)
    {
        return Pricing.settle(payoutsWad, outcomes);
    }

    // =============================================================================================
    // ★ LOPMM PRICING 1/2 · previewOrder: THE FULL-TRADE (every buy, both quotes and swaps)
    //   Called by the engine's _trade (1inch touchpoint 3b, and the Uniswap hook) with the
    //   engine's authoritative books. Steps inside Pricing.previewOrder:
    //     1. Quote the leg-set's book: own block + every lower-order block (softmax over b).
    //     2. Build the target belief from (side, requested p): proportional or graded rule;
    //        an infeasible p reverts (never clamped).
    //     3. Sub-trades, smallest leg-set first (7 for three legs): shares Δ = b·ln(target) − score,
    //        shifted so Δ ≥ 0 (buy-only realization), cost = C(after) − C(before).
    //     4. Premium = ⌈Σ cost⌉, fee = ⌈premium · feeBps⌉, payouts per outcome = Σ Δ bought,
    //        next blocks canonicalized (gauge shift), max payout rounded up for the reserve.
    //   Pure and stateless: the engine writes nextBlocksWad and mints the NFT only on commit.
    // =============================================================================================
    /// @notice Encodes LopmmEngine.previewOrder's return data from the engine's state.
    function previewOrder(
        Pricing.Config memory config,
        uint16 mask,
        uint128[][] memory books,
        uint8 side,
        uint256 requestedWad,
        uint64 version,
        uint256 positionId,
        bool graded
    ) external pure returns (Pricing.Preview memory, uint64, uint256) {
        return (
            Pricing.previewOrder(config, mask, books, side, requestedWad, graded),
            version,
            positionId
        );
    }

    // =============================================================================================
    // ★ LOPMM PRICING 2/2 · previewSell: EXACT LMSR INVERSE (single-event sell-back)
    //   Called by the engine's _sell (1inch touchpoint 3a, and the Uniswap hook's sell branch).
    //     shift  = max(0, payout − book)        keeps the book non-negative; C(x + s) = C(x) + s
    //     after  = book + shift − payout        the position's shares leave its own block
    //     refund = ⌊C(before) + shift − C(after)⌋ − ⌈fee⌉
    //   C is 1-Lipschitz, so refund ≤ max payout: a sale only ever frees reserve. A sale that would
    //   push a price below the floor reverts. Returns the canonical next book for the engine.
    // =============================================================================================
    function previewSell(
        Pricing.Config memory config,
        uint128[] memory book,
        uint256[] memory payoutsWad
    ) external pure returns (uint256 refundUsdc, uint256 feeUsdc, uint128[] memory nextBook) {
        if (book.length != 2 || payoutsWad.length != 2) revert NotSellable();
        uint256[] memory before = new uint256[](2);
        uint256 shift;
        for (uint256 p; p < 2; p++) {
            before[p] = book[p];
            if (payoutsWad[p] > before[p] && payoutsWad[p] - before[p] > shift) {
                shift = payoutsWad[p] - before[p];
            }
        }
        // cost(x + s) == cost(x) + s, so the shifted book prices the same move without negatives.
        uint256[] memory afterSale = new uint256[](2);
        for (uint256 p; p < 2; p++) {
            afterSale[p] = before[p] + shift - payoutsWad[p];
        }
        uint256 drop = Fixed.cost(before, config.liquidityWad) + shift
            - Fixed.cost(afterSale, config.liquidityWad);
        uint256 gross = drop / Pricing.TOKEN_SCALE;
        feeUsdc = Fixed.ceilDiv(gross * config.feeBps, 10000);
        if (gross <= feeUsdc) revert NotSellable();
        refundUsdc = gross - feeUsdc;

        uint256[] memory quoteAfter = Fixed.quote(afterSale, config.liquidityWad);
        if (quoteAfter[0] < config.floorWad || quoteAfter[1] < config.floorWad) {
            revert BelowFloor();
        }
        uint256 offset = afterSale[0] < afterSale[1] ? afterSale[0] : afterSale[1];
        nextBook = new uint128[](2);
        for (uint256 p; p < 2; p++) {
            uint256 value = afterSale[p] - offset;
            if (value > type(uint128).max) revert NotSellable();
            nextBook[p] = uint128(value);
        }
    }
}
