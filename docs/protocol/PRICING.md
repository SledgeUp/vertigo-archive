# LOPMM pricing implementation and target policy

The TypeScript reference and Solidity implementation are integrated into deployed engines. This document specifies the arithmetic policy; the plain-language explanation is [How Vertigo works](../HOW_VERTIGO_WORKS.md).

## State, amounts and ordering

Use bigint WAD for probabilities, shares, liquidity and internal cost. No binary
floating-point money. APIs return raw six-decimal collateral integers as bigint;
use formatUnits(value, 6) for whole-token display and stringify bigints at JSON
boundaries. Engine identity and state versions accompany every preview.

Support 1–8 events per engine and 1–3 selected legs. Lowest event ID is the most
significant outcome bit. Process nonempty subsets by size, then mask; three legs
issue 26 flattened delta entries across seven subtrades. A book aggregates its
own and matching lower-order pricing blocks. Charge only the own-block paid move;
connected repricing never changes the purchased shares of historical positions.

Stored blocks are canonicalized by subtracting their minimum after calculating
purchased deltas and cost. This removes accumulated uniform offsets without
changing prices. Receipts retain the original purchased deltas. Gauge changes
are not extra purchases or refunds. The source mechanism is LOPMM v3 §4:
https://arxiv.org/html/2607.18299v3#S4

Integer log/exp use 36-decimal intermediate series and range reduction. Stable
softmax subtracts maximum aggregate. The supported spread is at most 36*b rather
than an absolute Q/b cap. Liquidity must be at least 10^12 WAD units (one microtoken)
and at most uint128.max/1024; purchased entries and canonical blocks fit uint128.
These are TS model limits, not a proof of Solidity gas/numeric compatibility.

## Q1: legacy proportional targets; reject instead of clamping

Let q be the exactly WAD-normalized current selected-book quote, s the chosen
pattern, e the floor (default 0.02), and R = WAD - q[s]. For a paid order:

- Pin the selected pattern to requested p; allocate WAD-p across other patterns
  proportionally to q[j]. Use largest remainders, ties by pattern index, to make
  integer entries sum exactly to WAD while leaving the selected entry unchanged.
- Require every new target entry >=e. A conservative exact-integer upper bound is
  pMax = WAD - ceil(e*R/min(q[j] for j!=s)). Require p>=e and an increase beyond
  the no-change tolerance. Reject targets outside the interval; never silently
  substitute another probability or renormalize clipped entries.
- Fresh three-leg book: maximum 0.86, with seven other entries 0.02. Requesting
  0.98 is unavailable; the previous code silently produced 0.875 instead.
- Return requestedProbabilityWad, effectiveProbabilityWad and quoteAfterWad;
  report any fixed-point allocation difference honestly.

An unchanged consumer order is explicitly a no-op with no state/version change,
shares, premium or fee. Requests within eight probability-WAD quanta of current
are also no-ops, absorbing at most one normalization quantum per outcome. Display
the actual effective probability. Paid targets start strictly above that band.

This distinction matters beyond the old clamp: after a correlated pair trade and
an A-only update, routing the current pair distribution back through its subsets
charges about 0.6319082146195388 tokens even with no clamping. The consumer no-op
must therefore bypass the full-trade route. The low-level distribution API still
performs the paper-style full route and is intended for research/simulation.

The floor is guaranteed for the submitted paid full target, not every future
related book after unpaid repricing. If a later quote has entries below the floor,
unchanged previews remain free, but an increasing paid path may be unavailable.
Expose that result; do not invent liquidity or change probabilities behind the UI.

## Q1b: graded (linear) targets for multi-event orders (2026-11-07)

The proportional rule above raises only the chosen pattern and scales every other pattern by the
same factor, so every non-chosen outcome of a parlay paid the same. Engines that switch with the
owner's one-time `enableGradedTargets()` use the graded rule for orders priced at or after their
`gradedFromVersion` (all deployer-owned Sepolia engines are switched):

- Pin the chosen pattern to the requested p, as before. Let m_j count the legs pattern j gets
  right. The other entries are proportional to q_j·w^{m_j}, where w ≥ 1 solves
  q_s·w^k = p·Σ_j q_j·w^{m_j} (a fixed 96-step integer bisection) and the weights are distributed
  over WAD − p with the same largest-remainder allocation.
