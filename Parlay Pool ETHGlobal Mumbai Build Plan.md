# Parlay Pool: ETHGlobal Mumbai Build Plan

Team of 2 | Targets: 1inch Aqua (SwapVM), World IDKit, Chainlink CRE | Drafted 29 Oct 2026

## Agent brief (read first)

This document is the build spec for Parlay Pool, a consumer prediction-market app where friend groups build 1 to 3 leg parlays that one shared market maker (LOPMM) prices. Treat it as the source of truth. Sections 21 to 27 hold the implementation details; sections 0 to 20 give context and rationale.

Current decisions (4 Nov 2026):

| Decision | Value | Status |
| --- | --- | --- |
| Product | Parlay Pool: parlays of 1 to 3 legs, squads, custom events, testnet only | Final |
| Pricing engine | LOPMM (arXiv 2607.18299); exact algorithm and test vectors in section 23 | Final |
| Execution engine | Aqua/SwapVM adapter, else Uniswap v4 hook adapter, chosen by the day-0 spike in section 21 | Open until the spike |
| Submitted prize tracks | 1inch Aqua (or Uniswap if the spike says so), ENS ENSv2, World IDKit; World Agent Pass optional | Confirm with the team |
| Squad Mode and custom events | Core, because the ENS track depends on them | Confirm with the team |
| Resolution | Chainlink CRE for objective events; role-gated ENS outcome record for subjective ones | Final design |
| Venue-anchored legs | Stretch, after milestone M5 | Final |
| Money | Testnet and test USDC only. No real money anywhere | Final |
| Chain | Chosen at the spike, where the Aqua registry and router exist | Open |

Working rules for the coding agent:

1. Do not write project code before the hackathon starts (section 0). Before that, only read, plan and set up accounts.
2. Follow the milestone gates in section 12 in order. Run the section 21 spike first and record the result in docs/SPIKE.md.
3. Write tests before UI. The golden vectors in section 23 must pass in both TypeScript and Solidity before anything depends on them.
4. Never change a numerical convention (bit order, units, clamp, rounding) without updating section 23 and its vectors in the same commit.
5. Commit small and often with clear messages. Aqua requires a real commit history, and a single large final commit can disqualify.
6. Never commit secrets. Use the environment variables listed in section 25 and keep .env out of git.
7. If an external API (Aqua, ENSv2, IDKit, CRE, Uniswap v4) blocks you for more than 30 minutes, write what you tried in docs/BLOCKERS.md and take the documented fallback. Do not invent undocumented behavior.
8. When a section says confirm with the team or TBD, stop and ask rather than guessing.
9. Keep the README current against the submission checklist (sections 15 and 26).

## 0. Read first: when we may start coding

On recent ETHGlobal events the Start-from-Scratch rule says the project must be started and developed during the hackathon. Pre-existing project-specific code, designs or assets are not allowed, while public libraries and boilerplate are fine. One recent event page adds that projects built before the event may still participate but will not qualify for partner prizes. We have not read Mumbai's own rules page yet, so:

- Read the Mumbai event info, details and rules pages, and ask ETHGlobal staff on Discord whether private exploratory spikes are acceptable.
- Until the hackathon opens, keep prep to non-code work: reading docs and papers, this plan, account and API setup (World developer portal, CRE CLI, faucets, wallets), library choices, UX sketches on paper.
- At kickoff, create the repo and commit early and often. Aqua explicitly requires proper commit history, and ETHGlobal events have warned that large single commits or missing history can lead to disqualification.
- Everything below is written so the first commit happens at kickoff.

## 1. Pitch

Parlays are among the most heavily traded bets, yet prediction markets cannot price them natively. The family of parlays over M events is exponentially large, and the usual fixes are either uncomputable or pay for the same information many times over. Parlay Pool is a consumer app where friends build 2 to 3 leg parlays that are all priced by one shared market maker (LOPMM). A live constellation shows how a single bet reprices every connected parlay.

Why this story lands:

- Parlay volume on Kalshi rose from under 3% to about 22% of exchange volume in roughly six months (figure cited in the paper).
- In the paper's replay of 83 Kalshi NBA games, independent parlay books lose $174,050 in aggregate while LOPMM earns $31 under the same liquidity parameter.
- Our demo makes that gap visible in real time.

