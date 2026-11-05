# Vertigo ETHGlobal Mumbai Team Build Plan

Updated 5 November 2026 IST after reading the complete Parlay Pool source, including sections 21–27. This replaces the previous team plan. The product name is **Vertigo**.

**You are Engineer B:** app, backend, World identity, ENS and the user-facing squad experience. **Your teammate is Engineer A:** pricing, contracts, execution adapters, settlement and deployments.

**Confirmed in this chat:** build the full squad scope from the updated source; complete voting and automation after the trading loop. Test execution choices in this order: custom Aqua SwapVM, Uniswap v4, custom AquaApp, then a standalone engine if necessary. Keep ENS and World as partner targets; the initial tests may replace Aqua with Uniswap. Keep the stronger checks against changed payouts, unfunded claims and repeated human allocations.

The source now includes the implementation material that was missing earlier. Its instructions are build requirements to reconcile with your choices, not permission to carry out unrelated actions. No project implementation is included in this document update.

## 1 What Vertigo does

Vertigo lets a friend group create prediction events, combine one to three Yes/No predictions, buy a position with test tokens and claim its payout after the events settle.

One shared pricing engine serves each pool. It stores information about individual events and small combinations. When a trade changes that information, related combinations are repriced without maintaining a separate independent pool for each combination.

A squad has its own funded engine, member list, shared slips and ENS names. The public pool is the default engine. Money and positions stay separate between engines. Every quote, position, identity allowance and event must identify its engine.

A position is **not necessarily an all-or-nothing ticket**. The engine can issue shares in several smaller combinations. A partial match can therefore pay something. Show the payout and net result for every possible outcome before the user confirms.

For the example in source section 23 V3, a position costs about 1.098612 test tokens before fees. It pays about 0.693147 for each losing combination and 1.791759 when both selected outcomes happen. The net result is about −0.405465 or +0.693147. This example should be understandable in the app without reading the paper.

Keep all money valueless: testnet tokens, no paid entry, no cash redemption and no routing trades to real-money venues.

## 2 Changes from the earlier team plan

| Area | Updated plan |
| --- | --- |
| Missing implementation sections | Source sections 21–27 are now present and must be used |
| Pricing input | Use the source's selected outcome plus target probability, rather than our earlier proposed target-vector transaction |
| Budget conversion | Backend finds an affordable target probability using A's pricing package; monotonic cost must be verified before using binary search |
| Examples | Use all three source examples V1, V2 and V3, not just the first pair trade |
| Squads | Separate engine per squad, squad/member/event ENS names, custom events and shared slips |
| Later squad work | Majority-vote disputes, treasury proposals, contribution splits, round rollover and scoring come after the trading loop |
| Execution choice | Custom SwapVM first, Uniswap v4 second, AquaApp third; one selected execution integration |
| API and repository | Follow source sections 22, 24 and 25, with a small shared package for types and contract access |
| Live updates | Use the source WebSocket route; polling remains the backup |
| Risk checks | Retain protected collateral, payout-aware quote protection and shared identity accounting |
| Probability clamp | A reference-code issue was reproduced; do not port that rule unchanged |
| ENS expiry | Keep evidence accessible until finalization; expiry must not prevent settlement |

Sections 18 and 2 of the source still call squads stretch or exclude custom events. The later sections and your explicit answer take priority: squads and custom events are core.

## 3 Build stages and scope

Full scope is the target, but later stages must not block an early usable trading flow.

| Stage | Required result | Owner |
| --- | --- | --- |
| Trading loop | Verify, quote, pay, record a position, update connected prices, resolve and claim | A and B |
| Full squad foundation | Public engine plus factory-created squad engine, squad room, member/event names, custom event, shared slip | A and B |
| Disputes and treasury | Challenge window, member voting, treasury proposal approval, contribution-based position/payout splitting, group limits and cooling-off policy | A contracts; B app and ENS |
| Automation and scoring | Fresh round deployment, retiring old rounds safely, log-score leaderboard, public hosted app | A lifecycle rules; B keeper service and UI |
| Presentation and hardening | Comparison chart, readable graph, mobile pass, partner evidence, rehearsed demo | B assembles; A supplies technical evidence |

The source's venue-referenced prices and World Agent Pass remain optional. Chat can start as a simple squad message feed; it is not a prerequisite for the first trade. Do not add another execution adapter just to enter another prize.

There is no longer a fixed “seven seeds plus one reserved squad event” rule. Each engine has its own event list. Start with up to eight for the demo, support up to twelve only after gas and storage checks. Events used together must belong to the same engine.

## 4 Decisions and remaining questions

### Confirmed decisions

| Decision | Value |
| --- | --- |
| Name | Vertigo |
| Roles | You=B; teammate=A |
| Scope | Full updated squads; voting and automation after trading |
| Execution order | SwapVM → Uniswap v4 → AquaApp → direct engine |
| Partner selections | ENS and World, plus the successful Aqua or Uniswap integration |
| Protection | Keep stronger payout, collateral and identity checks while updating interfaces |
| Objective resolution | Chainlink CRE, normally not submitted as a fourth partner |
| Money | Valueless test tokens only |

### Decision status after the latest user answers

| ID | Question | Who resolves it and when |
| --- | --- | --- |
| Q1 Technical gate | Correct the probability clamp and validate budget search | A chooses a tested correction; no further product permission needed |
| Q2 Decided | Public trading, ENS and finalization on Ethereum Sepolia | No trusted cross-chain outcome relay in this release; mainnet data reads are observations, not money movement |
| Q3 Decided | Per-squad allowance for independently funded pools; a global limit for shared promotional subsidy | See section 20; treasury has a separate bounded allocation |
| Q4 Decided | Fixed verified-member snapshot, strict majority, timed challenge/vote and published VOID payout | See section 20; implement before opening disputed events |
| Q5 Decided | Fixed round contributions, majority-approved treasury orders, bounded treasury spend and no withdrawal against liabilities | See section 20; later stage after trading |
| Q6 Selected | Three price, two chain-activity and three squad events | See section 20; addresses, future block and deadlines fixed at seeding |
| Q7 Partner test | Obtain usable ENS parent, credential setup, upstream contract/token addresses and matching SDKs | Initial partner tests; do not assume availability |
| Q8 Organizer check | Confirm event deadline and eligibility treatment of preparation | Humans check Dashboard/staff |

