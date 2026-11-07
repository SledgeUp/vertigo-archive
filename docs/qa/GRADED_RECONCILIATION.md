# Graded payouts and UX reconciliation — 7 November 2026

Merged A's graded payout upgrade with transaction notifications, the All squads portfolio, open-position counts, six-decimal payout/net displays and cross-pool sale/claim handling. Kept the new searchable squad selector, admin times and resolution sorting. Quotes identify their target rule; positions identify the rule at their purchase version. Both screens display the contract's real payout values.

## Verification

- `pnpm check` passed: structure and compatibility checks, types, three Next production builds, and **399 tests** (115 app/helpers, 226 contracts, 20 pricing, 38 SDK). Six optional fork suites were skipped in this default run.
- The contract parity suite passed 10,000 exact TS/Solidity cases, including 1,657 graded orders and their maximum targets. The pricing suite also passed 10,000 comparisons against the independent 70-digit Python reference.
- Ran the UniswapHookForkTest suite separately against Sepolia state: **15 passed, none skipped**, covering both venues, graded parlays, single-event sales, reserve release, resolution/claim, stale versions, wrong payments and authorization failures. All transactions were confined to the local fork.
- Added TS and Solidity regressions showing a positive base after a correlated legacy trade while preserving equal increments. Added API tests distinguishing purchases before/at the switch version without modifying stored payouts, and checking rule metadata for both quote venues.
- Read the live Mumbai flag and switch: graded enabled from state version **23**. Stored positions **22** and **23** have the expected graded tables. Public position **15** still has its original legacy payouts. Mumbai price replay reproduces live prices across the switch.
- A fresh read-only five-token Mumbai quote for events **5, 6, 7**, all Yes, at state version **25** returned payment **4.981797** and payout levels **0 / 3.30335 / 6.6067 / 9.91005**. `quoteByAmount` checked every WAD payout, fee, payment and version against the deployed contract at the pinned block. A one-token quote for the older 0/1/5 selection returned `AMOUNT_TOO_SMALL`; selections can have different minimum affordable costs.
- A final fetch also incorporated PR #34 (the larger globe, collateral/reserve summary and live markers). Web types and production build passed again, along with all 115 app/helper tests.
- Also merged PR #35, a documentation-only update for current implementation/lens addresses and the 1inch explainer. Clarified that its route description applies to 1inch, and linked its pricing summary to the current graded policy and base-payout caveat.
- Browser smoke checks: live markets and chart sheet load, choosing Yes adds the correct Mumbai event to the slip, Positions defaults to All squads, and disconnected-wallet actions remain disabled. The earlier notification QA is recorded in [the position/UX audit](POSITION_15_AND_UX.md). No fresh browser wallet signature or World proof was performed in this reconciliation.

Public read evidence: [graded-reconciliation.json](graded-reconciliation.json). Upgrade and trade receipts: [deployment manifest](../../deployments/11155111.json).

## Important limits

**Equal increments do not guarantee an all-wrong payout of zero on every existing book.** Fresh books have only rounding dust at zero matches. Earlier correlated trades can leave a common base through the subset-book offsets. A reproducible mixed-history case gives approximately 16.64 / 51.70 / 86.76 / 121.82. The UI and maths guides explain this and retain the actual purchased table. Enforcing a universal zero base would require another economic-policy change; this reconciliation does not alter deployed pricing contracts.

`praxxandraxxclub` remains proportional: the live flag on `0x0C41dEFfCfa8d2b53b5f44231321561C94d6b292` is false. Its owner can opt in once with `enableGradedTargets()`. This agent did not send that owner transaction. Existing NFTs keep their purchased terms after any future opt-in.
