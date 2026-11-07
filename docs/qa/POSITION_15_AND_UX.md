# Position 15 payout and portfolio QA

## What was verified

The screenshot position is public-engine NFT #15, owned/claimed by the wallet ending 03d2. Its stored payment is 9.952146 vTEST. Replaying every preceding purchase and sale in state-version order reproduces its payment and all eight purchased payouts exactly. The saved read-only result is [position-15-payout-audit.json](position-15-payout-audit.json).

| Scenario | Gross payout after six-decimal rounding | Net versus purchase cost |
|---|---:|---:|
| Any non-YYY row, including NNN | 8.509895 | −1.442251 |
| YYY | 18.078934 | +8.126788 |

The very small differences between the seven non-YYY raw WAD values disappear at the collateral's six-decimal precision. They are arithmetic rounding differences, not meaningful separate payout levels.

## Why this happens

The legacy proportional target rule used for this purchase raises the chosen joint outcome and scales all other outcome weights proportionally. In logarithmic pricing, all those other patterns therefore have the same aggregate log-ratio change. The lower-order and combination adjustments add together into approximately a common base payout plus an extra payout for the selected joint pattern. Intermediate book contributions can cancel: counting matching legs does not determine the final payout.

Thus this legacy consumer target rule is not a graded "one match earns less than two matches" payout rule. A partial payout is allowed, but not necessarily proportional to how many predictions match. NNN paying something is consistent with the bought payout table, and can still be a loss. The subsequent graded upgrade changes new purchases on opted-in engines and has its own parity and reserve tests. It gives equal increments per correct leg; a zero all-wrong payout is assured only for the demonstrated fresh-book cases, not all mixed histories. Existing NFTs retain their purchased terms. See [current policy](../protocol/PRICING.md#q1b-graded-linear-targets-for-multi-event-orders-2026-11-07) and [reconciliation evidence](graded-reconciliation.json).

## UX changes

- Fixed-position notifications report preparation, wallet approval, submission, confirmation and errors, with transaction links.
- World, voting, ENS publication and permission messages also use visible notifications.
- Authenticated portfolio aggregation reads every factory squad with bounded concurrency and all pages. Partial squad failures remain explicit rather than reporting an empty complete portfolio.
- Positions defaults to All squads. Numeric NFT IDs remain distinct across engines; sale and claim actions use each position's actual engine/NFT contract.
- The navbar counts open positions across squads, refreshing after wallet changes, transactions and periodically. An incomplete count is marked with a plus sign.
- Scenario displays show six-decimal gross payout and net gain/loss rather than long WAD decimals.

The actual all-squads service returned six positions, five open, without failed squads for the screenshot wallet. Evidence: [all-squads-portfolio.json](all-squads-portfolio.json). Browser checks covered the default all-squads view and visible progress notifications. No new wallet transaction was sent for this QA.
