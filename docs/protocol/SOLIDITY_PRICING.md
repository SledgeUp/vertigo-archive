# Solidity LOPMM pricing

Implemented in `packages/contracts/src/lopmm` and deployed through the engine/lens boundary. Updated for graded targets on 7 November 2026.

`WadMath` implements bounded log/exp and largest-remainder allocation;
`EventMasks` defines subset ordering and marginal projection; `LopmmPricing`
implements quotes, feasible targets, paid deltas, costs, canonical next books,
scenario payouts and No/Yes/Void settlement. `LopmmQuoter` exposes pure calls for
integration and testing. The deployed engine uses this arithmetic through LopmmEngineLens.

## Inputs and arithmetic

Supply only the selected subset books: one, three or seven arrays for one, two
or three legs. Order subsets by cardinality, then numeric mask. Each book has
2^popcount(mask) uint128 entries and must contain a zero canonical baseline.
The lowest event ID is the most significant outcome bit. Event count is 1–8.
Caller-supplied books are untrusted calculation inputs, not authoritative state.
The deployed engine loads and versions its own books and enforces collateral,
authorization, event lifecycle and payment bounds atomically.

Liquidity is WAD, between 1e12 and uint128.max/1024. Aggregate share spread is
bounded by 36 times liquidity. Probability and share arithmetic uses WAD;
log/exp use 36-decimal intermediates to preserve the TypeScript rounding policy.
Signed division floors explicitly. Narrowing casts are checked. Premium and fee
round up to six-decimal collateral units; scenario payouts round down only at
the final conversion. Reserve rounds maximum WAD payout up. Void averages over
consistent binary completions before final rounding; fees are retained.

Impossible targets revert rather than clamp. Unchanged consumer orders bypass
rerouting within eight probability-WAD quanta. Historical purchased deltas remain
immutable after canonical book changes. General cost monotonicity is disproven;
budget search stays offchain on the documented bounded candidate grid.

## Target rule and upgrade boundary

`LopmmEngineLens` receives the engine's graded flag. Both rule paths calculate their own target onchain; the API cannot supply an arbitrary payout table. `gradedTarget` solves the multiplier in 96 fixed integer steps; `gradedBounds` finds the feasible maximum in 64. Largest-remainder allocation matches TypeScript exactly. The subset-book cost and share route is unchanged.

Graded payouts increase by approximately equal increments per matching leg. A fresh book has only rounding dust at zero matches; previous correlated trades can leave a positive common base. See [policy and examples](PRICING.md#q1b-graded-linear-targets-for-multi-event-orders-2026-11-07). A one-time owner opt-in records `gradedFromVersion`, and history replay applies the correct rule to each pre-trade version. Existing NFT tables and single-event sale math remain unchanged.

## Reproducible validation

From the root, `pnpm contracts:test` builds the TS core, generates 10,000 inputs
and expected ABI hashes, then runs Foundry. `pnpm check` includes this path.
Generated binary batches and their checksummed manifest are ignored artifacts;
regenerate them before invoking `forge test` directly on a fresh checkout.

Seed 20261106 covers event counts 1–8 and leg counts 1–3: 6,667 distribution
previews and 3,333 consumer-order previews, including 1,086 no-ops and 1,657 graded orders with exact feasible maxima. One hundred
Foundry batches compare every preview field exactly, including paid deltas,
canonical next books, effective quotes, rounded payments and all scenario payouts.
Unit tests cover V1–V3, impossible targets, invalid domains, dust, connected
repricing, noncontiguous masks, all 27 three-leg resolution combinations and
log/exp fuzz round trips. Parity measures agreement with TS; the separate
70-digit Decimal reference remains the independent numerical accuracy check.

## Execution boundary and limits

Pricing remains in a separate deployed lens to keep the engine implementation within the runtime-size limit. Both the stock SwapVM Extruction route and Uniswap v4 custom-accounting hook enter the same engine and enforce its pricing, capacity and reserve checks. See [the full integration guide](../HOW_VERTIGO_WORKS.md).

Earlier pure proportional pricing gas measurements are historical and do not describe the added graded searches. The current test suite checks the upgraded execution paths, including a fork rehearsal of both venues. Numerical parity establishes arithmetic agreement, not a general economic safety theorem.
