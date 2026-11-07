# Vertigo implementation status

## Graded payout and UX reconciliation — 7 November 2026

Reconciled the graded upgrade with visible transaction notifications, All squads
portfolio aggregation and open-position counts. Preserved the searchable squad
picker and admin updates. Quotes and positions now distinguish graded and legacy
terms while showing only actual contract payouts. Both quote venues carry rule
metadata; position labels use the exact pre-trade switch boundary.

`pnpm check` passed: 399 tests, types, three Next production builds and the
10,000-case exact pricing parity suite. A separate Sepolia fork run passed all
15 venue tests, including graded buys through both routes, sales and claims.
Live Mumbai positions 22/23 and history replay checked; public position 15 keeps
its original table. A fresh five-token quote matched deployed pricing exactly.

Found and documented a limit in the new rule: equal increments are preserved,
but historical correlated books can leave a positive zero-match base. Added TS
and Solidity regressions for that case. praxxandraxxclub still needs its owner's
opt-in; no public transaction or wallet signature was sent during this work.
See [full reconciliation evidence](qa/GRADED_RECONCILIATION.md).

## Graded parlay payouts (2026-11-07)

Multi-event orders now pay in equal steps by correct legs (fresh-book all wrong ≈ 0; historic books may retain a base) instead
of one flat amount for every miss; see `docs/protocol/PRICING.md` §Q1b. New lens and engine
implementation deployed and verified, beacon upgraded, 12 engines switched (B's praxxandraxxclub
unchanged until its owner switches). Live proof on Mumbai: Uniswap parlay #22 and 1inch parlay #23
both pay 0 / ~1.95 / ~3.9 / ~5.85 vTEST for 0 / 1 / 2 / 3 correct legs. Price history stays
consistent across the switch. Receipts: `deployments/11155111.json` → `gradedTargets`.

## Portfolio and transaction feedback QA — 7 November 2026

Added a shared fixed-position notification system for preparation, wallet
confirmation, submission, receipt, success and failure messages, including ENS,
voting and permissions feedback. Positions defaults to All squads through a new
authenticated portfolio endpoint, with two concurrent squad readers, complete
pagination and explicit partial failures. The navbar receives the wallet's open
position count even on Explore. Wallet changes clear stale state; newer requests
supersede older responses. Cross-pool IDs, sale quotes, NFT approvals and claim
transactions stay bound to the actual position's engine and token contract.

Replayed public-engine position #15 from the historical state-version sequence:
payment and all eight payouts match the stored contract values exactly. Its
flat non-YYY payout is the legacy target policy, not a UI/table indexing bug.
Gross payout and net gain/loss now display at collateral precision. No payout
terms or pricing contracts changed. Explanation and evidence are in
[the QA report](qa/POSITION_15_AND_UX.md).

Checks passed: 390 tests (114 app/helpers, 220 contracts, 18 pricing, 38 SDK),
three production builds and types; six optional fork cases skipped. Real
portfolio aggregation returned six positions and five open with no failed
squads for 0x860e…03d2. Browser checks verified All squads as default and visible
progress feedback. No wallet transaction was sent by the agent during this QA.

## Consolidated technical guide and documentation cleanup — 7 November 2026

Added HOW_VERTIGO_WORKS.md as the plain-language guide to the mechanism,
platform lifecycle, pricing maths, 1inch Aqua/SwapVM, Uniswap custom-accounting
hooks, identity, ENS, reserves and settlement. The two-event example was rerun
against the pricing implementation and matched its displayed cost/fee/payouts.
Removed ten superseded planning, handoff, blocker and duplicate explainer files;
retained original product plans, receipts, source indexes, attribution and exact
signature schemas. Rewrote README, repository map and release navigation around
the implemented app and added docs/README.md. Local links and workspace structure
checks pass. This documentation update makes no new deployment or trade claim.

## Uniswap squads and second activity round (2026-11-07)

Tokyo, Bengaluru, Singapore and Dubai now trade on Uniswap v4 only (operator `setVenue(1, hook)`);
Mumbai stays dual and the other squads stay on 1inch. A second seeding round added 73 buys
(42 through 1inch Aqua, 31 through Uniswap v4) and 15 sells, each on the squad's selected venue,
including the first trades on Internet Pulse and Culture Club. Demo traders are the same labelled
wallets with synthetic human IDs; vouchers were signed with the backend capacity signer, so the gate
signer was not rotated. Receipts: `deployments/11155111.json` → `venueSplit`, `demoActivity2`.

## App-wide audit and deployment reconciliation — 7 November 2026

Pulled PR #27 and installed its locked dependencies, preserving async storage,
Redis/serverless hosting and the read-only RPC proxy. Removed the navbar network
badge, collection widgets, duplicate Explore pool dropdown/event browser, seeded
activity banner, repeated network copy and footer prototype label. World
verification is in the navbar; test funding is next to the trade balance.
Explore now has search, topic categories and compact squad filters. Position
cards show selected questions/sides and labelled scenario payouts. Market sheets
use short questions with full rules under Resolution details; percentages no
longer appear as fixed cent prices. The duplicate Positions activity feed is
removed; squad history stays in its dedicated view.

Positions load automatically when entering the portfolio or changing wallets or
pools, with loading/error/retry states and stale-response protection. SDK log
reads split provider-limited ranges without hiding failures. Local RPC was a
single rate-limited public node; the gitignored local configuration now uses the
existing deployed read-only proxy first and retains the public fallback. World,
ENS, capacity keys and identity storage were unchanged.

Validation: 388 tests (112 app/helpers, 220 contracts, 18 pricing, 38 SDK), all
three production builds, and final frontend checks passed; six optional fork
cases skipped. Real API history returned 13 public entries. The actual API
positions service returned Mumbai #1 claimed/#2 open for 0x0345…34A0 and #3–6
open for 0x860e…03d2, with correct single-event sell eligibility. Browser checks
covered repaired activity, categories/search, chart-to-slip pool/side routing,
portfolio empty states and mobile layout. No new wallet transaction or World
App verification was performed. Hosted World App tests still require user
signatures; these checks do not claim a new hosted buy/sell/resolve/claim cycle.

## Activity integrated into squad navigation — 7 November 2026

Moved the trailing squad activity feed into a fifth workspace view, Activity.
Added a timeline, event-type labels, compact transaction links, filter/refresh
toolbar, empty/loading states and expandable scan details. Positions retains
its existing activity feed. Frontend types and production build passed; browser
checks confirmed navigation, placement and retry behavior. Live history returned
a provider rate-limit error during verification, independently reproduced with
the configured read client; populated timeline data could not be verified in
that check. No provider settings or transaction behavior changed.

## Squad workspace redesign — 7 November 2026

Replaced the long Squads page with four focused views: squad management,
voting, ENS result publication and ENS permissions. Added a shared squad
selector with member/event counts, squad directory cards, compact member rows,
separate event/invitation/shared-slip tools, and setup progress messages.
Publication has a sign → publish → import guide; detailed rules are expandable.
Panels stay mounted so switching views preserves drafts and review state.
The prior proposer-wallet and missing-record explanations are retained.

