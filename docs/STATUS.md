# Vertigo implementation status

## Completed in this application slice

- pnpm workspace, exact dependency pins, shared application-side interface proposal.
- Reference-fixture Explore/slip/payout/position/claim flow, persistent SQLite state, distinct fresh rounds.
- Exact decimal token conversions, stale/expired quote rejection, bounded fixture spend, immutable results, Void demo claim and double-claim/owner checks.
- Wallet signature authentication and expiring HTTP-only sessions.
- World v4 signing/verification module with context/environment/signal checks, consumed nonce and duplicate-wallet binding; real proof not tested.
- IDKit widget wired to the backend when configured.
- ENS direct read/prepare-write helper, actual wallet permission simulation and receipt check; actual namespace not tested.
- Responsive UI, public WebSocket snapshot notifications and polling.
- Local browser verified: two selected events, four payout rows, sample identity, position, unresolved-claim rejection, controlled outcomes, successful single claim.

## Gates

M0: application-side interfaces/scaffolding present; A still needs to review/sign off on the actual contract boundary.
M1: technical integration code present, but real World credential, owned ENS namespace, selected execution adapter and CRE broadcast remain unproven.
B0: working.
B1: server/client boundary and stubbed tests complete; actual portal/device verification pending configuration.
B2: record read/write tools ready; registration, role delegation, live transactions and expiry proof pending.
B3: core fixture screens working; real quote/trade/claim provider pending.
B4: durable application state and notifications working; blockchain log indexer not implemented.
Later squads/voting/treasury/bots/scoring: not implemented.

## Current setup limits

Node 24 is required for built-in SQLite. Local web 3000, API 4000, both loopback only.
No deployment was performed. No secrets were created or printed. The reconciled source is prepared for the shared main branch.
World real setup requires root .env credentials. ENS requires RPC plus a controlled resolver/name. A supplies live engine/gate/client/manifest.

## Verification

22 automated tests passed across six suites. TypeScript workspace checks and Next production build passed. Browser checks at 390px and 1440px found no horizontal overflow; fixture round rollover preserved prior positions and claims. Screenshot: docs/screenshots/first-build.jpg. The tests validate fixture workflow and security boundaries with explicit upstream stubs; they are not a real World/ENS or Solidity verification.

## Reconciliation with Engineer A main commit 429bf64

Preserved protocol/math/CRE/bot scaffolds, Foundry config, execution spike template, protocol design and CI. Retained the working application and integration-boundary tests. Shared runtime constants and ResolutionState from A remain exported alongside application types. Contract ABI stays draft. Standardized Node 24+ / pnpm 11.18.0, src/app routes, exact dependencies and combined checks. Both parents remain in merge history; no protocol implementation or live integration is inferred from scaffolding.