Multi-scenario payouts, including partial-match payouts, are explicitly accepted by the user. The user delegated event, dispute and treasury-policy selection; section 20 records the chosen rules. Only Q1's technical correction, partner access/deployments and organizer facts remain open. No implementation may assume an untested adapter works on Sepolia.

## 5 High level system design

An **engine** is one pool's contract and pricing state. An **adapter** connects that engine to Aqua or Uniswap. A **keeper** is a small scheduled service that performs allowed maintenance transactions. An **indexer** reads contract logs into the app database.

```mermaid
flowchart LR
  W[Wallet and browser B] --> API[Backend B]
  API --> WORLD[World proof verification]
  API --> M[Pricing package A]
  W --> AD[Selected execution adapter A]
  AD --> E[Engine and position records A]
  F[Squad engine factory A] --> E
  E --> V[Protected collateral A]
  E --> R[Event registry A]
  ENS[Squad member and event ENS names B] --> API
  ENS --> FINAL[Outcome finalizer A]
  FINAL --> R
  CRE[CRE workflow A] --> R
  E --> IDX[Log reader and database B]
  R --> IDX
  IDX --> API
  API --> W
  KEEP[Keeper service B] --> F
```

The browser requests transactions; contracts decide whether they are allowed. The backend prepares quotes, verifies World proofs, signs allowances and serves indexed data. The database is not the authority for ownership, balances, final results or vote eligibility.

Keep the pricing library independent of Aqua and Uniswap. A owns one TypeScript implementation and one matching Solidity implementation. B imports the TypeScript package rather than writing pricing calculations again.

### Order flow

1. User selects the engine, one to three events, Yes/No sides and a budget.
2. Backend reads one consistent engine snapshot and uses A's package to find the target probability.
3. Preview returns the actual cost, fee, purchased shares and every scenario payout.
4. If needed, World verifies the person and the backend issues a wallet-bound allowance.
5. User approves the token if necessary and submits through the selected adapter.
6. The contract checks the engine, quote version, deadline, cost limit, identity allowance, event status and funded liability.
7. Payment, pricing changes and the position record succeed together or all revert.
8. B's log reader updates positions and pushes the changed prices to the browser.

### Settlement flow

Objective event: pinned external observation → CRE report → checked receiver → final event result.

Subjective event: permitted ENS writer → contract snapshots proposal → challenge period → vote if challenged → finalizer records result permanently.

After every selected event is final, claim pays from the purchased shares. Later ENS edits or new quotes cannot change that position's payout.

## 6 Initial partner and network tests

Use source section 21 S1–S5 as the checklist. Allow at most three focused hours for the initial execution tests and record evidence in docs/SPIKE.md. Ask mentors after thirty minutes on the same blocker.

| Result | Build | Execution partner |
| --- | --- | --- |
| SwapVM can call the engine and create the position atomically | Custom Aqua SwapVM adapter | 1inch |
| Otherwise, the v4 hook proves token settlement and receipt ownership | Uniswap v4 adapter | Uniswap |
| Otherwise, a qualifying custom AquaApp works | AquaApp adapter | 1inch |
| None succeeds | Direct engine for the working prototype | ENS and World only; explain the failure |

This ordering is now authorized by your reply. ENS is still core; the source's automatic “drop ENS at M4 and replace it with CRE” rule does not override that choice. If ENS is blocked, present the specific failure and options to you.

For every execution path prove: actual incoming and outgoing token transfers, unique position ownership, no partial/unbacked position, correct quote behavior, and three-leg gas. A unique payout record cannot simply be called an interchangeable ERC-20 token.

