# Solidity LOPMM pricing

Implemented in `packages/contracts/src/lopmm`, on
`codex/engine-a-solidity-pricing`, based on `origin/main` (20f1f06).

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

## Reproducible validation

From the root, `pnpm contracts:test` builds the TS core, generates 10,000 inputs
and expected ABI hashes, then runs Foundry. `pnpm check` includes this path.
Generated binary batches and their checksummed manifest are ignored artifacts;
regenerate them before invoking `forge test` directly on a fresh checkout.

Seed 20261106 covers event counts 1–8 and leg counts 1–3: 6,667 distribution
previews and 3,333 consumer-order previews, including 1,126 no-ops. One hundred
Foundry batches compare every preview field exactly, including paid deltas,
canonical next books, effective quotes, rounded payments and all scenario payouts.
Unit tests cover V1–V3, impossible targets, invalid domains, dust, connected
repricing, noncontiguous masks, all 27 three-leg resolution combinations and
log/exp fuzz round trips. Parity measures agreement with TS; the separate
70-digit Decimal reference remains the independent numerical accuracy check.

## Execution limits and next integration

Measured pure pricing calls cost about 160k gas for one leg, 557k for two and
2.45m for three (exact measurements in the validation report). This includes the
quoter call/ABI overhead, but excludes storage writes, collateral movement,
position creation, signatures and SwapVM execution. Optimize only while
preserving the parity suite.

The quoter runtime is about 10.2 KB. The existing router is already about
20.5 KB: do not assume both can be inlined within EIP-170's 24,576-byte limit.
Keep a thin custom SwapVM instruction and a separately designed engine boundary.
Numerical parity does not implement that instruction, production custody or the
application provider. Team B's application remains explicitly in fixture mode.
