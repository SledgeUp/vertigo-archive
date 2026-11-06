# Protocol design boundary

> Historical design reference. Some future-tense architecture and fixture descriptions below belong to the initial implementation stage. Use [How Vertigo works](../HOW_VERTIGO_WORKS.md) for the current deployed design; source types and ABIs define the actual interfaces.


Draft; implement and measure before treating this as a finalized ABI.

Each public/squad engine owns separate pricing and protected funds. Event identity
is engine-local. A selected set reads its own and all nonempty subset blocks;
connections follow event identity, not a topic label or an invented correlation score.
Supported initial selections: one to three distinct open events in one engine.

Trades update subsets by size then mask. Charge each own-block update after lower
updates, issue only purchased deltas, and store them per position. Price ripple
never changes old holdings. Internal values use WAD; six-decimal payment rounds
up and final payout rounds down. Target feasibility and no-change behavior are implemented in the TypeScript model;
see PRICING.md. Budget inversion uses a bounded grid because a monotonicity
counterexample rules out general binary search. Solidity parity remains pending. Review difference bounds versus gauge shifts.

Payment, state changes, allowance consumption, reserve updates and position creation
must be atomic. Registered adapters must prove wallet authorization. Enforce exact
state-version protection, deadline and fee-inclusive max payment. Reserve each
open position's maximum scenario payout; actual funds cover liabilities, fees and
buffer. Claims use stored deltas once, not current quote state.

Void is outcome 2 only after resolution. Average stored payouts over binary
completions of Void legs with known outcomes fixed, then round once. Preserve
final results independent of ENS expiry. Main-plan section 20 defines voting,
allowances, treasury and objective source-failure policy.

Open implementation decisions: meaningful SwapVM position representation, adapter
call order, exact storage/math limits, fee accounting/buffer, signed request/domain,
ENS payload/report encodings and bounded lifecycle APIs. Record each decision and
its validation in this document as work lands. Admin powers must never override
final results, spend protected liabilities or bypass identity checks.

## Decision: position token as SwapVM output (2026-11-05)

Stock SwapVM v1.0.2 requires `amountOut > 0` and settles output with
`IERC20(tokenOut).safeTransferFrom(maker, to, amountOut)` through Aqua `pull`.
Each position is an ERC-721 (`VertigoPositions`) holding its full record onchain;
the trade is exact-out with `amountOut` equal to the position ID, so the ERC-20
call moves exactly that token (shared `transferFrom` selector; Aqua's SafeERC20
accepts empty return data from a contract). The engine is maker and Extruction
target, so the unmodified router is used. Claims follow token ownership.
See `packages/contracts/src/engine/README.md` and `LopmmEngine.t.sol`.

## Pricing package handoff

See [PRICING.md](PRICING.md) for the implemented fixed-point model, target policy,
rounding, numeric limits and discrete budget search. The source plan's monotonic
cost assertion is disproven for the adopted current-book proportional target
path. Do not freeze an API/ABI that assumes bisection or silently clamped pStar.
