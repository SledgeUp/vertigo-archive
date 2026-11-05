# Protocol design boundary

Draft; implement and measure before treating this as a finalized ABI.

Each public/squad engine owns separate pricing and protected funds. Event identity
is engine-local. A selected set reads its own and all nonempty subset blocks;
connections follow event identity, not a topic label or an invented correlation score.
Supported initial selections: one to three distinct open events in one engine.

Trades update subsets by size then mask. Charge each own-block update after lower
updates, issue only purchased deltas, and store them per position. Price ripple
never changes old holdings. Internal values use WAD; six-decimal payment rounds
up and final payout rounds down. Correct target feasibility/no-change behavior
before committing to budget inversion. Review difference bounds versus gauge shifts.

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