Frontend types and production build passed. Browser checks covered desktop
and 390px mobile layouts, navigation across all four views, creation form draft
retention and existing permission controls. No wallet transactions were sent
during this UI check; contract and API transaction behavior was retained.

## Reconciled PRs 23–26 — 7 November 2026

Integrated upstream sell-back support, Uniswap evidence and RPC fallbacks with
our live Explore layout and ENS booth diagrams. Kept one aggregate market grid,
the shared globe panels, cross-pool slip confirmation and wallet recovery.
Clicking an event dot now opens its market sheet. Sell quotes are cleared when
the wallet or pool changes, and aggregate/globe activity counts buys and sales
separately while counting each multi-event trade only once.
PR #26's squad-panel behavior is supplied by the shared globe component; its
immediate market title while history loads is also preserved.

Reconciled workspace checks passed: 383 tests (109 app/helpers, 220 contracts,
18 pricing, 36 SDK), six optional fork cases skipped, and both production builds.

## Live Explore integration — 7 November 2026

Live mode now uses the shared squad globe, activity panels, aggregate market
grid and price-history sheets. All 12 discovered engines are included, including
the 15 community events. Fixture squad markers are excluded in live mode.
Market sheets reached from either the grid or the globe add the exact pool,
event and side to the real trading slip. Repeated sheet selections are
idempotent, up to three events can be combined within a pool, and changing
pools asks before replacing a nonempty slip. Connecting a wallet preserves
the selected events. The existing World check, fresh quote, operator-selected
venue, approvals, purchase confirmation and claim paths remain in use.

Market history refreshes after a confirmed purchase and can also be refreshed
manually. Seeded activity remains explicitly labelled. Browser checks verified
live prices/history, globe volume/movers, grid-to-slip and globe-to-slip routing,
and replacement of a cross-pool slip with the correct side. No public wallet
transaction was submitted for this UI update. Workspace checks passed: 371 tests
(109 app/helpers, 210 contracts, 17 pricing, 35 SDK), six optional fork cases
skipped, and both production builds. Final web types/build also passed after
the last UI refinements.

## Local setup refresh and seeded activity — 7 November 2026