- Since LMSR payouts are ≈ b·ln(t_j/q_j), payouts rise in equal steps with the number of correct
  legs, apart from integer rounding. All-wrong pays only WAD rounding dust on a fresh book,
  but historical subset-book offsets can leave a positive common base. Example (fresh b=100,
  fee=30 bps, 3-leg YYY, p=0.15): 0 / 12.548152 / 25.096305 / 37.644458 vTEST for
  0 / 1 / 2 / 3 correct, after six-decimal rounding; payment 19.470540.
  Counterexample to a universal zero base: proportional AB Yes/Yes at p=0.5 on a fresh b=100
  book, then graded ABC Yes/Yes/Yes at the midpoint of its bounds, pays approximately
  16.64 / 51.70 / 86.76 / 121.82. The mixed-history regression in `market.test.mjs` preserves
  this behavior. See [reconciliation evidence](../qa/graded-reconciliation.json).
- Infeasible orders are rejected, never clamped. The feasible maximum is the largest p whose graded
  target keeps every entry at or above the floor, found by a fixed 64-step bisection; it is lower
  than the proportional maximum on a fresh book because the all-wrong pattern reaches the floor sooner
  (three legs: 0.386716604939951228, versus 0.86 with proportional targets).
- Single-event orders are identical under both rules, so sales and their history are unaffected.
- Stored position payouts never change; history replay prices each order with the rule in force
  at its state version.

The TS (`gradedTargetOrNull`, `gradedTargetBounds`) and Solidity (`LopmmPricing.gradedTarget`,
`gradedBounds`) implementations share every integer step; the parity suite checks 1,657 graded
orders and their feasible maxima exactly.

## Budget conversion: do not use binary search

A deterministic counterexample is committed at
packages/lopmm-core/test/fixtures/nonmonotonic.json. After its eight full trades,
mask 11 (events 0,1,3), selected pattern 4 has these increasing targets:

| Target | Premium before token rounding |
| --- | --- |
| 0.163691561625263200 | 0.4713514574511767 |
| 0.166807649593061630 | 0.4501443970670994 |

Thus no-change correction and feasible normalization do not establish monotonic
cost. This is a consumer-target adapter counterexample, not a claim the paper
asserts this stake-to-target rule.

findAffordableTarget scans a fixed grid from highest probability downwards:
128 candidates by default, configurable 2–1024, spanning minimum paid target to
maximum feasible target including endpoints. It returns the highest affordable
priced candidate on that grid with fee-inclusive payment <= budget. It does not
claim the continuous optimum, and can return null even if a between-grid order
would fit. Return method, candidate count, evaluated count and continuousOptimum=false.
No-op/dust candidates are excluded. B must not label this as globally optimal or
replace the search with bisection without a new, validated execution policy.

## Cost, fees and final settlement

Premium = ceil(internal cost / 10^12). Fee = ceil(premiumRaw*feeBps/10000).
Total payment includes both. This fee rounding policy is shared with Solidity; it is not an instruction to double-charge a SwapVM fee.
Each scenario payout sums purchased subset shares, then rounds down once to the
six-decimal unit. Net = payout - total payment. Reserve view rounds the maximum
scenario's WAD payout up as a conservative bound.

Preview status distinguishes no-op, dust (zero cost or every rounded payout zero),
and priced. Simulation trade methods can apply previews for numerical experiments;
production execution must reject no-op/dust and enforce event/cap/reserve/quote-version
checks. It must never accept externally supplied nextSnapshot as authoritative.

Void settlement averages stored payouts over all binary completions of Void legs,
with known legs fixed. Round only the final average down once. Fees remain paid;
it is not a premium refund. All 27 three-leg No/Yes/Void combinations are checked.

## Validation and limits of this handoff

V1–V3, connected repricing, repeated orders, noncontiguous masks/mixed sides,
normalization/floor boundaries, immutable receipts, detached previews, rounding,
Void, canonical offset removal and nonmonotonic budget behavior are covered.

The independent Python Decimal oracle uses 70-digit precision and derives deltas
from log(target/current-quote) ratios, rather than repeating TS own-block subtraction.
10,000 seeded full trades across 1–8 events and up to three legs agree within 1e-9
in quotes/cost/shares, with identical rounded premiums, fees and scenario payouts.
This validates TS against a reference. The subsequent Solidity port passes 10,000
exact comparisons; see [Solidity pricing](SOLIDITY_PRICING.md).
Numerical parity does not establish a general solvency theorem or strategic-trader safety. Current integration and public execution evidence are documented in [the main guide](../HOW_VERTIGO_WORKS.md).