Tagline: one pool, every parlay, no combinatorial capital.

## 2. Product scope

In scope:

- 8 seeded events in 3 correlated clusters (for example a match, weather at the venue, and two price events).
- Slip builder for 1 to 3 legs with a live quote and a payout table.
- Human verification (World IDKit) that raises a per-human position cap.
- Onchain execution through Aqua/SwapVM.
- Constellation view that reprices live.
- House-loss duel meter: Parlay Pool versus independent books on the same flow.
- Event resolution through a Chainlink CRE workflow and a claim flow.

Out of scope: real money, mainnet, fiat on-ramps, order books, more than 3 legs, user-created events.

Stretch features: Squad Mode (section 18) and venue-anchored legs (section 20). Positioning is in section 17 and the order flow in section 19.

## 3. Prize targets and qualification

| Sponsor | Prize | What the page says we must show | Our evidence |
| --- | --- | --- | --- |
| 1inch | Build an Aqua App, $5,000 pool | Official Aqua/SwapVM contracts (redeploying a modified SwapVM is allowed); onchain token transfers in the demo (local forks OK); proper commit history. SwapVM use scores higher | Custom SwapVM instruction in a redeployed router; explorer links; daily commits |
| World | Best Use of IDKit, $2,500 (up to 2 teams) | Functioning app; at least one credential verified on server or onchain; clear statement of the trust moment and why the credential is the minimum sufficient; success path plus one meaningful alternative path; short integration debrief | Capacity voucher flow; rejected second-wallet path; debrief doc |
| Chainlink | Best workflow with CRE, $1,500 | Workflow connects a blockchain to an external API or system; successful CLI simulation or live deployment; meaningfully used in the project | Resolution workflow; simulation log; broadcast tx |