Main is current through `97450ad` (PR #22). Pinned submodules and frozen install
verified; shared pricing/client packages rebuilt and generated Next caches
cleared. Frontend :3000, live API :4000 and admin :3100 are running. Existing
World Sandbox configuration and secrets were retained. Live gate signer matches
the existing API key and manifest: `0x38BCD55282726c1f85579484C546a37e12dd9e8a`.

The manifest records 62 seeded trades from ten synthetic-identity wallets. These
are real test-network transactions, not World verification evidence or organic
user activity. Added compact provenance labels to both the aggregate grid and
live trading screen. Live read-only checks show Mumbai now has 13 members with
13 distinct nonzero gate bindings. A new Mumbai vote would therefore need seven
matching ballots; previously frozen electorates remain unchanged. The new
ENS demo should use a dedicated squad with only the intended three members.

At the initial setup check, A's aggregate LiveMarketGrid was mounted in fixture
mode only. The live integration above now resolves that layout difference.
No mode change or public contract write was performed. Frontend type checks
passed.

## Sell-back on both venues (2026-11-07)

Single-event positions can be sold back before resolution on 1inch Aqua and Uniswap v4; see
[SELL.md](SELL.md). Engine and positions beacons upgraded in place (LopmmEngineLens added to keep
the engine under EIP-170), Uniswap hook redeployed at `0xDeC8…E888` with all 12 factory engines
registered. Live buy-and-sell on both venues confirmed on Sepolia; app Positions tab sells in live
mode, and the live market grid buys into the slip.

## Seeded demo activity (2026-11-06)

There are 62 real trades across 10 engines from **10 labelled demo wallets**, using the normal 1inch
Aqua trade path.
- **Demo identities:** the wallets have synthetic human IDs, not World ID verifications.
- **Voucher signing:** a script key signed the vouchers during a short gate-signer rotation. The
  backend signer `0x38BC…9e8a` was restored afterwards.

Details are under `demoActivity` in `deployments/11155111.json`. The app's market sheets and squad
activity panel read this history from the position NFTs.

## Reconciliation with operator-only venue selection — 6 November 2026

Also integrated PR #18: A's expanded deployment manifest, city squads and
clickable squad globe. Both engineers' UI styles and components are preserved.
Core engine, gate, resolver and capacity signer addresses remain unchanged.

Merged PRs #16 and #17 while preserving community markets, wallet reload
recovery, the simplified header, search and category filters. Venue selection
is now exclusively the operator's onchain setting in the admin portal. Members
no longer see a venue selector, and saved venue preferences are no longer read.
The selected wallet and pool still survive reload. Upstream public trade
receipts and our independently verified evidence are both retained.

The local rehearsal now pins block 12077552, before Mumbai slots 6/7 filled,
and switches venues through the fork-only admin. It never overwrites current
live event definitions. The rehearsal found cached block numbers could create
a stale second quote; amount quotes and NFT discovery now request a fresh block
number. Regression assertions cover uncached quote snapshots.

Validation after reconciliation: all 367 tests, both production builds and
workspace checks passed. The complete API fork rehearsal also passed both
operator-selected venues, ENS import, challenged voting, exact positive/zero
claims and all timeout branches. The archive-backed rehearsal scans only NFTs
created by the test, avoiding unrelated historical log limits. It sends no
public transactions.

## Wallet reload recovery and cleaner header — 6 November 2026

Removed the Network/Settlement/Identity block. Wallet selection is remembered
by EIP-6963 reverse-domain identity (or an unambiguous legacy wallet name),
not discovery order. Reload uses only eth_accounts and the new authenticated
GET /api/auth/session to restore a matching, unexpired sign-in. Tokens remain
in HTTP-only cookies; only wallet preference, pool and venue are saved locally.
Expired or mismatched sessions keep the selected wallet visible with an explicit
Sign in action. Added Disconnect, account-change invalidation, session-expiry
handling and focus/online recovery without automatic permission/signature prompts.
Manual reconnect also reuses existing permissions and a valid matching session.
An existing user must choose their wallet once to establish the new preference.

The selected pool and venue survive reload. Browser checks verify the header
removal and pool recovery. Wallet recovery is covered with mocked providers and
real HTTP session-route tests; no real extension signature was performed in the
agent browser. Full checks passed: 367 tests (107 app/helpers, 210 contracts,
17 pricing, 33 SDK), both production builds; six optional fork cases skipped.
Final frontend types/build also passed after preference handling changes.

## Fifteen community events and market discovery refresh — 6 November 2026

Created and verified 15 new events in Internet Pulse (8) and Culture Club (7),
covering Crypto, Technology, Space, Sport and Film. Both pools are funded with
500 vTEST, use manual creator resolution and the factory default 1inch venue.
All event hashes, close times, resolvers and published criteria were checked
against Sepolia. Full rules and receipts: `deployments/community-events.json`;
guide: `docs/COMMUNITY_EVENTS.md`. Trading closes 8 November, 00:00 UTC.

The main app now has collection shortcuts, search, category filters, short
verified titles and expandable settlement rules. Removed the large network
banner and repeated jargon; kept compact network/token labels. Fixed the sample
UI flash during initial loading. Full checks passed (358 tests and both builds).
Existing ENS records, Mumbai events, venue settings and capacity signer were
preserved. These additions do not complete the pending public ENS import cycle.

## Public venue trades confirmed — 6 November 2026, 21:45 IST

Verified successful Mumbai purchases by `0x860e…03d2` through both actual routers,
with matching collateral debits and NFT ownership. Both selected event 2 Yes:
1inch tx `0x6852ce4bd70229df8e92e591b88b1176e0f93a29abbc5f036b4c2b00370aaf13`
minted position #5 for 1.998131 test tokens; Uniswap tx
`0xfe4e8b7d750a6e9d2d1b0e4f1b0fa003d6387e54ba9f5620252c65d4f5679f09`
minted #6 for 1.996439. Engine state versions advanced to 4 and 5 respectively.
Evidence: `docs/uniswap/public-venue-trades-sepolia.json`. The earlier pending
public venue checks are complete. No claim of the suggested one-token/event-1
selection is made: these are the actual onchain selections and costs.

At the same check, event 4 remained Open with no imported proposal after its
21:41:48 IST deadline. Its signed records were published before close, but public
ENS import/settlement was not completed. The vote resolver now permits
missing-proposal Void finalization, not a late import. No finalization was
sent. A fresh event is needed for another public signed-import demonstration.

## Uniswap app integration checks — 6 November 2026

Updated main to merged PR #15 (`486a4dc`), preserving the local ENS one-pager
and event-4 evidence. Initialized the pinned v4-core dependency. Live read-only
checks confirm Mumbai mode Both, the expected hook/pool, public engine 1inch-only
and unchanged capacity signer. The browser shows both venue choices. Existing
World Sandbox credentials and ENS routing were retained. Evidence:
`docs/uniswap/venue-status-sepolia.json`.

A separate local Sepolia fork at block 12077552 passed the actual HTTP API
through both venues: 1inch purchase, Uniswap two-approval purchase, exact receipt
confirmation, ENS import, challenged voting/finalization and positive/zero
settlement. It used a fork-only signer and isolated identity fixtures; no public
transaction or new World proof is claimed. Reproduction and full evidence:
`packages/api/scripts/check-voting-fork.mts`,
`docs/ens/main-app-voting-fork.json`.

Full `pnpm check` passed: 358 tests (98 app/helpers, 210 contracts, 17 pricing,
33 SDK), both builds and workspace checks. Six optional network/fork cases were
skipped. Public user-signed purchases through each venue remain pending; no
public trade was sent by the agent. The user has been asked to use the existing
Sandbox-bound second wallet and an open Mumbai event, and provide both hashes.

## Uniswap v4 venue (2026-11-06)

Engines trade through Uniswap v4 as well as 1inch Aqua/SwapVM.
- **Engine upgrade:** the beacon now points to implementation `0xA515…8d84`. It adds `venueMode`
  (0 = 1inch, 1 = Uniswap, 2 = both), `setVenue` and `tradeFromHook`. Both venues share one trade
  core.
- **Hook:** `VertigoUniswapHook` at `0x0047…E888`, with one pool per engine. Mumbai is set to both
  venues; the other engines remain 1inch only.
- **Admin:** Vertigo Command has a Venues page with a per-engine switch.
- **API and web:** quotes are routed by venue, and the app lets the bettor pick a venue when both
  are on.
- **Tests:** 10 fork tests run on the live Sepolia engine, PoolManager and Universal Router, plus a
  client end-to-end check on an anvil fork. 1inch tests are unchanged.

**Live trades on the Mumbai engine** (World-verified wallet `0x860e…03d2`), sharing one book
(`stateVersion` 4 → 5 → 6):
- 1inch Aqua after the upgrade, NFT #5: [`0x6852…af13`](https://sepolia.etherscan.io/tx/0x6852ce4bd70229df8e92e591b88b1176e0f93a29abbc5f036b4c2b00370aaf13)
- Uniswap v4 through the Universal Router and hook, NFT #6:
  [`0xfe4e…9f09`](https://sepolia.etherscan.io/tx/0xfe4e8b7d750a6e9d2d1b0e4f1b0fa003d6387e54ba9f5620252c65d4f5679f09)

See [docs/uniswap/INTEGRATION.md](uniswap/INTEGRATION.md).

## Event 4 ENS publication confirmed — 6 November 2026, 20:13 IST

Both current event-4 records were published successfully by the designated ENS
owner/proposer before close. Two matching publication rounds were found; latest
outcome tx `0x7d3b2c23070db20a629c49f94ab293af468e93949d645b3db9c00b2385c9deac`
and signature tx `0x415d526fc217a618cf600e60a574352f59983ae1ad140904804d382204b3b188`.
Current payload is YES for the correct Mumbai engine/event. Signature verifies
against the proposer and matches the live contract's typed-data digest. Its
deadline is 1793981508, the full import deadline. Vote remains open; preview
returns OutsideWindow before close as expected. Import window remains
21:31:48–21:41:48 IST. No import or finalization is claimed. Saved public receipts,
record values and checks: `docs/ens/mumbai-event4-publication-validation.json`.

## Corrected Mumbai event 4 verified — 6 November 2026, 19:33 IST

Read-only Sepolia checks verified all three setup receipts, the exact corrected
criteria hash, voting resolver, ENS owner proposer and frozen three-wallet
electorate. Event 4 is open, with both ENS outcome records empty at the check.
Close: 21:31:48 IST (16:01:48 UTC); import deadline: 21:41:48 IST (16:11:48 UTC).
The app's ENS preview returns OutsideWindow before close, as intended.
Publication may proceed before close; no user signature or public write was
performed by this check. Evidence: `docs/ens/mumbai-event4-setup-validation.json`.
The earlier replacement-event setup request is fulfilled. Public publication,
import, challenge/voting/finalization and the new event's claim remain pending.

## Main-app activity feed — 6 November 2026

Squad and Positions now show public, pool-specific onchain history: trades,
signed ENS imports, resolutions and claims, with exact test-token amounts and
Sepolia transaction links. No wallet connection is required to read history.
Filters apply to loaded entries. Refresh latest and Load older history use
bounded 2,000-block windows and 30-entry pages, including continuation within
the same block without skipping logs. Empty windows can be paged past. The API
uses the SDK reader with an explicit upper block, filters resolver import logs
by engine, waits two additional blocks, and caches each page for 15 seconds.
These are direct RPC reads, not a permanent indexer or a finality guarantee.
ENS publication is not shown as an import, and an import is not shown as a
final resolution. Existing owner overrides remain explicitly acknowledged.

Validation: full `pnpm check` passed with 351 tests (96 app/helpers, 210
contracts, 17 pricing, 28 SDK), both production builds and workspace checks.
Five optional network/fork checks were skipped. New tests cover same-block
pagination, empty windows, cursor validation, explicit scan bounds and
engine-scoped ENS imports. The running browser displayed the confirmed second
wallet purchase with its exact 0.997936-token amount and explorer link.

## Main-app voting — 6 November 2026

The main app now supports the entire squad voting lifecycle: choose the voting
resolver during squad/event creation, freeze at least three distinct gate-bound
members before close, designate a proposer, publish/import a signed ENS proposal
or use the direct fallback, challenge, cast one Yes/No/Void vote per elector,
finalize the majority or timeout outcome, and refresh/claim resulting positions.
Zero-payout NFTs can also be settled to release their reserves. Role, phase,
deadline, reviewed-proposal and exact receipt checks are enforced by the API and
contract. Submitted voting hashes survive refresh so receipt checks can be retried
without resending. Both signed-outcome keys can be explicitly delegated/revoked;
the UI retains the resolver-wide permission warning. ENS linking also binds the
factory-matching name for vote imports when the pool has the matching ENS node.

The HTTP API and real deployed contracts passed the complete lifecycle on an
isolated Sepolia fork at block 12076712: signed ENS import, challenged majority,
exact positive claim, zero settlement, unchallenged No, no-majority Void and
missing-proposal Void. Test-only signer rotation, impersonation and in-memory
proof fixtures were confined to the fork. Evidence:
`docs/ens/main-app-voting-fork.json`. Guide: `docs/MAIN_APP_VOTING.md`.

Final `pnpm check` passed: **347 tests** (93 app/helpers, 210 contracts, 17
pricing, 27 SDK), both production builds, workspace types, formatting and ABI/
dependency checks. Five optional fork/network tests were skipped in that suite;
the main-app local-fork rehearsal was run separately and passed.

No public transaction was sent by this validation. The corrected Mumbai demo
event and public wallet walkthrough are still required; event 3's frozen wording
cannot truthfully produce the requested before-close import. Existing contracts,
ENS routing, capacity signer and World Sandbox settings are preserved.

## Current state — 6 November 2026 (reconciled)

Live on Sepolia (all contracts source-verified; addresses, receipts and upgrades in
`deployments/11155111.json`):

- **Trading**: LOPMM engines as beacon proxies (public promotional engine and the ENS-linked
  `mumbai` squad), stock SwapVM v1.0.2 router bound to the official Aqua registry, onchain
  `VertigoPositions` tokens, shared `CapacityGate` (signer = B's API signer since block 12,071,972).
  First app UI purchase recorded (tx `0x40ab…ec00`); Mumbai squad event #0 resolved Yes
  (tx `0xe183…4fe9`); position #1 was claimed for 0.40 (tx `0x1c35…ac70`). Amount-based UI purchase of position #2 is confirmed (tx `0xcd1b…09e7`), paying 4.99104 from a 5-token budget.
- **Amount-based quotes**: `quoteByAmount` + `buildAmountTrade` (contract-identical math, engine
  cross-check, router hard cap at the typed amount), `readPositionsOf`, `readSquadMeta`,
  `readActivity`/`summarizeActivity` in `@vertigo/protocol-client/engine`.
- **Squads**: atomic `VertigoFactory` (UUPS), `VertigoRegistry` membership with signed invite links,
  event text and parlay presets; god-mode `closeAndResolve` for engine owners.
- **Subjective resolution**: `SquadVoteResolver` (UUPS) — gate-verified, frozen electorate (≥3),
  10-minute proposal, 2-minute challenge, 5-minute strict-majority vote, Void on timeout; plugs in
  as an event's resolver. See `packages/contracts/src/settlement/README.md`. Upgraded in place to
  v2: `proposeFromEns` imports the proposer's EIP-712-signed outcome from ENS
  (`event<id>.<squad>`, Universal Resolver routing, strict v1 payload); spec and receipts in
  `docs/ENS_OUTCOME_SIGNATURE.md`.
- **Hackathon demo squads**: Tokyo, Cannes, New York, Lisbon and HackMoney, each with 8 connected
  events and 5 parlay presets (`hackathonSquads` in the manifest).
- **Admin portal** (`packages/admin`): dashboard, events/parlays, one-click resolution, squad votes,
  squads/invites, treasury, gate controls, upgrades; MetaMask/WalletConnect.
- **Test funds**: vTEST (6-decimal mock USDC, open mint); 1B minted to the deployer.

Not done / out of scope: CRE objective resolution (deferred); treasury, rounds and scoring (later);
per-event ENS write isolation (signed authorization is used instead; a role holder can still
overwrite records and block an import); electorate verification
relies on the gate's persistent wallet binding (World Sandbox is the current app
environment; the deployer's original proof provenance is not established here). Upgrade rights (beacons,
gate, factory, registry, vote resolver) and engine god mode belong to the deployer key; move them
to a multisig/timelock before any non-demo use.


Current state — 6 November 2026: upstream through 2001342 reconciled with the amount-trading integration described below. Live Sepolia trading, World staging verification, controlled ENS records and wallet transactions are implemented. The first target-based UI purchase is confirmed. Amount-based quoting and the public UI purchase of Mumbai position #2 are verified. The earlier position #1 was claimed for 0.4 test tokens; position #2 awaits resolution. Earlier milestone notes below are historical; no production World proof is claimed.

Updated 5 November 2026. Reconciles application commits ee491c2/0cdadd1 with Engineer A's main commits through 115be04. Shared application schema: 0.1.0; contract ABI/signing remains draft and needs joint review.

## Working application

- Next.js Explore, Positions and Squad screens, one-to-three-leg slips and all-scenario payout tables.
- Labeled reference-fixture trading and claims, SQLite persistence, stale/expired quote rejection, spending bounds, immutable results, claim ownership/replay checks, Void averaging and fresh rounds preserving prior positions.
- Wallet signature authentication and expiring HTTP-only sessions.
- World v4 signing/verification boundary, wallet/action/environment/signal checks, consumed nonces and persistent person-to-wallet binding. Configurable official IDKit widget; real portal/device proof is still pending.
- Configured ENS resolver reads and DNS-encoded setter preparation, wallet permission simulation and receipt checks. Owned namespace registration/delegation and real transactions are still pending.
- Public WebSocket invalidations with polling backup. Chain log indexing remains pending.

## Working protocol spike

- Exact Aqua, SwapVM, forge-std and solidity-utils submodules, OpenZeppelin 5.4.0 and pinned SDKs. Revisions, compiler/remappings and SDK ESM patch checked by pnpm check:compatibility.
- Test collateral, isolated maker vault, fixed-premium/maximum-payout Aqua smoke app and one-time delayed claims. Its synthetic resolver is controlled by a trusted test operator.
- Real stock SwapVM token-pair quote/swap plumbing, failure rollback and SDK-to-Solidity calldata fixtures. The builder is available from @vertigo/protocol-client/aqua; the root client entry remains the application HTTP client and does not load the SDK.
- Sepolia-only smoke deployment script prepared; no public broadcast. See SPIKE.md and docs/1inch for source evidence.

These contracts are independent of the app's fixture provider. They do not implement live LOPMM prices, prediction positions or production event resolution.

## Pricing core

- Pure TypeScript WAD math and canonical sparse blocks for 1–8 events and up to
  three selected legs. Read-only previews include engine identity/version, exact
  target/effective probability, fees, purchased deltas and all scenario payouts.
- Feasible targets reject impossible requests rather than clamp; unchanged
  consumer orders are explicit no-ops, including after connected repricing.
- A committed decreasing-cost counterexample rules out general binary search.
  Budget conversion uses the documented bounded candidate grid and does not
  claim a continuous optimum. Void averages stored payouts before final rounding.
- 17 pricing tests pass, including 10,000 seeded trades against an independent
  70-digit Decimal reference with identical rounded payments, fees and payouts.
  See protocol/PRICING.md and protocol/PRICING_VALIDATION.json. The subsequent Solidity validation is recorded below; this is not a
  production engine implementation.

## Remaining gates

- Jointly review the real provider/contract boundary: amounts, masks/order, quote state and payout protection, gate/domain, vouchers, manifests and event finalization.
- Integrate the validated Solidity pricing with authoritative engine state and
  collateral protection. General cost monotonicity is disproven; preserve the
  explicit grid-search contract until a different policy is validated.
- Meaningful position representation/custom LOPMM SwapVM execution. Stock v1.0.2 rejects zero output; the passing token-pair test is plumbing only.
- Production engine, collateral reserves, shared allowance gate, isolated squad factory and live wallet trade/claim integration.
- Real World proof and funded allocation accounting; ENS squad/member/event namespace and expiry/delegation evidence; CRE receiver/workflow and subjective voting/Void.
- Treasury, automation, bots and scoring follow the working trading loop.

No entire M0–M8 milestone is complete solely because scaffolds or plumbing compile. Live mode fails closed until a real protocol provider is connected.

## Shared setup

Node 24.18.0 and pnpm 11.18.0 are pinned for the SQLite application and CI; Foundry is pinned to 1.9.0. Compiler: solc 0.8.30, Cancun, optimizer 700, viaIR and A's upstream Yul sequence. Protocol viem stays at 2.48.4; app/ENS viem stays at 2.57.16.

Initialize recursive submodules, install with the frozen lockfile, then run pnpm check. pnpm dev starts loopback web 3000/API 4000. World/ENS need actual root .env configuration; no secrets were created or printed. CAPACITY_GATE_ADDRESS/CAPACITY_SIGNER_PRIVATE_KEY are the application environment names, replacing the original scaffold's allowance/voucher aliases.

## Verification

Application: 22 tests across six suites. SDK/client: three tests. Foundry: 16 local tests, with one network-dependent Sepolia fork test skipped unless SEPOLIA_RPC is supplied. A separately recorded a passing official-registry fork at block 12,070,394; this reconciliation does not present that as a new public transaction. See SPIKE.md for the original evidence.

Frozen installation and the full pnpm check passed after reconciliation on Node 24.18.0, pnpm 11.18.0 and checksum-verified Foundry 1.9.0: 41 tests passed, one optional fork test skipped. The check includes dependency/source pins, TypeScript, Foundry formatting, Solidity compilation and production web/package builds. A production smoke check rendered the moved src/app page and verified the API proxy with temporary fixture data. Prior browser checks at 390px and 1440px found no horizontal overflow and verified the fixture trade/resolve/claim/round journey; screenshot: docs/screenshots/first-build.jpg.

Upstream submodule tests are excluded from the application Vitest runner; the protocol's own Node and Foundry suites run separately. No public deployment, real World/ENS proof or completed LOPMM trade has been demonstrated. Shared main is the integration branch; both engineers' histories are retained without force-pushing.

## ENS parent registration follow-up

User registered vertigo-mumbai-2026.eth. Sepolia ETHRegistry ownership matches 0x034501cA001DcD286D9705AdaFbA21416c7734A0; its resolver is 0xFb1dbd6d6a93cB1724909D4C8A2370FfbfA91ed6. Parent and mumbai wildcard record reads succeed through the running API. A proposed org.vertigo.chain=11155111 write simulates successfully for the owner and reverts for an unrelated wallet. No record-write transaction was broadcast; wallet confirmation is next. Evidence: docs/ens/namespace-sepolia.json. Five ENS helper tests and ENS/web type checks passed for this follow-up. World credentials are locally loaded with successful request signing; no actual World proof has completed.

The first ENS squad metadata write is now confirmed: 0x5d15cb0ed0eb082648fd14fc6a8721bfa18c266ced079fd3a79b3a6a022496ac succeeded at Sepolia block 12071003. org.vertigo.chain on mumbai.vertigo-mumbai-2026.eth reads back as 11155111 through ENS resolution. See docs/ens/record-chain-sepolia.json. World proof completion and ENS delegated roles remain pending.

## World status follow-up

The local database now contains a real WorldService identity binding for the ENS owner wallet (confirmed without exposing identity/nullifier values). That binding is written only after upstream proof acceptance. The app was configured for staging during this flow; the earlier stored binding lacks per-proof environment/time metadata, so the status API deliberately reports those historical fields as unknown rather than inventing them. No production proof is claimed.

Added an authenticated World status endpoint and a separate persistent World-status display for the connected wallet; the sample demo identity label is explicitly unrelated. New successful verifications store environment, RP/action and verification time. Status lookups do not disclose the internal human identifier. Nine targeted World/API tests and API/web type checks passed. ENS permission delegation/revocation remains next.
## Earlier Engineer A branch workflow

A works on codex/engine-a-solidity-pricing, based on origin/main (20f1f06). Fetch and rebase onto origin/main before
pushing any work branch; use reviewed PRs by default. This reconciliation is explicitly authorized by the user for a direct main push. The current rebase includes
B's application changes through 7c26bbf and preserves its HTTP client/SDK entry
separation and Node 24.18.0 / pnpm 11.18.0 toolchain. After reconciliation, frozen installation and the full pnpm check pass on
Node 24.18.0 / pnpm 11.18.0: 58 tests pass (22 app, 17 pricing, 16 contracts,
three SDK/client), with one opt-in fork test skipped. The production Next.js
build also passes. The local app remains in explicit fixture mode.

## Solidity pricing milestone

Pure selected-book pricing and a stateless quoter are implemented. All 10,000
seeded TS/Solidity preview comparisons pass exactly, including next books,
rounded payments and scenario payouts. Thirteen additional unit/fuzz tests cover
bounds, invalid inputs, Void, no-ops, dust and numerical domains. Quoter runtime:
10,207 bytes. Pure call gas: 159,639 / 557,395 / 2,448,706 for one/two/three legs;
this excludes engine state writes and settlement. See protocol/SOLIDITY_PRICING.md
and protocol/SOLIDITY_PRICING_VALIDATION.json.

The full pnpm check passes on the pinned toolchain: 171 tests passed (129
Foundry, 22 app, 17 TS pricing, three SDK/client); one optional fork skipped.
Production Next build, compatibility checks, types and formatting pass. No public
transaction was sent. The app remains in fixture mode; stateful engine and
custom SwapVM execution remain the next integration gates.

## Main reconciliation validation — 6 November 2026

Pulled upstream through 966b7ef and preserved both engineers' histories. The only merge conflict was this status document; both updates are retained. Frozen installation and full pnpm check passed with Node 24.18.0, pnpm 11.18.0 and Foundry 1.9.0: 221 tests passed (32 app/helpers, 17 TS pricing, 163 Solidity, nine SDK/client), with three explicitly network-dependent contract tests skipped. Compatibility/source pins, types, Foundry formatting, Solidity compilation, generated ABI checks and production web/package builds passed. Secrets and local SQLite state remain ignored; only public ENS evidence is included. The app remains in fixture mode until the real engine client is connected.

## ENS delegation implementation — 6 November 2026

Complete Squad UI and authenticated API now prepare key-scoped grants/revocations, inspect actual onchain rights, simulate delegated writes, publish from the chosen delegate wallet, verify receipt calldata/sender/target, persist public transaction evidence and negative permission checks, and retry evidence recording. Broader/root and delegate-admin rights are surfaced, so scoped revocation cannot falsely claim full removal. Namespace, chain, actor, key and scope acknowledgement checks are enforced. 41 app/helper tests, workspace types, production build and two real-resolver fork tests pass. Actual public grant/write/revoke is awaiting the owner/delegate wallet signatures; no fork receipt is presented as public evidence. See docs/ENS.md for the exact user flow.

## Reconciliation with public deployment — 6 November 2026

Merged upstream main through 9598d87, including the Sepolia deployment manifest, proxy upgrades and generated client ABIs, with the ENS permission UI/API and confirmed engine-record evidence. Full pnpm check passed on the pinned toolchain: 247 tests passed (41 app/helpers, 179 Solidity, 17 TS pricing, ten client), with four optional network/fork checks skipped. Frozen installation, compatibility pins, workspace types, Solidity formatting/compilation, ABI checks and production frontend build passed.

The ENS org.vertigo.engine record is confirmed on mumbai.vertigo-mumbai-2026.eth; receipt and read-back are in docs/ens/record-engine-sepolia.json. Dedicated capacity signer public address: 0x38BCD55282726c1f85579484C546a37e12dd9e8a. Its private key exists only in the ignored local .env. The deployer must confirm gate signer rotation before voucher acceptance is claimed. The app still uses fixtures; live trade integration remains subsequent work. No existing credentials or names were recreated.

## Live trading integration — 6 November 2026

Pulled main through 64e0af2, preserving the admin portal and updated deployment manifest. The running local API is now configured for live Sepolia mode with the existing capacity key and ENS setup. No identity salt, RP credentials or keys were recreated.

Implemented: manifest-listed public/Mumbai engines; read-time chain/gate/router/position-token/signer/pool/ENS checks; onchain event criteria, prices and target bounds; engine-specific capacity vouchers requiring a fresh environment/RP/action-bound World proof; exact-version, expected-position and deadline-bound router quotes; exact approval and selected-wallet purchase; receipt matching against wallet, target and calldata; NFT ownership reads in bounded 25-position scans; holder-only simulated claims disabled until all legs resolve. The UI supports permissionless minting of 20 valueless test tokens, all scenario payouts/net costs, receipt retry after RPC lag, and existing ENS permissions. It does not run fixture mutations in live mode. A durable chain-log indexer and reorg handling remain future work; current ownership scans read chain state directly.

Verification: full pnpm check passed with 261 tests (46 app/helper, 188 contract, 17 TS pricing, ten client), four optional network/fork checks skipped; admin/web production builds, ABI sync, types, formatting and compatibility checks passed. Follow-up API/web types and live guard tests passed after adding router registry/decimal checks and receipt retry. Both deployed engines pass read-only checks. A real fresh staging World proof supplied by the user generated a voucher accepted by the deployed router via eth_call, quoting 0.200802 test tokens for one Mumbai Yes leg with payouts 0/0.4. This was a static check, not a public purchase. Public wallet purchase and subsequent NFT confirmation remain pending. Resolution remains the per-event resolver's responsibility; no event truth or claim receipt is fabricated.

## First user purchase confirmed

User completed the live UI flow. Transaction 0x40abcf2c6700f11733fec17f6228437135d30f09a4b45bda2d0663c60decec00 succeeded at Sepolia block 12072072 through the deployed router. Mumbai position #1 is held by 0x034501cA001DcD286D9705AdaFbA21416c7734A0. Premium 0.200201 plus fee 0.000601 = 0.200802 test tokens. Its purchased payout table is stored onchain; event 0 Yes pays 0.4 after final token rounding, No pays zero. The API matched the transaction to the authenticated wallet's prepared quote and persisted the receipt; direct chain ownership/payout reads independently confirmed it. Public evidence: docs/live/first-ui-purchase-sepolia.json. No position was claimed; the selected event is unresolved, so claims remain disabled until the event resolver acts. Position discovery is currently bounded direct scans, not a durable log indexer.

Final full workspace validation after receipt-recovery and guard improvements: 262 tests passed (47 app/helpers, 188 contract, 17 TS pricing, ten client), four optional network/fork checks skipped. Both web and admin builds, ABI sync, workspace types, contract formatting/compilation and compatibility checks passed.


## Amount-based app integration — 6 November 2026

Pulled Engineer A's PR #9 (main 70d6bbf). The live app now takes an amount instead of a requested probability. POST /api/live/quote accepts {engineId, legs, budget}; budget is an exact positive decimal string with at most six decimal places. It obtains humanId from the authenticated wallet's fresh World binding, calls quoteByAmount with that identity, reports AMOUNT_TOO_SMALL / NO_FEASIBLE_TARGET / ALLOWANCE_EXHAUSTED, builds exact approval and amount-capped trade calls, and simulates the actual router before saving a quote. Wallet ownership, expiry, exact state, expected NFT ID, payment cap and receipt-matching checks remain enforced. Quotes show fees, actual spend, unused-amount warnings and every outcome payout.

Positions now use readPositionsOf from deployedAtBlock, confirm current NFT ownership and display open/claimable/claimed/lost with the exact token payout. The API pages the resulting holdings in groups of 25. Registry descriptions, member counts and active shared slips are connected. A real public-RPC check exposed one-block head differences between servers; the ownership reader now uses the serving node's latest block for its final log chunk, covered by a regression test. A durable indexer/reorg recovery remains future work.

Validation: frozen install and full workspace check passed with 283 tests and four optional network/fork skips. After the RPC timing correction, all 20 client tests and API/web type checks passed (284 total tests across the validated suites). Both production app builds, contract compilation/formatting, ABI and compatibility checks passed. Browser review confirmed the amount-only form and real registry/event reads. An existing fresh staging proof produced a live 5-token quote costing 4.99104, with payout rows 0 / 9.716298; the deployed router accepted its voucher via read-only simulation. Public evidence is in docs/live/amount-quote-sepolia.json. No public amount trade or claim was broadcast by the agent.

The existing user's Mumbai position #1 is now claimable for exactly 400000 raw collateral units (0.4 test tokens), independently confirmed by the new ownership/status reader after event 0 was resolved. A read-only claim simulation from that wallet also passed. The user can refresh owned positions and claim with the owning wallet. A second amount-based purchase should use an open event, such as event 1, then coordinate its real outcome with Engineer A before claiming. No credentials, names or deployments were recreated.


## Public amount purchase and first claim verified — 6 November 2026

The user completed both wallet actions. Independently checked on Etherscan and through Sepolia RPC:

- Amount-based purchase 0xcd1b93e5912d2709eec2f1dfe742ad68ab011e9ba133414974a4ea06711c09e7 succeeded in block 12072336. Mumbai NFT #2 is held by 0x034501cA001DcD286D9705AdaFbA21416c7734A0. Budget 5, premium 4.976111, fee 0.014929, total 4.99104 test tokens; 0.00896 of the budget remained unspent. Receipt calldata exactly matches the saved wallet-scoped quote; onchain payouts match every quoted row: No=0, Yes=9.716298 (net -4.99104 / +4.725258). The collateral transfer and TradeExecuted event were verified.
- Earlier position #1 claim 0x1c3516359d57f459ec9d0711561fcd263ceacf0f82ecf5a4b590656ef200ac70 succeeded in block 12072328 and paid exactly 0.4 test tokens to that wallet. Verified Claimed event, ERC-20 transfer and claimedUsdc=400000 on the position.

Public evidence: docs/live/first-amount-ui-purchase-sepolia.json. World verification remains staging. New position #2 selects event 1 Yes and is still open/unresolved; Engineer A must apply the event's actual criteria through the existing admin/resolver flow before a claim for #2 can be tested. The agent sent no transaction. Source changes and public evidence are included in this reconciliation.


## Main reconciliation validation — amount trading and squad voting

Reconciled the amount-based API/UI and verified purchase/claim evidence with upstream main 2001342 (PR #10 squad voting, activity readers and admin controls). Both engineers’ changes are preserved; the only conflicts were documentation, resolved to retain both sections and the confirmed claim status. Full pnpm check passed on Node 24.18.0, pnpm 11.18.0 and Foundry 1.9.0: 296 tests passed (59 app/helpers, 197 contracts, 17 pricing, 23 client), with four optional network/fork tests skipped. Both app production builds, workspace types, ABI sync, contract compilation/formatting and compatibility checks passed. No secrets or local database files are included.


## Main-app squad lifecycle — 6 November 2026

Implemented factory discovery through GET /api/live/squads; dynamic factory-created engines retain the same chain, signer, pool, token and router checks as named engines. Factory positions are checked on API restarts; arbitrary addresses are rejected and Mumbai address aliases retain ENS verification. The main app Squad tab now creates and funds isolated pools with immutable initial criteria, publishes text, registers creator membership, resumes interrupted setup without deploying again, signs expiring/use-limited invitations, validates signer/revocation/usage, joins from /join links, adds/removes members, revokes invitations, publishes/removes shared slips and defines additional events. Assigned wallet resolvers can resolve closed events; positions continue to use the common quote/trade/claim flow. Optional existing ENS names can be linked using wallet-signed records with read-back; existing names already linked to other pools are preserved. This does not register names or create subdomains. New events default to the creator as resolver; voting remains a separate integration.

Validation: full workspace check passed with 300 tests (63 app/helpers, 197 Solidity, 17 pricing, 23 client) and four optional skips. Read-only factory discovery and safety checks passed for the two deployed pools. Browser review confirmed the Squad navigation, live factory list and creation form. Final ENS UI additions are followed by a separate production web build. A new public squad creation, second-wallet join and trade still require user signatures and are not yet asserted as demonstrated. No new public transaction was sent by the agent. These squad changes are included in the main reconciliation.

Position #1 was rechecked against Sepolia: frozen event-0 criteria hash matches the original pitch question, outcome Yes is final, and the authorized engine owner used closeAndResolve in 0xe183ec90767815f5a07bcb239c3cdb27be371f452040cd80fdc54be7c32a4fe9. The stored Yes payout rounds to exactly 400000 raw units; the earlier claim paid that exact 0.4 to the NFT holder. This verifies technical settlement, not the real-world pitch duration. Evidence: docs/live/position-1-resolution-check-sepolia.json.


## ENS outcome proposal validation — 6 November 2026

Engineer A's proposed per-event permission assumption is false for the deployed shared ENSv2 resolver. A current-block (12074825) Sepolia fork test proves an outcome-key grant on event1 permits event2 writes; all three fork tests pass. Direct text(node,key) reverts; ENSIP-10 resolve(DNS name, encoded text profile) succeeds, returning the existing Mumbai engine record and an empty event2 outcome. Live calldata and fork evidence are in docs/ens/outcome-read-validation-sepolia.json and docs/ens/outcome-delegation-fork-validation.json. Added tested DNS-name binding, ENSIP-10 read/decoding and strict outcome payload helpers; 14 ENS unit tests and ENS/API/web types pass. Full proposal import and UI are not claimed implemented: the current proxy lacks the method, and accepting unsigned shared-resolver records would let one delegated proposer forge another event's outcome. Corrected six-point handoff and a suggested proposer-signature schema are in docs/HOW_VERTIGO_WORKS.md. No public records, permissions or proxy implementations were changed.


## Main reconciliation validation — squads and ENS outcome boundaries

Reconciled with upstream b9b873c (PR #11: pricing-core build before workspace type checking). Full pnpm check passes on Node 24.18.0, pnpm 11.18.0 and Foundry 1.9.0: 303 tests passed (66 app/ENS/helpers, 197 contracts, 17 pricing, 23 client), with four optional network/fork checks skipped in this run. Both production app builds, types, ABI checks, Solidity compilation/formatting and compatibility checks pass. The three ENS resolver fork tests were also explicitly run successfully at Sepolia block 12074825 during validation. Public squad creation/join remains awaiting user wallet signatures; unsafe unsigned ENS outcome import remains deliberately unimplemented pending the corrected contract authorization. Existing setup, deployments and secrets are preserved.


## Signed ENS outcome UI integration — 6 November 2026

Integrated PR #12 locally (cc1492b; not yet on origin/main at fetch time). Verified live proxy implementation 0x65A96D6A55B891CE95dD1dA3F5F82c49c9D1dAD0, successful upgrade receipt and app/contract typed-data digest parity. Added authenticated preparation/publication and import preparation endpoints, strict proposer/signature/schema checks, canonical routing, record read-back and preview. The Squad tab now signs the frozen typed data, publishes both ENS records with separate wallet confirmations, reads both exact values back, previews, imports and verifies the immutable imported payload hash after mining. Anyone signed in may import a reviewed valid record. Publishing before close is allowed once the vote is open; import remains limited to closesAt through closesAt+600. The UI explains when the selected event has a wallet resolver or the pool has no bound name. Challenge/vote/finalize remain available through the existing admin portal.

Full pnpm check passed with 325 tests (71 app/helpers, 210 Solidity, 17 pricing, 27 client), five optional network/fork checks skipped. A subsequent before-close regression test passed (six targeted API tests); API/web types and the final web build are checked again after that change. Signed import/finalization passed on a real ENS/Universal Resolver fork at Sepolia block 12075080. The fork test now also handles an already-initialized live proxy, without attempting its initializer twice. Browser verification confirmed the new panel and rejection of legacy wallet-resolved events.

Public test dependency: the gate currently contains distinct staging-backed bindings for the deployer and ENS owner. Candidate 0x860eA021187e82547C84D71EA8a02Fd21B0e03d2 is unbound. A third distinct World staging identity plus one API-voucher trade is needed before A can open Mumbai event 3 with three electors. The user must perform verification and wallet signatures. No binding was fabricated, no existing identity was reused across wallets, and no public ENS record/permission/event was changed by the agent. A close two hours after setup is suggested; records may be prepared before close, then imported in the ten-minute window. Namespace/routing remain unchanged. Evidence: docs/ens/signed-import-live-check-sepolia.json and docs/ens/third-member-readiness-sepolia.json. App changes are included in the main reconciliation.


## World simulator third-member diagnosis — 6 November 2026

The user confirmed IDENTITY_ALREADY_BOUND once the app exposed its safe backend error. IDKit's generic host-verification modal had hidden that reason. Added error-preservation tests and a staging-only fix for its simulator link being hidden at narrow widths; fresh requests remount by nonce. Nine targeted tests and the production web build pass. Investigation of the hosted World simulator and official source found v4 prover identity_index derived with decimal parseInt from the hex identity id, which produces zero; the selected numeric test profile is meta.idNumber. An upstream patch and exact source/bundle references are prepared in docs/HOW_VERTIGO_WORKS.md. This does not change the hosted simulator. The third staging identity and public ENS test remain blocked on obtaining a genuinely distinct staging proof; no identity binding or security check was bypassed, no upstream message was sent, and no public transaction was broadcast.


## World ID iOS Sandbox configuration — 6 November 2026

At the user's request after World booth guidance, switched the ignored local .env to WORLD_EXPECTED_ENVIRONMENT=sandbox and restarted the API. Runtime public configuration confirms sandbox with World configured=true. Installed IDKit 4.6.0 already supports Sandbox and its sandbox.world.org handoff URL, so no SDK replacement was needed. Extended server validation, API/shared types, browser request configuration and verification labels to support Sandbox. The production verification endpoint is unchanged, as required by the official Sandbox guide. Environment matching remains strict at both proof and upstream-response checks. Historical staging/legacy bindings are preserved, but no longer displayed as current Sandbox verification or accepted for capacity. No identity salt, key, credential, ENS record or gate binding was reset. The existing Proof of Human requirement remains unchanged.

Validation: 78 app/ENS/helper tests pass, all workspace type checks and the production web build pass. New tests cover Sandbox acceptance via the existing endpoint, staging-proof rejection in Sandbox, rejection of an upstream environment mismatch, and preservation of old bindings without granting capacity. The real iOS Sandbox proof is still awaiting user interaction; no production identity verification is claimed. Source changes are included in the main reconciliation. Reference: https://docs.world.org/world-id/sandbox/sandbox-access.


## Second wallet verified with iOS Sandbox — 6 November 2026

Confirmed a fresh Sandbox binding for 0x860eA021187e82547C84D71EA8a02Fd21B0e03d2 in the authenticated application store. Its identity identifier differs from both existing gate bindings (identifiers were compared privately and not exported). It is not yet bound on the capacity gate because no first voucher trade has been broadcast. A 0.1-token quote was below the engine's minimum priced position; a 1-token public-engine quote succeeded at total 0.998925, with all payouts shown and a deployed-router simulation accepted using the existing API signer. This is a simulation, not a purchase. Evidence: docs/world/sandbox-third-wallet-readiness.json. The user must complete the wallet purchase before the third gate binding and A's three-member vote setup can be confirmed.


## Third gate identity confirmed — 6 November 2026

User transaction 0x26a642f29c9bb2c6a90ec7d23c540d66d66668f2d83ad9554a83f19d135b78c5 succeeded in Sepolia block 12075973. This was a Mumbai event-1 Yes purchase (not the earlier public-engine simulation): NFT #3 is owned by 0x860eA021187e82547C84D71EA8a02Fd21B0e03d2, paying 0.997936 test tokens including 0.002985 fee. Receipt calldata and paid amount match the saved app quote; token transfer and NFT owner were independently verified. Its onchain gate identity equals the application's Sandbox-backed binding and differs from the deployer and ENS owner. All three gate bindings are nonzero and distinct. Identity identifiers were not exported. Evidence: docs/world/sandbox-third-wallet-purchase-sepolia.json.

A can now add the three wallets to Mumbai membership and open the proposed vote-resolver event 3 with ENS owner as proposer, before it closes. Suggested close remains two hours after setup. Public signed ENS import, challenge/finalize and claim for a new event-3 position are still pending. Existing position #3 selects event 1; it is not automatically a position on the future voting event.


Verification clarification: the ENS owner has an app-confirmed staging proof and the second wallet has an app-confirmed Sandbox proof. The deployer has a distinct nonzero gate binding; its underlying World proof provenance has not been independently verified by this app. Gate eligibility must not be described as proof that all three completed production World verification.


## Main reconciliation — signed ENS, Sandbox and redesigned apps

Reconciled the signed ENS publication/import UI, iOS Sandbox support, World error handling and third-wallet evidence with upstream ecaeda4 (PRs #12, #13 ENS vote setup script, and #14 shared design system/web/admin redesign). Preserved the new globe and both interfaces; the import conflict was resolved by retaining both design imports and the ENS proposal component. Frozen dependency installation passed. Full pnpm check with network access for the redesigned Google Fonts passed: 332 tests (78 app/World/ENS/helpers, 210 Solidity, 17 pricing, 27 client), five optional network/fork checks skipped. Both production builds, workspace types, ABI synchronization, contract compilation/formatting and compatibility checks passed. No private .env, signing key or local database is included. The running local World environment remains Sandbox. Public ENS voting setup/import/finalization is still pending; the three gate bindings are confirmed, with deployer World-proof provenance unverified by this app.


## Event 3 criteria correction — 6 November 2026

Verified all four supplied event-3 setup receipts succeeded, criteria hash matches the exact question, vote is Open with the expected proposer and three electors, and the main-app ENS context works. Before close, preview returns OutsideWindow as intended. Found a logical conflict: the frozen criterion requires import before close, while _checkWindow forbids it. The user explicitly selected creating a new event with a publication-before-close criterion, rather than demonstrating a truthful No on event 3. A corrected event-4 request is in docs/HOW_VERTIGO_WORKS.md. No outcome was signed, no records were published and no event was changed by the agent. Setup evidence: docs/ens/mumbai-event3-setup-validation.json.


## ENS booth evidence refresh — 6 November 2026, 17:34 IST

Prepared Vertigo ENSv2 Booth Brief.md with a status matrix, spoken pitch, actual ENSv2 permission/read semantics, main-app demonstration steps, public receipt links, architecture and honest remaining work. Fresh read-only checks confirm Mumbai canonical resolver/engine record, event 3 open with empty outcome records and no imported snapshot, and event 4 undefined. Reverified the saved public org.vertigo.evidence grant and delegated-write receipts; current delegate scoped/root rights are absent and write simulation is rejected. No distinct public revocation receipt is saved, so the brief separates that evidence gap from the implemented/fork-tested revoke flow. Evidence exported to docs/ens/booth-status-sepolia.json and docs/ens/booth-permissions-sepolia.json. No public writes were performed and no complete public signed-import cycle is claimed.