Aqua requires official contracts and real transfers; modified SwapVM redeployments are permitted and local forks are allowed. Confirm that the exact proposed premium/claim cash flow qualifies. [1inch requirements](https://ethglobal.com/events/mumbai/prizes/1inch)

Uniswap needs a proven hook with the right address permissions and token settlement. A hook callback by itself does not establish that the engine can pay its claims. If selected, produce FEEDBACK.md and submit the developer feedback form. [Uniswap requirements](https://ethglobal.com/events/mumbai/prizes/uniswap-foundation)

ENS requires mainnet or Sepolia. Use Ethereum Sepolia for the public engine and ENS finalizer. An identical-looking Aqua address is not proof that Aqua is deployed there. Check deployed code, current versions and mentor guidance. [ENS requirements](https://ethglobal.com/events/mumbai/prizes/ens), [Aqua deployment list](https://raw.githubusercontent.com/1inch/aqua/main/deployments.md)

Public engine, ENS and finalizer must share Sepolia. Do not add a trusted cross-chain outcome relay. A local Aqua fork may provide separately labeled partner evidence, but it is not the Sepolia transaction. If a qualifying execution route cannot run on Sepolia, report the blocker instead of silently changing the chosen public chain.

A deployment manifest at deployments/CHAIN_ID.json lists every engine, its event registry, collateral, selected adapter, factory, identity gate, CRE receiver/mode, ENS names/resolvers/finalizer and deployment blocks. Include versions, upstream commits, chain IDs and supported token decimals. B reads this file; no separately pasted component addresses.

## 7 Pricing rules and the reference issue

Source section 23 is the implementation starting point. Its V1–V3 examples were checked by running the supplied Python in memory during this review:

| Example | Result reproduced |
| --- | --- |
| V1 pair trade | Total premium 1.0704414117014134 |
| V2 fixed-truth sequence | Premiums 0.5108256237659901 and 1.5786662537673464; repeat costs 0; worst loss 0.906240396020654 |
| V3 consumer order | Premium 1.0986122886681098, equal to ln(3) |

These checks support those examples only. They do not prove the clamp, monotonicity, general invariants or Solidity implementation.

### Rules to carry across both implementations

- Number events from zero. A selected event set is encoded by a uint16 mask.
- Sort selected event IDs ascending. The lowest ID is the most significant outcome bit.
- Process smaller subsets first, then ascending mask; flatten purchased-share arrays in that same order. Three legs have seven subsets and 26 entries.
- Start stored pricing blocks at zero. Combine the matching lower-order blocks to quote a larger book.
- At each step, earlier smaller blocks already include their updates. Compute the new own block, subtract its existing value, then shift all differences by minus their minimum. This makes purchased shares nonnegative, with at least one zero.
- Charge that step's own before/after cost. Unpaid repricing of larger books is not extra purchased shares.
- A claim sums the stored purchased shares for the actual outcomes. Never calculate holdings from the final aggregate pricing state.
- Use WAD, meaning integers scaled by 10^18, for probabilities, shares and internal cost. Use a 6-decimal test token at the payment boundary.
- Round payment up and payout down to the token's smallest unit, not to a whole token. Define precisely whether shares are quantized; source “minted contracts round down” does not state the target precision.
- Use stable logarithm/exponential math and explicit input limits. Review the source's absolute Q/b limit of 50: uniform shifts leave prices unchanged, so distinguish genuine dangerous differences from accumulated constant offsets.

### Why the clamp needs correction

The source clamps every target entry into [0.02, 0.98] and then divides by the sum. That division can put entries below 0.02 again. It also changes the selected probability.

In the supplied reference, a fresh three-leg order requesting probability 0.98 produces effective probability 0.875. Other target entries become about 0.017857. A subsequent order requesting the current probability still costs about 0.326112 test tokens, because the clamp changes the target again.

Therefore do not assume:
- every effective target entry is at least epsilon;
- the selected target equals the user's requested probability;
- a no-change order costs zero after clamping;
- the same probability bound holds after automatic repricing;
- cost is safe to invert by binary search without checking it.

For Q1, A is authorized to compare validated feasible targets with a normalization rule that preserves already-valid distributions. The corrected rule must define an effective selected probability, reject impossible inputs, leave a no-change target unchanged, normalize exactly and pass repeated-order tests. B must display the effective result, not a fictional requested target. Record the tested rule and new boundary examples before freezing the client.

### Budget to probability

Adopt the source build_target rule: pin the chosen pattern to pStar and scale the other patterns in proportion to the current book quote. This is the same proportional direction as the earlier interpolation proposal, but the contract now takes pStar explicitly.

Use a copy of state for previews. Once Q1 is fixed and non-decreasing cost is established on the allowed interval, search for the largest affordable pStar. If no valid target fits, explain that outcome. Do not silently spend above budget or assume pStar can always reach 1−epsilon. Reject zero/dust orders at execution while preserving a mathematical zero-cost no-change preview.

### Required numerical checks

Port V1–V3 with full-precision expected values, plus noncontiguous event masks, mixed Yes/No selections, repeated trades, extreme targets, rounding boundaries and nonzero starting state. Compare at least 10,000 valid randomized trades up to eight events and three legs. Aim for absolute 1e−9 agreement in quotes and whole-token costs, and identical rounded payment/payout amounts.

Keep a separate high-precision reference so two copies of one bug do not appear to validate each other. Record random seeds and invalid-domain rejections. Check operator loss against the paper only for flows satisfying its stated assumptions. [LOPMM v3](https://arxiv.org/html/2607.18299v3)

## 8 Collateral and limits

Keep the source's theoretical loss estimate as a visible analysis/early-stop measure. It is not enough to promise every purchased position can be paid. Its probability-bound assumption is not established by the supplied clamp.

Also maintain an actual liability check: for each open position, reserve its maximum scenario payout. The sum of those maxima is conservative because the worst scenarios may differ, but works for a small prototype. Protected token balance after incoming payment must cover that sum, the agreed fee treatment and a buffer. Claim releases the position's reserve and pays its actual amount.

Keep collateral in a locked contract, not an ordinary wallet that can spend it elsewhere. If Aqua draws from a maker vault, isolate its strategy and reconcile virtual and actual balances after claims. A squad's funds cannot subsidize another engine without an explicit rule.

Apply per-person spending limits, per-engine notional limits, pause and signer rotation. Do not reduce consumed allowance after a claim. Keep treasury funding separate from permission to spend treasury money on trades.

## 9 Shared contract and API agreement

Source sections 24–25 are starting interfaces, not already frozen interfaces. A and B must publish the final types together before dependent real integration.

Create packages/interfaces with contract ABI (the machine-readable function definitions), request/response types, voucher signing types, event meanings, manifest validation, error codes and examples. A owns edits after shared review. Add packages/protocol-client so B gets ready-to-use reads and transaction building without constructing router instructions.

### Contract changes to reconcile

| Source starting point | Final agreement to establish |
| --- | --- |
| previewTrade(mask, side, targetPriceWad) | Keep these economic inputs; also return actual effective target, cost, fee, deltas, scenario payouts and quote state reference |
| trade/tradeFor with maxPremiumUsdc | Define the limit as total payment including fees, or name separate limits explicitly; add expected state version or equivalent payout protection |
| tradeFor(trader, ...) | Only registered adapters; prove the actual wallet authorized that request; no arbitrary trader impersonation |
| Voucher fields in section 24 | Bind wallet, engine/pool, human, allowance period, cap, expiry and nonce; agree shared accounting scope under Q3 |
| EIP-712 name ParlayPool | Use a deliberate Vertigo domain and version, actual chain and verifier contract; update test signatures together |
| Event outcomes 0/1 plus state | Adopt this source encoding: state 0=open, 1=closed, 2=resolved; outcome 0=No/1=Yes/2=Void is meaningful only when resolved. Void is the section 20 addition; update all clients and fixtures |
| Flattened uint128 deltas | Specify scale and overflow range; add indexing fixtures and immutable per-position records |
| maxLossBound and reserve views | Distinguish theoretical estimate, actual balance and outstanding funded liability |
| Events TradeExecuted/BlockUpdated/Claimed | Keep source names; add engine, version, position and block identity needed for reliable indexing |
| createEvent and resolve | Permissioned creation; immutable criteria once traded; only checked finalizer/CRE receiver may settle their configured events |

Strict quote-version matching is the default protection. Another trade can change payouts as well as cost; max payment alone does not protect what the user bought.

### Identity allowance

The server checks World proof context and binds the verified person to the wallet. The signed voucher is not the World proof itself: the backend remains a trusted signer.

Repeated valid vouchers may authorize spending only against the same persistent used allowance; they never reset it. Reject conflicting messages with the same nonce, expired/wrong-chain/wrong-engine signatures and a second bound wallet. Q3 is settled: use separate per-squad limits for independent funds plus a shared promotional-subsidy limit; apply the section 20 policy.

The source allows small unverified trades; the previous plan defaulted to browsing only. Permit an unverified demo tier only from a globally limited faucet budget. It cannot be described as one-person protection. Start with one suitable verified credential, add another only when its uniqueness/assurance meaning is understood. [World credentials](https://docs.world.org/world-id/idkit/credentials)

### API and representation

Follow the source routes. Extend them consistently rather than maintaining two APIs:

| Route | Required behavior |
| --- | --- |
| GET /api/markets | Events, engine identity, source/status, probabilities and relevant book quotes |
| GET /api/quote | engine, legs, side and stake → pStar/effective target, premium, fee, deltas, full payout/net table, contribution breakdown, version, expiry and max total payment |
| POST /api/idkit/rp-signature | Server-only request signing, bound to authenticated wallet/session and configured action |
| POST /api/idkit/verify | Verify original payload with World, validate returned context, issue signed allowance |
| GET /api/positions/:address | Positions grouped by engine, purchased shares, claim status and scenario results |
| POST /api/events | Authorized custom-event preparation/creation flow; never an unauthenticated transaction sender |
| GET /api/squads/:id | Names, members, treasury, engine, events, shared slips, proposals and votes |
| POST /api/demo/replay | Admin-only reproducible comparison |
| WS /ws | trade, block, resolved and squad updates, with reconnect cursor/snapshot |
| GET /health | Backend, RPC, indexed block and active manifest/version |

Use the source's decimal strings in whole test-token units for API money and decimal probability strings between zero and one. Contract calls use integer raw units/WAD. Put exact parsing/formatting in one shared helper; never pass through JavaScript floating-point money. Name raw fields with Raw and WAD fields with Wad when exposing them. Show payout minus premium minus fees as net.

The contribution breakdown reports the actual stored pricing-block contributions. It is not an additive percentage decomposition and must not be labeled as such.

B may build UI against a fake provider immediately. It must include stale quotes, rejected wallet signatures, expired allowance, duplicate identity, insufficient reserve, unresolved/double claims, failed votes, late ENS writes and delayed indexing. Label fixture mode visibly; no fake explorer receipts.

## 10 ENS and squad design

Implement source section 27 as real functionality:

- One squad subname under a parent the team controls.
- Member subnames that resolve to wallets.
- Event subnames carrying question, close time, rule, source, outcome, evidence and engine/chain.
- Squad admin can create/revoke member and event names.
- Creator edits descriptive records only before the closing boundary; criteria affecting purchased payouts are already frozen before trading.
- Designated resolver writes only outcome/evidence and only after close.
- App reads the actual names/records, not hard-coded copies.

A squad's engine address and chain must be in its records. A's factory returns a new engine and config; B creates/links the names and room. If a minimal proxy is used, initialize atomically and only once; the implementation address is fixed and funds remain isolated.

ENS roles do not automatically implement time locks or voting. Test the exact current contracts. Use wrappers or a custom compatible resolver if necessary, with the supported design agreed at the ENS booth. Key-scoped Permissioned Resolver grants can cover all names served by an instance; isolate permissions at the intended squad/event boundary. A resolver proxy's upgrade and record-link powers are also part of the trust model. [ENS resolver documentation](https://docs.ens.domains/ensv2/permissioned-resolver/)

Nontransferable members and expiry behavior are requirements to investigate, not capabilities to claim before testing. A name expiring exactly at close plus challenge time can disappear before the keeper reads it. Preserve the final proposal onchain and provide a finalization grace period or archive. Demonstrate name expiry without deleting the only settlement evidence.

### Subjective outcome and disputes

B writes an agreed, versioned outcome payload. A's proposeFromEns reads the pinned resolver and snapshots payload hash, event criteria, engine and evidence. Contract time starts the challenge window; a writer cannot backdate it. Changed payload starts a fresh window. Finalization copies the accepted result permanently into the engine registry.

Use the fixed membership, voting deadlines, strict majority and VOID settlement rules in section 20. Do not let a squad admin add voters after seeing a disputed result. VOID payouts must be specified and tested before the event opens; they are not an invented refund after a dispute.

A enforces votes/finalization onchain. B provides proposal, challenge, vote, progress and final-result screens. A database vote count cannot authorize settlement.

### Treasury and shared slips

A shared slip is a saved proposal that members can join with their own stake. It does not itself move treasury funds.

After the trading loop works, add the source's treasury proposal/approval flow. Record each contribution and how ownership/payouts are split; enforce approvals onchain. Do not mix vote approval, pooled subsidy and pooled trading ownership. Section 20 defines withdrawal and approval policy. If positions remain nontransferable, store explicit beneficiary allocations instead of pretending they are tradable tokens.

## 11 Events, CRE and rounds

Section 20 selects all eight demo events. Five use pinned public observations; three use a designated squad resolver and explicit evidence. Their concrete future blocks, thresholds and deadlines are recorded before trading. Display-only seed probability must not disagree with the engine's real initial 50/50 pricing.

Every event needs a frozen question, engine-local ID, closing time, observation time/window, threshold and comparison rule, unit, source URL/JSON path, freshness requirement, failure behavior and evidence hash. Distinct crypto prices are plausibly related; their exact probabilities are not “correlated by construction” merely because they share a cluster label.

A owns CRE code and receiver. B owns the source endpoint/host when controlled data is needed. Use official CRE runtime clients and the documented receiver interface, not guessed callback signatures. Check forwarder and report identity; bind engine/event/criteria and reject duplicates.

A successful simulation is useful evidence, but only a broadcast and observed registry change can make a real testnet claim ready. Simulation mock forwarders and deployed CRE forwarders have different trust assumptions. Label them.

Never trade after the chosen event closes. Do not reset a closed event with unpaid positions. Rollover deploys a new engine/round; the old engine stays claimable and discoverable. B's keeper calls A's bounded lifecycle methods with a limited test key. It must not withdraw liabilities or invent outcomes.

Scoring comes after settlement. Define the log-score formula, snapshot/time, probability floor and which forecast counts before publishing a leaderboard. Avoid ranking funded position size as if it measured forecasting skill.

## 12 Repository and independent work

Adopt the source's package layout under a Vertigo root; replace our earlier apps/web and apps/service paths:

| Path | Owner | Contents |
| --- | --- | --- |
| packages/interfaces | A, reviewed with B | Shared types, ABI, voucher/report/ENS encodings, fixtures and manifests |
| packages/protocol-client | A | Ready contract reads, previews and transaction building |
| packages/lopmm-core | A | Pricing, target building, payouts, loss and independent-book reference |
| packages/contracts | A | Foundry engine, registry, factory, vault, identity gate, voting/treasury and adapters |
| packages/api | B | API, World, database/log reader, WebSocket and keeper orchestration |
| packages/web | B | Next.js UI, wallets, ENS squad/member/event flows, votes and treasury screens |
| packages/bots | B orchestration; A math | Seeded traders and the same-input comparison flow |
| packages/cre | A | Objective-resolution workflow |
| packages/ens | B | Official ENS scripts/wrappers/fixtures isolated from A's engine code |
| deployments, scripts/deploy | A | Reproducible deployment, seeding and chain manifests |
| docs/ENS.md, docs/DEBRIEF.md | B | Actual ENS calls, World success/alternative and integration feedback |
| docs/PLAN.md, docs/SPIKE.md, docs/STATUS.md | A coordinates; both contribute | Frozen boundaries, technical evidence and handoff status |

Use one pnpm lockfile and pinned dependency versions. A owns root configuration/lockfile changes; B requests additions as a package/version list. Both work in separate checkouts/branches, for example codex/protocol and codex/application.

A must not wait for B's UI to test contracts. B must not wait for finished Solidity to build screens, World or ENS scripts. B consumes frozen fixtures until the real client is available. Do not interpret “tests before UI” as forcing the whole team to wait: numerical dependants wait for validated math; mock screens do not.

Use small commits. Run meaningful package checks during work and the workspace/Foundry checks before sharing integration commits. Source milestone tracking belongs in docs/STATUS.md: done, broken, next, interface version and commit. Do not spend the hackathon running unchanged unrelated tests after every copy edit.

## 13 Engineer A delivery plan

A delivers the pricing and money-handling half, plus the contract rules B consumes.

| Work | Deliverable | Passing evidence |
| --- | --- | --- |
| A0 Shared agreement | Final source-derived types, units, encodings, fixtures and client functions | B can import/use fake provider without A's live branch |
| A1 Initial tests | S1–S5, network choice and chosen adapter | Code/trace/receipt evidence; no assumed token representation |
| A2 Math | V1–V3, corrected Q1 policy, budget search, payouts/loss | Reference tests, repeated/extreme cases and numerical agreement |
| A3 Trading core | Engine, ledger, vault, registry, identity gate | Payment rollback, reserve, cap, stale quote and every-scenario claim tests |
| A4 Execution | One selected adapter and ready transaction client | Real token movement with atomic position creation |
| A5 Resolution | CRE receiver, ENS proposal/finalizer and immutable outcomes | Valid resolution/claim and invalid/replayed report rejection |
| A6 Squad core | Factory, per-squad funding/config and event ownership | Two engines with separate state and funds; B creates actual named squad |
| A7 Later squad rules | Voting, treasury approvals, beneficiary shares and lifecycle methods | Approved Q4/Q5 rules enforced in contracts; failed-path tests |
| A8 Deployment/release | Manifests, gas, verification, setup and technical evidence | Clean reproduction and final integrated acceptance |

A writes granular design in docs/protocol/DESIGN.md. Include equations, units, storage, call order, admin powers, liability rules and numeric limits. Keep internal design choices inside this boundary.

## 14 Engineer B delivery plan

You deliver the complete application and ENS/World integrations.

| Work | Deliverable | Passing evidence |
| --- | --- | --- |
| B0 Fake provider and screens | Typed API/client, quote/payout/position flow | Full fake journey and negative states |
| B1 World | Wallet challenge, server verification, voucher signing, shared human binding | Correct credential success and duplicate-wallet/cancel/wrong-context rejection |
| B2 ENS | Real squad, member and event names; permissions and records | Scripted creation/read/write/revoke/expiry and wrong-role tests |
| B3 Trading UI | Discover, engine switcher, slip, payout breakdown, transaction/claim states | Correct target, fees and net results on mobile |
| B4 Live data | Persistent database, log backfill, WebSocket/reconnect | Restart, duplicate log and reorg tests without duplicate positions |
| B5 Squad core | Room, invite/member flow, custom event and shared slip | Real named squad connects to its own funded engine |
| B6 Later squad experience | Challenge/vote/treasury/contributions/chat | UI reflects actual contract decisions; no fake approvals |
| B7 Bots and comparison | Deterministic honest-flow replay and duel | Identical external flow, seed/config labels and reproducible output |
| B8 Automation/release | Keeper, round history, scoring UI, hosting, README and video | New round without losing old claims; clean setup and partner evidence |

B writes docs/app/DESIGN.md and docs/ENS.md. Include screens/states, API/auth, retention, database/log recovery, ENS permissions and hosting. Keep server keys out of frontend variables.

Because the expanded plan adds substantial work to both roles, re-estimate after M1 and again after the first real trade. Aim for roughly balanced focused time, rather than preserving the earlier 24–28 hour estimate after adding factories, voting and treasury ownership. If late, cut optional integrations and polish first; ask before removing confirmed squad scope.

## 15 Milestones and combining the work

Follow the source milestone names so both agents refer to the same gates.

| Gate | Required evidence |
| --- | --- |
| M0 Agreement | Roles/choices recorded; shared types, fake fixtures and source corrections agreed; secrets/account access ready |
| M1 Feasibility | S1–S5 with evidence; chain/adapter chosen; actual World verification; ENS name+record script; CRE simulation |
| M2 TypeScript math | V1–V3, corrected clamp/no-change behavior, required properties, honest-flow bots/reference comparison |
| M3 Solidity math | Vectors, 10,000 valid randomized parity cases, actual gas/bytecode report, negative contract checks |
| M4 First joint integration | Verify → quote → selected adapter → position → BlockUpdated → UI; actual ENS reads/writes in app |
| M5 Settlement | CRE broadcast resolves objective event; stored-share claim pays exact amount; controlled sources labeled |
| M5b Squad foundation | Factory-created squad engine, names, members, custom ENS event, shared slip and named-room claim |
| M6 Presentation | Graph ripple, payout table, reproducible duel, mobile pass |
| M7 Later complete scope | Approved disputes/treasury flow, round rollover, scoring and public hosted release |
| M8 Hardening | Limits/pause/failures, clean setup, evidence, attribution, recording and rehearsal |

Two integration sessions are essential even though most work is separate: M4 tests real quote/payment/logs; M5b tests actual ENS bytes/permissions and squad-specific settlement. Final combination must not be the first time the two halves meet.

Final merge: freeze interface version → merge A/client/artifacts then B/app → install committed dependencies → run targeted and end-to-end checks → deploy one consistent manifest → backfill from deployment blocks → repeat with a fresh user/session → record final source commit and evidence.

Check the actual Dashboard deadline at the venue. Reserve the final six hours for integration/fixes/recording/submission and stop adding features ten hours before that deadline. If fewer hours remain, show the honest stage reached and discuss scope; do not quietly call incomplete voting or automation finished.

## 16 Tests and operational checks

- Math: correct masks, pattern order, V1–V3, normalization, repeated order, valid target range, monotonicity after Q1 fix and final rounded payment parity.
- Trade: wrong engine, stale quote, deadline, cost cap including fee, token failure, reentrancy, closed/uncreated event and insufficient reserve.
- Identity: wrong wallet/domain/environment/action, expired/conflicting voucher, second wallet and allowance reuse without reset.
- Claim: all two/three-leg outcome patterns, zero payout, wrong owner, failed transfer, repeated claim and unchanged historical payout.
- Squads: factory initialization once, fund isolation, membership snapshot, wrong-role/name writes, late edits, cross-squad permissions and resolver upgrades/relink assumptions.
- Voting/treasury: the agreed quorum/ties/deadline, changed membership, repeated votes, insufficient approvals, exact contribution/payout totals.
- Resolution: early, wrong source/criteria, wrong forwarder, repeated report, altered record, expired name and rejecting any unconfigured cross-chain relay.
- Indexing: interrupted backfill, duplicate logs, chain reorg, reconnect and UI confirmed-but-not-yet-indexed state.
- Rounds: old claims still pay after new engine deployment; bot/keeper cannot bypass limits.

For the duel compare the same externally generated targets and truth, liquidity setting, fees and horizon. Label synthetic data honestly. Paper historical results are citations, not evidence that our synthetic replay reproduced its dataset.

Use a persistent backend/database, limited keeper/test keys, authenticated admin routes and narrow CORS. Backfill from the manifest's deployment block, persist block hashes and replay safely after restarts/reorgs. Show pending versus confirmed state.

Commit .env.example names only: CHAIN_ID, RPC_URL, payout token/engine/registry config, DATABASE_URL, VOUCHER_SIGNER_PRIVATE_KEY, KEEPER_PRIVATE_KEY, World app/RP/signing values, CRE settings and ENS_NETWORK/ENS_PARENT_NAME. Frontend gets only public addresses/config. Never ship signer keys, proof payloads or authenticated RPC secrets in the web bundle.

## 17 Partner evidence and demo

| Partner | Show |
| --- | --- |
| Aqua if chosen | Official contract/release references, actual token transfers, instruction/app code, real commit history |
| Uniswap if chosen | Actual hook execution, public code, FEEDBACK.md and completed feedback form |
| ENS | Create squad/member/event names, actual discovery, record permissions, unauthorized write failure and immutable finalized result |
| World | Trust moment, proportionate credential, server verification, success and meaningful alternative, integration debrief |
| CRE supporting | Workflow/source rules, simulation mode/logs and real broadcast receipt if claimed |

Suggested three-minute core demo: open named squad → verify human allowance → review and buy a two/three-leg position → show connected repricing → show permitted/denied ENS outcome write → finalize an already-due proposal → claim. Resolve every selected leg. Record voting/treasury and round rollover as additional clips once complete; include their real status in the submission.

Use actual engine prices, full payout tables and a readable list beside the graph. No claim of global arbitrage-free pricing, guaranteed profit or unconditional paper loss bounds.

Keep README, diagrams, manifests, setup, docs/ENS.md, docs/DEBRIEF.md, docs/SPIKE.md, docs/STATUS.md and source/version references consistent. Include AI-use and reused-component attribution with meaningful human design/review work. Humans review final partner choices and external submissions.

## 18 Other partner research retained from the previous review

The following survey is background, not an instruction to add scope. Selected targets remain ENS, World and one execution partner.


This survey covers the remaining partners so a coding agent does not add another network merely to chase a prize. The product-fit conclusions are engineering judgments.

| Partner | Listed tracks and pools | Fit and decision |
| --- | --- | --- |
| 0G | Private Computer $5,000; Physical AI $5,000; Keep Building $3,000, Continuity; Agents That Pay for Themselves $2,000 | These require central AI/compute, embodied behavior, existing work, or a self-funding inference loop. Vertigo’s scripted demo traders do not satisfy that story. Exclude. [0G tracks](https://ethglobal.com/events/mumbai/prizes/0g) |
| Arc | DeFi app, mobile consumer agent, advanced stablecoin contracts, non-USDC Bridge Kit, and Continuity; $3,000 each | All require Arc Studio as the starting point. A separate Arc deployment would add work and diverge from the agreed workflow. Exclude unless the humans deliberately choose Arc before implementation. [Arc tracks](https://ethglobal.com/events/mumbai/prizes/arc) |
| Hedera | x402 $6,500; Tokenize Anything $5,000; No Solidity $2,000; Continuity $1,500 | These involve Hedera paid endpoints, Studios, native services, or prior Hedera work. Deploying a Solidity market alone does not meet them. Exclude. [Hedera tracks](https://ethglobal.com/events/mumbai/prizes/hedera) |
| Arkiv | Mirror $4,000; Build from scratch $4,000; Build existing $4,000; Node tooling $2,000; Swarm bonuses $500 each for scratch/existing | A public market catalog could fit Build, but visible reads/writes and several evidence files are required. A redundant log does not qualify. Adds another data system; exclude from baseline. [Arkiv tracks](https://ethglobal.com/events/mumbai/prizes/arkiv) |
| Whitechain | Operate $5,000; Tokenize $4,000; Scale $3,000; Continuity $3,000 | Requires Whitechain Sepolia and a designated test USDT payment; a self-minted token does not count. Weak fit for a prediction-pool prototype. Exclude. [Whitechain tracks](https://ethglobal.com/events/mumbai/prizes/whitechain) |
| Ethereum Foundation | Anon-RPC $5,000; frame-transaction alternative mempool $5,000; CROPS app $3,500; CROPS upgrade $1,500, Continuity | Useful future privacy/resilience work, but a qualifying property must be demonstrated. The baseline identity server and hosted indexer introduce explicit trust. Exclude from initial three. [EF tracks](https://ethglobal.com/events/mumbai/prizes/ethereum-foundation) |
| Definitive | Flash advanced orders in social app $2,500; creative advanced orders $2,500, Continuity | Requires actual advanced-order execution, not Vertigo’s own bespoke market. Adds unrelated execution and external publication requirements. Exclude. [Definitive tracks](https://ethglobal.com/events/mumbai/prizes/definitive) |

The Mumbai list also includes the ETHGlobal Finalist category. It is separate from choosing the three partner integrations. [Mumbai prize index](https://ethglobal.com/events/mumbai/prizes)


## 19 Reading the source alongside this plan

| Source section | How this plan uses it |
| --- | --- |
| 0–3 | Event eligibility, product pitch and original partner context; current human choices override outdated scope statements |
| 4, 7, 23 | Mathematics and V1–V3; clamp claims require the correction documented in section 7 here |
| 5–6, 21 | Independent engine and ordered adapter tests |
| 8–11, 24–25 | Contract/API/identity/CRE starting points, with shared stronger protections |
| 12, 22, 26 | Package layout, tests, milestone names, status and submission evidence |
| 17–18, 27 | Full squad/ENS design, followed by voting, treasury and automation |
| 19 | Atomic order lifecycle and quote protection |
| 20 | Optional venue references after the working core |

The original Parlay Pool file is preserved. Numeric examples were checked using its own reference; contracts, partner integrations and the revised probability rule have not been implemented by this document update. Keep remaining technical/partner/organizer gates in section 4 visible until resolved.


## 20 Adopted demo and resolution policies

Selected 5 November 2026 after the user accepted partial-match payouts, chose Sepolia, accepted separate squad/global-promotion limits, and delegated remaining event/voting/treasury choices. These are prototype design decisions, not claims that ENS or CRE provides them automatically.

### Keep the first build small

The essential release is a named squad, event list, one-to-three-leg pricing, person allowance, funded trade, connected repricing, outcome and claim. Keep one engine implementation deployed for the public pool and a demonstration squad. Build only the selected execution adapter.

Keep the previously approved full squad scope in later stages: treasury approvals/splits, chat, rolling rounds and scoring. Do not make the first trade wait for those screens. Name expiry is a demonstration of ENS capability, not a dependency of claims. Human voting is only an exception for subjective events; objective observations do not require routine votes.

### Who resolves events

At creation, the squad admin selects an objective source or a named consenting member who can observe the event. The source/resolver address, criteria, deadlines and evidence rule are fixed before the first trade. Prefer a human resolver without a position in that event; do not promise independence merely because an address has permission.

A human resolver posts a proposed result with evidence, not an irrevocable payout instruction. ENS stores its discoverable identity and permitted records. Our contract controls proposal timing, challenges and finalization. The ENS resolver contract serves records; the human event resolver judges an occurrence. They are different meanings of the same word.

For objective events, a CRE workflow applies the fixed rule to data, then reports to the configured Sepolia receiver. Its transmitter has no discretion to choose a different threshold. A manual CLI run is labeled as a triggered workflow, not an always-running decentralized service. A mock-forwarder deployment is a test trust model.

### Eight demo events

Choose a baseline Ethereum mainnet block N and a future observation block B=N+100 at setup. Use the latest finalized block as N. Freeze baseline feed observations, all thresholds, B and the Sepolia closing transaction/time in the manifest. Mainnet is read-only; every Vertigo trade and payout is on Sepolia. Close trading before B can be observed. If the planned closing/observation gap disappears, do not open the round.

| ID | Question | Evidence and resolver |
| --- | --- | --- |
| 0 | Is ETH/USD at B above its baseline value at N? | Official mainnet Chainlink ETH/USD proxy, read at N and B; CRE applies strict greater-than |
| 1 | Is BTC/USD at B above its baseline value at N? | Official mainnet Chainlink BTC/USD proxy, same rule |
| 2 | Did ETH outperform BTC between N and B? | Same two feed observations; compare relative changes by integer cross-multiplication |
| 3 | Is Ethereum base fee at B above its value at N? | Canonical block headers; CRE compares baseFeePerGas |
| 4 | Does block B contain more transactions than block N? | Canonical blocks' transaction counts; CRE compares strict greater-than |
| 5 | Does the squad finish its prepared pitch within three minutes? | Named witness, start/end recording with elapsed time, fixed attempt and deadline |
| 6 | Does the squad complete one new quote → trade → resolution → claim attempt within five minutes? | Named witness and transaction/recording evidence for a separate predesignated reference position that excludes this event and anything depending on it; explicitly a team-controlled demonstration |
| 7 | Do at least three people attend the squad's scheduled demo? | Named witness and consenting participants; fixed attendance observation time, no covert recording |

Prices/chain activity share observations; the squad events share one session. This gives useful related questions but does not guarantee correlation or interesting price movement. The market starts at its actual engine price; do not insert imaginary display-only probabilities.

Retrieve price-feed address, decimals, round ID, answer and updatedAt from the official deployment/docs. Only accept positive answers whose timestamps are not after the sampled block and are within two hours of that block's timestamp; freeze this freshness threshold. Validate feed-specific behavior before opening. Equal values mean No. If a required feed or historical block read fails, retry the same pinned observation, not a later “latest” price.

Wait for B to be finalized before posting chain/price outcomes. Allow 30 minutes after first observed finalization for retrieval; after an authenticated source-unavailable status and deadline, mark the affected event Void through the specified resolution path. Do not treat a single network request failure as proof of Void. Before enabling timed Void, A must implement/test the source-failure attestation and deadline checks. If this cannot be enforced, pause event creation rather than leave an unrestricted admin outcome setter.

For booth demonstrations that cannot wait for finalization, use the clearly labeled squad events for the live claim, and show prepared finalized objective-round evidence separately. Do not pass simulated future blocks off as live public observations.

Chainlink feed APIs expose round answers/decimals/update timestamps; Ethereum JSON-RPC supports block and historical contract reads. Those capabilities support the proposed observation method, not a claim the integration has been executed. [Feed API](https://docs.chain.link/data-feeds/api-reference), [Ethereum JSON-RPC](https://ethereum.org/developers/docs/apis/json-rpc/)

### Human resolution and voting

Use these explicit testnet defaults:
- At least three verified members are required to open a subjective event. Freeze eligible human IDs/wallets at creation; one person gets one vote regardless of stake. New members do not change that event's electorate.
- Resolver must post Yes/No and evidence within ten minutes after the event's observation window ends. Missing proposal makes the event eligible for Void.
- A proposal has a two-minute challenge window starting from its contract-recorded time. Any snapshotted member may challenge once with a reason/evidence reference.
- If unchallenged, anyone may finalize the proposed result after the window.
- If challenged, open a five-minute vote. Offer Yes, No and Void. Each member casts one immutable vote. An option wins only with strictly more than half of all eligible members, not merely half of votes cast.
- A winning majority may finalize early because remaining immutable votes cannot overturn it. Otherwise wait until the vote deadline; without a strict majority, finalize Void.
- Creator, admin and resolver cannot override a final outcome or reset the electorate. A resolver's power to write another ENS text value cannot reset an already challenged proposal.
- Keep the final proposal and outcome in contract storage. Let event names expire only after finalization and a one-hour demonstration grace period; expired names never erase claims.

Majority voting is a trust choice for friend groups. Verified membership reduces duplicate identities; it does not make a majority honest or prevent coordinated voting. Do not advertise this as a production-grade oracle.

### Meaning of Void

Add a final outcome Void, encoded as outcome 2 when state is resolved. This extends the source's Yes/No-only outcome interface and must be changed in every ABI/client/fixture together.

Void is not an automatic refund. For a position with Void legs, average its already-purchased payout across all Yes/No assignments of those legs, holding every non-Void result fixed. For three legs there are at most eight assignments. Average in internal precision, then round the final token payout down once. Fees remain paid. This payout never exceeds the position's original maximum, so it fits the conservative reserve policy.

Publish this rule before trading, and test one/multiple/all-Void combinations, majority timeout, missing proposal and claim-once behavior. Never replace it with a favorable price or post-dispute premium refund. This is a defined neutral settlement convention for the prototype, not a claim about an event's fair economic value.

### Person allowances

Each independently funded squad has a separate per-person allowance. Any token giveaway or shared promotional subsidy also consumes a global allowance keyed by the same verified human and fixed 24-hour UTC period across engines. Store both counters onchain in a shared gate; a backend-only global counter is insufficient.

Initial demo settings: 20 test tokens of fee-inclusive personal spending per squad/period; 40 test tokens of application-funded promotional credit per human/period; no unverified subsidized trading. These are valueless demo limits, not financial recommendations. Actual trades still require wallet payment and funded liabilities. A voucher never mints credit or resets consumed spend. Private squad funding does not consume the global promotional budget unless the application actually supplies its subsidy.

### Treasury rules for the later stage

- Fix one funding period before the round opens. Contributions determine immutable proportional ownership units for that round. No new deposits/ownership dilution after trading starts; use a new round for additional funding.
- Treasury orders require a verified proposer and strictly more than half of the round's snapshotted verified squad members approving the exact engine, selected sides, target, maximum total payment and expiry. No quorum shortcut or admin bypass.
- Approval expires after five minutes. If the quote's protected state has changed, requote and collect approvals on the new request; never execute a different payout vector under old approval.
- Cap cumulative treasury trading cost at 10% of initial round funding, and each order at 5%. This is separate from personal allowances and cannot be split across proposers to reset it.
- Treasury-owned positions pay the same round treasury. Contributors receive the final remaining balance in their fixed contribution proportions, with explicit rounding/dust handling. The app shows this beneficial ownership; it does not invent interchangeable receipt tokens.
- No treasury withdrawals while a position, disputed event or payout liability remains open. After every position has been claimed and the round closes, distribute remaining funds; no admin sweep of unclaimed funds.
- Pause treasury orders for two minutes after a claim whose loss is at least 5% of initial funding. Count only newly realized loss, and keep an explicit pause/unpause log.
- No permission to spend other members' wallets. Shared slips remain independent personal transactions unless a separate treasury proposal is actually approved.

These rules deliberately avoid changing ownership while assets and liabilities are moving. They are more work than the core app and stay after the first trading/ENS settlement milestones.