Sponsor cap: three partner prizes (Arkiv's prizes count as one). Superseded by section 21: current picks are 1inch Aqua (or a Uniswap v4 hook if the spike says so), ENS and World. Chainlink CRE stays in the build for resolution but is not submitted.

## 4. The paper in one page (LOPMM, arXiv 2607.18299)

Problem: M binary events have 2^M joint outcomes. A single joint LMSR needs exponential work to quote; independent LMSR books per parlay are tractable but pay for the same information repeatedly.

Observation: trades concentrate on low-order parlays. On Kalshi, 87.03% of trades in a 7-day snapshot have at most 13 legs and 95.13% at most 20, with counts decaying geometrically in leg count.

Mechanism:

- Stored parameters: one block r^(S) per leg-set S and pattern w\_S (a vector over the 2^|S| outcomes of S). Dense count is 3^M - 1; we store sparsely (only covered leg-sets).
- Aggregate share count for book S on pattern w\_S: Q^(S)(w\_S) = sum over non-empty T subset-or-equal S of r^(T)(w\_S restricted to T). That is the book's own block plus every consistent lower-order block.
- Quote: LMSR softmax over the aggregates, price pi(w) = exp(Q(w)/b) / sum of exp(Q(w')/b). Cost function C(Q) = b ln sum exp(Q/b).
- Trade: the trader supplies a target marginal tau\_S on leg-set S. For each sub-leg-set S' of S, in ascending order of size, set r^(S')(w) = b ln tau\_S'(w) - sum of lower blocks consistent with w, where tau\_S' is the marginal of tau\_S on S'. Each sub-trade is priced by that book's cost function.
- Buy-only gauge: shift each block by a constant so every share delta is nonnegative. Prices do not change and operator loss is unchanged.
- Trades on S reprice every higher-order book containing S for free (unpaid moves). This is the ripple the UI visualizes.

Complexity: quote of an order-m parlay is Theta(4^m); full trade is Theta(5^m) touching 3^m - 1 stored entries. Neither depends on M. At m=3 a trade touches 26 entries.

Guarantees (informed, honest reporting flow): worst-case operator loss O(M^2) under low-order flow and bounded displacement; expected loss O(M) under local dependence. Bounded displacement holds with B = ln((1-eps)/eps) if all quotes stay in \[eps, 1-eps\].

Empirics: on a replay of 83 Kalshi NBA games, independent books lose $174,050 and LOPMM earns $31; LOPMM loses less in 64 of 83 games. Pooled trader price ratio vs independent books is about 0.978 (Table 3).

Limits the paper states: guarantees assume informed, honest flow. Strategic traders and cyclic loop attacks on the stateful mechanism are future work, and so is a fee mechanism. Our mitigations (per-human caps, displacement clamp, loss circuit breaker, flat fee) are engineering safeguards outside the proofs. Say so in the demo and README.

Related: ParlayMarket (arXiv 2603.22596, AFT 2026) fits a pairwise model over all events; LOPMM instead exploits flow structure.

### Golden test vector (paper Appendix B, M=3, b=1)

Fresh book, trader targets pair {1,2} with tau = (0.1, 0.2, 0.2, 0.5) over (00, 01, 10, 11). Expected after the trade:

- Book {1} and {2}: quote (0.3, 0.7). Book {3}: (0.5, 0.5).
- Book {1,2}: (0.1, 0.2, 0.2, 0.5).
- Books {1,3} and {2,3}: (0.15, 0.15, 0.35, 0.35) even though their own blocks are zero.
- Book {1,2,3}: (0.05, 0.05, 0.1, 0.1, 0.1, 0.1, 0.25, 0.25).
- Costs: each base sub-trade ln(5/3) = 0.511; pair sub-trade about 0.049; full trade about 1.07.

These numbers are our first unit test in both TypeScript and Solidity.

## 5. Architecture

Components:

1. lopmm-core (TypeScript package, pure functions): quote, previewTrade, applyTrade, loss accounting. Used by backend, bots, and the frontend duel meter.
2. Contracts (Foundry): LOPMM state and math, ParlayLedger (positions and claims), EventRegistry plus ResolverReceiver (CRE consumer), capacity voucher verification, test USDC.
3. SwapVM integration: custom instruction in a redeployed Aqua router (Plan A) or custom AquaApp (Plan B), see section 6.
4. Backend (Node, TypeScript): IDKit endpoints, quote API, indexer with websocket stream, demo bots.
5. CRE workflow (TypeScript): event resolution.
6. Frontend (Next.js): mobile-first app.

Main data flow:

1. User connects wallet and opens a slip. Frontend asks the backend for a quote; backend and frontend both run lopmm-core and the contract exposes the same math as a view for verification.
2. If the stake exceeds the user's current cap, the app opens IDKit. Backend signs the RP request, the user verifies in World App, backend verifies the proof at the World verify endpoint and returns a signed capacity voucher.
3. User submits the swap through the Aqua router with the voucher. The instruction prices the trade, updates blocks, and the ledger records the position. USDC moves through Aqua.
4. Indexer picks up events and streams them over websocket; the constellation animates the ripple.
5. At event close, the CRE workflow fetches the outcome, writes a signed report to ResolverReceiver, and positions become claimable.

Chain: pick a testnet where the Aqua registry and router are deployed (the docs say addresses are identical across 13 supported chains) and where CRE and IDKit flows work. Decide at M1. Fallback is a local fork for the Aqua demo plus a public deployment of our own contracts for judges.

## 6. The Aqua/SwapVM mapping (the crux)

Known facts from the docs and examples:

- Aqua is a shared liquidity layer: makers keep tokens in their wallets and Aqua keeps a ledger of allowances, pulling at settlement time.
- Two authoring paths: Path A, a custom AquaApp (a Solidity contract that owns pricing and calls pull() and push() on the registry); Path B, compose existing SwapVM opcodes into a program and register it with ship().
- Deployed on 13 chains: registry 0x1111113ccf1426a8e30e2bff5e005d929bf6a90a; AquaSwapVMRouter v1.0.2 at 0x111111338c5091e8440b67b168bae16a668ac0de; a KycNFT taker credential contract at 0x26FFc7D378E8e49Be2c483295A3e3E511F96a468. Find out whether the deployed router gates takers with it.
- The deployed router only supports the Aqua instruction subset. Custom opcodes require a router redeploy, which the track permits. QilinSwap (Lisbon) did this with two custom opcodes on Base Sepolia.
- Extend AquaOpcodes, not Opcodes and not OpcodesDebug (the debug layer is terminal).
- Makers must use a unique salt per strategy.
- Pin exact versions of @1inch/aqua-sdk (0.3.0) and @1inch/swap-vm-sdk (0.4.0); the npm packages and GitHub repo have diverged.
- Existing Aqua winners and entries cover AMM curves (Aqua0), formal verification (KSwap-VM), strategy composers (AquaPilot) and visual builders (QilinSwap). A prediction-market pricer in a consumer app is a different lane.

Plans:

- Plan A (target): custom SwapVM instruction in a redeployed router computes the LOPMM quote and update from external state; swap is USDC for position units; ledger records the position atomically.
- Plan B: custom AquaApp holds the LOPMM math and calls Aqua pull and push. Official Aqua contracts only; lower SwapVM credit.
- Plan C (emergency): compose existing opcodes into a fixed-curve program for the base markets only, with LOPMM running in the app layer. Weakest, keeps us eligible.

Spike questions to answer first (the whole plan hinges on these):

1. Can a custom instruction read external contract storage and write state, or only compute from registers?
2. Can the same swap atomically mint a position, or must the AquaApp be the entry point that calls the SwapVM quote?
3. How do we represent the position token the taker receives (single receipt token plus ledger entry versus per-market tokens)?
4. Does the taker credential gate our flow?
5. Gas for a 3-leg trade (26 entries touched, 7 sub-trades).

Decision rule: if question 1 and 2 are yes, Plan A. If only the AquaApp route works, Plan B with the SwapVM instruction used for quoting if possible. Record the decision in section 16.

Updated 4 Nov 2026: section 21 replaces this decision rule with a spike-based choice between an Aqua adapter and a Uniswap v4 hook adapter.

## 7. Contract specification

- Fixed-point: int256 WAD. Use Solady FixedPointMathLib expWad and lnWad. Log-sum-exp with max subtraction for stability.
- Keys: events indexed 0..M-1 (M up to 12). A leg-set is a uint16 bitmask; a pattern is a uint8 in MSB-first order: the lowest event id in the leg-set is the most significant bit (section 23).
- Storage: mapping(uint16 mask => mapping(uint8 pattern => int256 r)). Sparse; only covered leg-sets are written.
- Views: quote(mask, pattern) returns price; previewTrade(mask, targetMarginal) returns premium and per-sub-book deltas; maxLossBound() returns b(M ln2 + B \* paid-move bound) for the current covered set.
- Trade: validate legs (at most 3), clamp target marginals into \[eps, 1-eps\] (start with eps = 0.02), run routing bottom-up, apply buy-only gauge, sum sub-trade costs into the premium, add flat fee, write blocks, emit events.
- ParlayLedger: Position {owner, mask, packed deltas per sub-book, premium, fee}. claim() pays the sum of deltas on the realized pattern of each touched sub-book once all legs are resolved.
- EventRegistry: event id, question hash, close time, outcome (unresolved, yes, no). ResolverReceiver accepts CRE reports from the configured forwarder.
- Guards: pause, per-market notional cap, per-human spend cap from voucher, global loss circuit breaker, liquidity parameter b fixed per deployment. Choose a small b so the printed worst-case bound fits the pool's USDC.
- Tests (Foundry): the golden vector; prices sum to 1 in every book; deltas nonnegative after gauge; fuzz parity against lopmm-core within a tight tolerance; replay of a seeded bot flow comparing loss against the independent-books baseline; claim math over all 2^m scenarios.

## 8. Backend specification

Stack: Node, TypeScript, Hono or Fastify, viem. Monorepo packages: lopmm-core, api, indexer, bots.

Endpoints:

- POST /api/idkit/rp-signature: backend-only RP signing; the signing key is never exposed to the client.
- POST /api/idkit/verify: forwards the proof unchanged to the World v4 verify endpoint for our rp\_id, then issues the voucher.
- GET /api/markets, GET /api/quote, GET /api/positions/:address.
- WS /ws: trade events, price updates, resolutions.
- POST /api/demo/replay (admin): runs a seeded flow through both Parlay Pool and independent books for the duel meter.

Bots: hold a hidden latent joint distribution P\* over the 8 events with correlated clusters and trade informed, honest marginals. That matches the flow the paper analyzes and gives the constellation constant motion.

## 9. Frontend specification

Stack: Next.js (App Router), TypeScript, Tailwind, wagmi and viem, d3-force with canvas rendering, framer-motion.

Screens:

1. Home: full-bleed constellation plus a live trade feed. Nodes are events (size = open interest, colour = probability). Edges are learned pairwise interaction (Mobius-inverted log-linear parameter, appendix C.1 of the paper); thickness shows strength.
2. Slip builder (bottom sheet): tap legs, see the price, payout table (at most 8 scenarios), cap meter, confirm.
3. Verify sheet: IDKit widget, tier explanation, clear failure states.
4. Position detail: scenario table and status.
5. Duel: two live house-loss meters (Parlay Pool versus independent books) with a replay button.
6. Resolve and claim.

Wow moments:

- Ripple: trading a pair visibly reprices every parlay containing those legs, including ones that were not touched.
- Duel: the gap opens in front of the judges.
- Settlement: CRE resolves, edges settle, payout lands.

Polish: night-sky art direction, 60fps canvas for at most 12 nodes, haptics on mobile, reduced-motion fallback, non-crypto copy throughout.

## 10. IDKit specification

Trust moment: claiming capacity in a subsidized pool. The pool subsidy is finite and an unlimited number of wallets would drain it, so we need one-person-one-cap.

Tiers (confirm credential availability in the Developer Portal; collapse to two tiers if Selfie Check is unavailable):

- Tier 0 unverified: very small cap.
- Tier 1 Selfie Check: moderate cap, low friction.
- Tier 2 Proof of Human: full cap. Justify each tier as the minimum sufficient assurance for its cap; the track rewards that reasoning, not the number of credentials.

Flow:

1. Backend signs the RP request. The key stays server-side and is never in a NEXT\_PUBLIC variable.
2. Widget opens, World App produces the proof.
3. Backend POSTs the proof unchanged to the v4 verify endpoint for our rp\_id. Registration can lag: not\_registered errors mean onchain registration is still pending, so poll.
4. Backend issues an EIP-712 voucher: human id (nullifier-derived), wallet, tier, cap, expiry, nonce. The contract verifies signer and expiry and tracks spend per human id.

Required alternative paths for the demo: a second wallet presenting the same human gets rejected; and a cancelled or failed verification leaves the user at Tier 0. Trade-off to document: the backend is a trusted voucher signer. Stretch goal: onchain verification.

Testing: the World ID simulator and iOS sandbox app are linked from the track page.

Debrief (required): time to first success, friction hit, missing docs or capabilities, and the one change with the greatest impact. Write notes as we go.

## 11. CRE specification

Workflow resolve-events (TypeScript SDK):

- Triggers: cron (30 second minimum) and optionally an EVM log trigger on a ResolutionRequested event.
- Steps: read due events from EventRegistry with EVMClient.callContract; fetch outcomes with the SDK HTTPClient; ABI-encode (eventId, outcome) with viem; runtime.report(); EVMClient.writeReport to ResolverReceiver.
- Notes: the CRE TypeScript runtime does not support all npm packages, so use HTTPClient and EVMClient rather than fetch or ethers. Secrets via runtime.getSecret.
- Simulate with cre workflow simulate and the --broadcast flag so the write actually lands onchain.
- Data sources: two events resolved from a public price API; one from a clearly labelled demo endpoint we control so we can resolve on cue. Be upfront about this in the README.
- Evidence to submit: simulation log and the resulting transaction hash.

## 12. Work split and milestones (2 people)

Dev A: contracts, lopmm-core math, Aqua spike, CRE workflow, deployments. Dev B: frontend, backend API, indexer, bots, IDKit. Shared: freeze the ABI and API contract at M0 so B can build against mocks while A builds the contracts. Pair on integration at M4.

Time is flexible, so milestones are gates, not clocks. Do not start the next gate until the current one is green.

- M0 Kickoff: repo, monorepo layout, ABI and API freeze, accounts (World portal, CRE CLI, faucets), decision on chain candidates.
- M1 Spike gate: Aqua mapping questions answered and Plan A/B/C chosen; IDKit sandbox success end to end; CRE hello-world simulation; chain chosen.
- M2 Math gate: lopmm-core passes the golden vector; loss behaves on a synthetic flow; duel baseline implemented.
- M3 Onchain math gate: Solidity matches lopmm-core within tolerance in fuzz tests; gas measured for 3-leg trades.
- M4 Thin slice: verify, quote, trade through Aqua, constellation updates. Ugly is fine.
- M5 Resolution slice: CRE writes a report, positions claimable, USDC lands.
- M6 Wow layer: ripple animation, duel meter, mobile polish, bots running.
- M7 Hardening: caps and breaker tested, README, debrief, architecture diagram, demo video, rehearsals.

Cut line if behind (drop in this order): live duel replay becomes pre-recorded; three credential tiers become two; 3 legs becomes 2; polish animations.

## 13. Demo script (3 minutes)

1. 0:00 Hook: parlays are about 22% of Kalshi volume; independent books lost $174k in replay while LOPMM earned $31.
2. 0:25 Open the app. A small trade hits the unverified cap. IDKit opens, verification succeeds, the cap lifts. A second wallet with the same human is rejected.
3. 1:00 Build a 3-leg slip. Confirm. Show the Aqua transfer on the explorer. The constellation ripples and untouched parlays reprice.
4. 1:50 Duel meter: replay the flow and watch independent books bleed.
5. 2:15 CRE simulation on screen resolves a live event; the payout lands; claim.
6. 2:45 Close with the open problems we are tackling (loop attacks, fees) and what is next.

Backup plan: pre-recorded clip for every beat, funded spare wallets, a local fork ready, saved CRE logs and transaction hashes. ETHGlobal demo videos have been required to be 2 to 4 minutes on recent events; confirm for Mumbai.

## 14. Risks and mitigations

| Risk | Mitigation |
| --- | --- |
| Aqua/SwapVM mapping fails | M1 spike; Plans B and C |
| SwapVM learning curve | Study QilinSwap and the official docs first; ask 1inch mentors early |
| Paper guarantees assume honest flow | Caps, clamp, breaker, fee; disclose clearly |
| Slip semantics confuse users (positions pay on sub-books) | Payout table with at most 8 scenarios; plain-language copy |
| IDKit registration lag or credential unavailable | Start portal setup at M0; two-tier fallback |
| CRE chain support or runtime limits | Hello-world at M1; use SDK clients only |
| Gas for 3-leg trades | Measure at M3; sparse storage; cap legs |
| Pre-event coding breaks rules | Section 0 |

## 15. Submission checklist

- Public repo with README: setup, architecture diagram, limitations, deployed addresses.
- Daily commit history, no giant final commit.
- Aqua: official contracts used or an allowed router redeploy; explorer links for token transfers.
- IDKit: trust-moment explanation, credential justification, success plus alternative path, integration debrief.
- CRE: workflow source, simulation log, transaction hash.
- Demo video (2 to 4 minutes) and a live link.
- Prize selection in the ETHGlobal submission form: select carefully, since that is how partners find us.

## 16. Decisions log

To fill at the gates:

- Chain: TBD (M1)
- Plan A, B or C: TBD (M1)
- Credential tiers: TBD (M1)
- Seed event list and sources: TBD (M2)
- Liquidity parameter b and fee level: TBD (M3)
- Premium token: test USDC, TBD whether Aqua-whitelisted

## 17. Positioning and differentiation

We position Parlay Pool as the pricing and resolution layer for friend-group and long-tail parlays, not as another chat-and-copy-trade app. Findings come from public sources as of 4 Nov 2026; the absence of a competitor is not verified.

| Area | Who is already there | Our stance |
| --- | --- | --- |
| Chat, shared trade cards, copy trading | Polymarket Squads (US app, iOS; each member trades from their own account); Kalshi Social feed and leaderboard | Do not compete. Keep social features basic |
| Points-based social prediction game | Meta Arena (reported: points now, real money possible later); PROPS; BeTeam | Avoid. Meta's distribution wins |
| User-created markets | Premu, Hedgehog, Manifold, many hackathon apps | Table stakes. Differentiate on pricing and resolution |
| Parlay pricing | Request-for-quote market makers on Kalshi Combos and Polymarket US Combos (up to 10 legs in beta) | Open for private and long-tail events, and for visible fair pricing |
| Resolving private markets | Creator-only resolvers or a designated resolver | Open: verifiable source, evidence and a challenge window |

Five differentiators:

1. Long-tail pricing. An always-on market maker with a bounded worst-case loss quotes combos on events no professional market maker will list. Kalshi may add Macro Combos, so cross-category alone is not a moat.
2. Honest parlay pricing. Show a fair-price breakdown (base legs, pair and triple contributions) beside each quote. One analysis found Kalshi combos priced at an average 9% chance of paying versus 43% for non-parlay markets. Treat this as a hypothesis to test with users.
3. The group as the economic unit. A squad treasury funds a capped subsidy (section 18).
4. Credible resolution for private markets (section 18).
5. Calibration over profit. Rank people and agents by log-score improvement, a proper scoring rule, instead of PnL leaderboards.

Legal boundary: India's Promotion and Regulation of Online Gaming Act took effect on 1 May 2026, and the IT ministry says prediction markets fall under it. Run testnet or points only, and get legal advice before choosing any real-money jurisdiction.

One-line pitch: fair prices you can see, bounded risk for the group, and resolution nobody has to argue about.

## 18. Squad Mode (stretch)

Squad Mode makes the friend group the unit that funds, trades and resolves. Build it after the core loop works (after M5).

- Squad room: invite link, member list, chat and a shared slip. One member proposes a parlay; others join with their own stake.
- Per-squad market: a SquadFactory deploys one LOPMM instance per squad, funded by the squad treasury. The contract prints the worst-case loss bound before funding, so members see the most the group can lose.
- Custom events: any member proposes a question, close time and resolution rule. Objective events resolve from a pinned data source through CRE. Subjective events use a designated resolver who posts an outcome with evidence; a challenge window lets members dispute it, with a majority vote as the fallback.
- Treasury trades: a treasury order needs a proposal and a vote threshold. The position is split by each member's contribution.
- Limits: per-member caps from IDKit tiers, a group loss cap, and a cooling-off period after a large loss.
- Reputation: a calibration leaderboard by log-score, with no profit ranking.
- Compliance: pooled funds may be regulated differently from individual stakes. Stay on testnet until counsel advises.
- Cut line: drop treasury voting first, then per-squad instances (use one shared market with squad labels).

## 19. Order lifecycle: how orders are placed

An order is a taker swap against our market-maker contract; there is no order book and no counterparty trader.

1. Build the slip: 1 to 3 legs and a side.
2. Preview: the frontend runs lopmm-core and shows the premium and a payout table.
3. Set limits: stake, slippage tolerance and deadline become a maxPremium and a deadline.
4. Verify if needed: if the stake exceeds the user's cap, IDKit runs and the backend returns a signed capacity voucher.
5. Sign and send: one wallet transaction through the Aqua router, with the USDC approval bundled or done by permit.
6. Execute atomically: the contract recomputes the quote from current state. It reverts if the premium exceeds maxPremium, the deadline passed, the voucher is invalid or a cap is hit. Otherwise it takes the USDC, updates the stored blocks, mints the position and emits an event.
7. Update and settle: the indexer streams the event and the constellation ripples. After the CRE resolver writes the outcome, the user claims.

Notes:

- Concurrency: state is global, so another trade can move the price between preview and execution. maxPremium plus the revert protects the user; the UI shows a clear price-moved retry prompt.
- Front-running: bots can trade ahead of a user on shared state. This does not matter on testnet. Later mitigations include a small b, per-human caps, private submission or short batching rounds.
- Solvency: payouts are $1 per winning contract, and trades that would break the funded reserve revert.
- Order types: version 1 is a market-style order with slippage protection. A limit order is a stretch: the user signs an EIP-712 intent with a max premium, and a keeper submits it when the quote falls below it.
- The exact Aqua and SwapVM wiring depends on the section 6 spike.

Why we do not route orders to other venues:

- Our events do not exist there, and the long tail is the point.
- The pricing engine is the product, and the Aqua track needs onchain transfers through an Aqua app.
- Venue combos are priced by request-for-quote, so there is no order book to hit, and early users reported fill failures.
- Access and law: Polymarket US and the global site are separate entities, Kalshi and Polymarket are barred or blocked in India, and routing from an India-based app would facilitate that access.
- Demo risk from beta APIs, geofencing and KYC, plus scope: per-venue authentication, account linking and reconciliation.

Routing stays a later option for listed markets. Section 20 covers the read-only version.

## 20. Venue-anchored legs (stretch)

Venue-anchored legs let users combine markets from different venues into one parlay that our pool prices and settles, with no routing, KYC or custody.

How it works:

- Live Polymarket and Kalshi mid prices feed the pool's base marginals as read-only references. This solves the cold start, because the pool does not learn base probabilities from flow.
- A user combines, for example, a Fed market from one venue, an election market from another and a crypto price event. Constellation stars are colored by venue.
- The pool is the counterparty. Pair and triple interactions are still learned from flow, since venue prices give marginals only.
- Settlement uses a source we pin per leg and CRE reads, not the venue's own resolution, so we do not inherit its disputes or timing.

Why this and not an aggregator:

- Separate leg contracts cannot replicate a conjunction. Any mix a x 1\_A + b x 1\_B + c would also pay when only one leg hits. An all-or-nothing combo needs a counterparty holding the correlation risk, which is our pool.
- Aggregators are crowded: pmxt (open source, trades across 12+ venues), PolyRouter, Matchr and Converge. Polymarket acquired the Dome API.
- Resolution criteria differ across venues for the same underlying event, so mirrored legs can both lose.

Build steps:

1. Read-only ingest of 6 to 8 live markets from the Polymarket Gamma and Kalshi market-data endpoints, or through pmxt.
2. Matching and dedupe: detect the same event across venues and keep one reference.
3. Prior marginals: the venue mid price, clamped to \[0.02, 0.98\], seeds each base book.
4. Resolution: mix venue-referenced legs with events that resolve fast from onchain feeds, so the demo settles live.
5. UI: venue color, a price-source badge and a staleness indicator.

Risks:

- API terms are not verified. Check Polymarket and Kalshi terms before using their prices as the reference for a derivative.
- Price staleness or manipulation: use a freshness window and cap the weight of the external prior.
- Basis risk if resolution sources differ: pin them.
- Legal: a synthetic product referencing venue contracts. Testnet or points only.
- Placement: build after M5 and before the polish pass. Cut it first if behind.

## Sources

- LOPMM: A Low-Order Parlay Market Maker, arXiv 2607.18299
- ParlayMarket, arXiv 2603.22596
- ETHGlobal Mumbai prizes: ethglobal.com/events/mumbai/prizes
- Aqua: Build an AquaApp and SDK overview (business.1inch.com documentation); OpenZeppelin audit of Aqua and SwapVM
- World IDKit: docs.world.org/world-id/idkit/integrate
- Chainlink CRE: docs.chain.link/cre
- ETHGlobal event info and rules pages (Tokyo, Cannes, Prague, Lisbon 2026)

Added in the 4 Nov 2026 revision:

- [Polymarket Squads: how the feature works](https://bettorsinsider.com/news/2026/10/16/polymarket-launches-squads-group-chat-and-trading-together-in-the-app/)
- [Kalshi Social (help center)](https://help.kalshi.com/en/articles/13823843-what-is-kalshi-social)
- [Meta Arena report (CoinDesk, citing the New York Times)](https://www.coindesk.com/markets/2026/06/23/meta-is-developing-a-prediction-market-app-called-arena-as-sector-booms-nyt)
- [Polymarket Combos explained](https://startpolymarket.com/learn/polymarket-combos/)
- [Kalshi bars India users (Business Standard)](https://www.business-standard.com/markets/news/kalshi-bars-india-users-after-govt-crackdown-on-prediction-markets-126062301054_1.html)
- [Prediction market aggregator landscape (Interexy)](https://interexy.com/how-to-integrate-prediction-market-aggregators)
- [Cross-platform resolution caveat (NexusFi)](https://nexusfi.com/a/prediction-markets/arbitrage-prediction-markets)
