> **Historical source specification — not an active build instruction.** Retained as design provenance. For current consumer work use [the product plan](docs/VERTIGO_CONSUMER_PRODUCT_BUILD_PLAN.md) and [two-engineer handoff](docs/consumer/TEAM_BUILD_PLAN.md). Requirements below describe the hackathon design, not the agreed consumer product.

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

## 21. Engine decision and final track picks

Build the LOPMM math once as a plain Solidity library with no Aqua or Uniswap dependency, then wrap it in whichever adapter the day-0 spike supports. The product, API and frontend never depend on the adapter.

Architecture:

- LOPMMLib: pure math and sparse state (section 23).
- ParlayEngine: our contract. Holds the quote, preview, trade and claim logic, the voucher check, caps, the reserve and the ledger (section 24).
- Adapter A: a custom SwapVM instruction in a redeployed Aqua router that calls ParlayEngine.
- Adapter B: a Uniswap v4 hook with a custom curve (beforeSwap with a return delta, starting from the OpenZeppelin uniswap-hooks BaseCustomCurve or BaseCustomAccounting) that calls ParlayEngine. The hook address must carry the right permission flags, so mine a CREATE2 salt.
- Adapter C: a custom AquaApp (fallback).
- The API and frontend call ParlayEngine views and the chosen adapter's swap entry point only.

Spike (3 hours at most, at milestone M1; write results to docs/SPIKE.md):

- S1 (Aqua): can a custom instruction, in a router that extends AquaOpcodes, read external contract state and write state in the same swap?
- S2 (Aqua): can the same swap atomically mint a position by calling ParlayEngine?
- S3 (Aqua): how does the taker receive a position (receipt token plus ledger entry), and does the deployed taker credential contract gate our flow?
- S4 (Aqua): which testnet has the registry and router, and what does a 3-leg trade cost in gas?
- S5 (Uniswap v4): can a hook take USDC from the swapper and settle against a receipt token through beforeSwap return deltas? Which testnet has the PoolManager?

Decision rule:

| Spike result | Build | Submit to |
| --- | --- | --- |
| S1 and S2 are yes | Adapter A | 1inch |
| Otherwise, S5 is yes | Adapter B | Uniswap |
| Otherwise, the AquaApp path works | Adapter C | 1inch (expect a lower score) |
| Nothing works | Standalone ParlayEngine with a direct swap entry | ENS and World only |

The Aqua and Uniswap prizes need one pick between them. Entering both would cost a second pick and a second adapter, so do it only if the spike goes smoothly and the team agrees.

Final track picks (prize pages as of 4 Nov 2026). Confirm with the team before spending effort.

| Track | Pool | What judges check | Our proof |
| --- | --- | --- | --- |
| 1inch, Build an Aqua App | $5,000 (3 places) | Official Aqua and SwapVM contracts (a modified SwapVM redeploy is allowed); onchain token transfers in the demo (a local fork is fine); real commit history. Using SwapVM scores higher | Custom instruction, explorer links, daily commits |
| Uniswap, Build with Uniswap (only if the spike picks it) | $10,000 (4 places) | Public open-source repo; a FEEDBACK.md; the Uniswap feedback form with that link; a README that points to the relevant contracts and lines | v4 hook, FEEDBACK.md, README pointers |
| ENS, Best Use of ENSv2 | $7,000 (4 prizes) | ENSv2 central to the product and functional, not hard-coded; mainnet or Sepolia; live demo link; open-source repo | Section 27 |
| World, Best Use of IDKit | $2,500 (up to 2 teams) | Functioning app; a credential verified on the server or onchain; the trust moment named; the minimum sufficient credential; a success path and an alternative path; a short integration debrief | Section 10 |
| World, Agent Pass (optional) | $5,000 (3 places) | A complete journey with a human-approval moment and a denied path, backend validation, and a debrief. Proofs are mocked for now | Treasury trades above a threshold require a fresh World ID approval. Confirm the team may enter both World prizes |
| Chainlink, CRE (used, not submitted) | $1,500 | A workflow joining a blockchain to an external API with a successful simulation | Section 11. Submit only if ENS is dropped |

ENS fallback rule: if ENSv2 integration is not working at milestone M4, drop ENS, keep a plain registry contract for squads and events, and submit the Chainlink CRE prize instead.

Alternates, in order: Arkiv (expiring entities for events and squad rooms), 0G Build with 0G PC (only if AI becomes the product), Arc advanced stablecoin logic (treasury splits and dispute release, but needs Arc Studio).

## 22. Repository layout and tooling

Use a pnpm monorepo. Pin every dependency version at install and commit the lockfiles.

```
parlay-pool/
  README.md
  .env.example
  docs/            PLAN.md (this document), SPIKE.md, BLOCKERS.md, FEEDBACK.md, DEBRIEF.md
  packages/
    lopmm-core/    TypeScript reference model, payout tables, loss accounting, vitest tests
    contracts/     Foundry: src/lopmm, src/engine, src/adapters, src/registry, test/, script/
    api/           Hono or Fastify: quote, markets, idkit, events, websocket, keeper, indexer
    bots/          seeded demo traders and the independent-books baseline
    cre/           Chainlink CRE workflow: resolve-events
    web/           Next.js app: constellation, slip builder, squads
  scripts/         deploy, seed events, run demo round, record demo
```

Tooling: Node 20 or newer, pnpm workspaces, TypeScript in strict mode, Foundry (forge, anvil, cast), viem and wagmi, vitest, Solady for fixed-point math, Next.js (App Router) with Tailwind, d3-force for the graph layout.

Commands every package should support: pnpm install; pnpm -w test; forge test; pnpm -w lint; pnpm dev (api and web together); pnpm seed (create the first round of events); pnpm demo (run the scripted demo flow).

CI (optional, cheap): run pnpm -w test and forge test on every push.

## 23. LOPMM implementation spec

lopmm-core (TypeScript) and the Solidity library must agree on every quote and cost to within 1e-9. The Python below is the executable reference. It reproduces the paper's Appendix B example exactly, and its loss matches the paper's Theorem 2(a) formula to 1e-12. Port it to TypeScript first, then Solidity, and check each against the vectors below.

### Conventions (do not change without updating the vectors)

- Events are numbered 0 to M-1 (M up to 12). A leg-set S is an ascending list of event ids with 1 to 3 legs. Its bitmask key is the sum of 1 shifted left by each event id (uint16).
- A pattern p of S is an integer from 0 to 2^|S|-1. Leg j of S (in ascending order) is bit |S|-1-j of p, so the lowest event id is the most significant bit. This matches the paper's tables.
- Sub-trade order: size ascending, ties by ascending bitmask value. Ties do not affect the math, only the order of the flattened deltas array.
- Stored state: one block r(S) per covered leg-set, a vector of 2^|S| reals. Blocks start at zero. Store sparsely (only leg-sets that have ever been touched).
- Aggregate for book S: Q(S)\[p\] = sum over every non-empty T that is a subset of S (including S itself) of r(T)\[p restricted to T\].
- LMSR: C(Q) = b ln sum exp(Q/b). Quote pi\[p\] = exp(Q\[p\]/b) / sum exp(Q/b). Always subtract max(Q) before exponentiating.
- Full trade on S with target marginal tau (length 2^|S|, sums to 1): for each non-empty subset S' of S in sub-trade order, take tau' = marginal of tau on S'. Then compute target\[p\] = b ln tau'\[p\] minus the sum of the already-updated blocks of every proper non-empty subset of S' (restricted to p). Set delta\[p\] = target\[p\] minus the old block, then add the constant that makes min(delta) = 0 (the buy-only gauge). The sub-trade costs C(Q + delta) - C(Q) where Q is the aggregate with the lower blocks already updated and the old own block. Add delta to r(S'). The trader receives delta\[p\] contracts on pattern p of book S', and each contract pays 1 unit if that pattern resolves.
- Clamp: before marginalizing, clamp every entry of tau into \[eps, 1-eps\] and renormalize, with eps = 0.02. Zero entries are never allowed because ln(0) is undefined.
- Resolution: for event outcomes z, a position pays the sum, over its sub-trades, of delta at the pattern of z restricted to S'. Operator loss = total payout minus total premium.

### Reference implementation (Python)

```python
import math, itertools

class Lopmm:
    # Leg-set S = ascending tuple of event ids. Pattern p in [0, 2^|S|): leg j of S is bit (|S|-1-j) of p (MSB first).
    def __init__(self, b=1.0):
        self.b = b
        self.r = {}            # S -> list[float] of length 2^|S| (sparse: only covered leg-sets)
        self.ledger = []       # (S, deltas) contracts issued, per sub-trade

    @staticmethod
    def restrict(S, p, T):
        m = len(S); out = 0
        for t in T:
            j = S.index(t)
            out = (out << 1) | ((p >> (m - 1 - j)) & 1)
        return out

    @staticmethod
    def proper_subsets(S):
        for k in range(1, len(S)):
            for T in itertools.combinations(S, k):
                yield T

    @staticmethod
    def subsets_ascending(S):
        # order: size ascending, ties by ascending bitmask value (sum of 1<<event)
        allT = [T for k in range(1, len(S) + 1) for T in itertools.combinations(S, k)]
        allT.sort(key=lambda T: (len(T), sum(1 << e for e in T)))
        for T in allT:
            yield T

    def block(self, S):
        return self.r.get(S, [0.0] * (1 << len(S)))

    def lower(self, S):
        n = 1 << len(S)
        out = [0.0] * n
        for T in self.proper_subsets(S):
            if T in self.r:
                for p in range(n):
                    out[p] += self.r[T][self.restrict(S, p, T)]
        return out

    def Q(self, S):
        low = self.lower(S); own = self.block(S)
        return [low[p] + own[p] for p in range(1 << len(S))]

    def C(self, Q):
        m = max(Q)
        return self.b * (m / self.b + math.log(sum(math.exp((q - m) / self.b) for q in Q)))

    def quote(self, S):
        Q = self.Q(S); m = max(Q)
        w = [math.exp((q - m) / self.b) for q in Q]; s = sum(w)
        return [x / s for x in w]

    @staticmethod
    def marginal(S, tau, T):
        out = [0.0] * (1 << len(T))
        for p, v in enumerate(tau):
            out[Lopmm.restrict(S, p, T)] += v
        return out

    def trade(self, S, tau, eps=0.0):
        # Full trade on leg-set S toward target marginal tau. Returns (total_cost, subtrades).
        if eps:
            tau = [min(max(x, eps), 1 - eps) for x in tau]; z = sum(tau); tau = [x / z for x in tau]
        total = 0.0; subs = []
        for Sp in self.subsets_ascending(S):
            t = self.marginal(S, tau, Sp)
            low = self.lower(Sp); old = self.block(Sp)
            target = [self.b * math.log(t[p]) - low[p] for p in range(len(t))]
            delta = [target[p] - old[p] for p in range(len(t))]
            c = -min(delta)
            delta = [d + c for d in delta]
            Qb = [low[p] + old[p] for p in range(len(t))]
            cost = self.C([Qb[p] + delta[p] for p in range(len(t))]) - self.C(Qb)
            self.r[Sp] = [old[p] + delta[p] for p in range(len(t))]
            self.ledger.append((Sp, delta))
            subs.append((Sp, cost, delta)); total += cost
        return total, subs

    def build_target(self, S, side, p_star):
        # Pin pattern `side` to price p_star, rescale the other patterns proportionally to the current book quote.
        ref = self.quote(S); rest = 1.0 - ref[side]
        return [p_star if p == side else (1.0 - p_star) * ref[p] / rest for p in range(len(ref))]

    def payout(self, z):
        # z = tuple of 0/1 per base event. Payout of everything issued so far.
        tot = 0.0
        for Sp, delta in self.ledger:
            p = 0
            for l in Sp: p = (p << 1) | z[l]
            tot += delta[p]
        return tot
```

### From a user order to a target

A user picks legs S, a side pattern (which outcomes of each leg they back) and a stake. The app turns that into a target with build\_target: pin the chosen pattern to a price p\_star above its current quote and rescale the other patterns in proportion to the current book quote. This is our design choice; the paper's Kalshi replay instead rescales around the product of the base-leg quotes. Using the current book quote preserves correlation the pool has already learned, and a p\_star equal to the current quote costs exactly zero.

Premium rises monotonically with p\_star, so the API finds p\_star for a given stake by bisection on the interval from the current quote to 1 minus eps, running the trade on a copy of the state. The on-chain previewTrade takes p\_star, never the stake.

The user-facing payout table has 2^m rows. For each resolution of the legs, payout is the sum of delta over the position's sub-trades and net result is payout minus premium. Show net results, because a position pays something in most scenarios.

### Test vectors (b = 1.0, probabilities as decimals)

V1, the paper's Appendix B. Fresh book, trade S = (0,1), tau = (0.1, 0.2, 0.2, 0.5), no clamp:

- Sub-trade (0): cost 0.510826, delta (0, 0.847298). Sub-trade (1): the same.
- Sub-trade (0,1): cost 0.048790, delta (0.154151, 0, 0, 0.068993). Total cost 1.070441.
- Quotes afterwards: (0) and (1) give (0.3, 0.7); (2) gives (0.5, 0.5); (0,1) gives (0.1, 0.2, 0.2, 0.5); (0,2) and (1,2) give (0.15, 0.15, 0.35, 0.35); (0,1,2) gives (0.05, 0.05, 0.1, 0.1, 0.1, 0.1, 0.25, 0.25).
- Operator loss by resolution z = (z0,z1,z2): -0.916291 when z0=0 and z1=0; -0.223144 when exactly one of z0, z1 is 1; +0.693147 when z0=1 and z1=1 (z2 does not matter).

V2, honest flow on a fixed truth. P\* over atoms 000 to 111 (event 0 is the most significant bit) = (0.20, 0.05, 0.10, 0.15, 0.05, 0.10, 0.05, 0.30). Trade 1: S = (0,1), tau = marginal of P\* on (0,1) = (0.25, 0.25, 0.15, 0.35). Trade 2: S = (0,1,2), tau = P\*. No clamp.

- Trade 1 sub-trade costs: (0) 0.0; (1) 0.223144; (0,1) 0.287682. Total 0.510826.
- Trade 2 sub-trade costs: (0) 0.0; (1) 0.0; (2) 0.223144; (0,1) 0.0; (0,2) 0.693147; (1,2) 0.470004; (0,1,2) 0.192372. Total 1.578666.
- Repeating trade 2 costs exactly 0.
- Final quotes: (0) (0.5, 0.5); (1) and (2) (0.4, 0.6); (0,1) (0.25, 0.25, 0.15, 0.35); (0,2) (0.3, 0.2, 0.1, 0.4); (1,2) (0.25, 0.15, 0.15, 0.45); (0,1,2) equals P\*.
- Total premium 2.089492. Operator loss by atom 000 to 111: 0.500775, -0.885519, -0.192372, 0.213093, -0.885519, -0.192372, -0.885519, 0.906240. Worst case 0.906240.

V3, a user order. Fresh book, S = (0,1), side pattern 3 (both legs yes), p\_star = 0.5, eps = 0.02. build\_target gives tau = (1/6, 1/6, 1/6, 0.5).

- Sub-trade (0): cost 0.405465, delta (0, 0.693147). Sub-trade (1): the same. Sub-trade (0,1): cost 0.287682, delta (0.693147, 0, 0, 0.405465). Total premium 1.098612 (that is ln 3).
- Payout by resolution (z0,z1): 0.693147 for 00, 01 and 10; 1.791759 for 11. Net result is payout minus premium: -0.405465 for the first three and +0.693147 for 11.
- Trading to the current quote costs exactly 0.

### Invariants to test (property tests and fuzz)

1. Every book's quotes are positive and sum to 1.
2. Every delta is at least 0 and the smallest delta in each sub-trade is exactly 0.
3. A repeated trade on the same target costs 0 and changes no quote.
4. Premium is non-decreasing in p\_star.
5. Honest flow: for any sequence of trades whose targets are marginals of one fixed P\*, the operator loss at each atom equals the paper's Theorem 2(a) expression, and never exceeds b M ln 2 + b B (number of covered leg-sets of order 2 or more), where B is the largest log-ratio of any book quote across any paid move observed in the test (the paper's Assumption 2). The clamp keeps posted quotes inside \[eps, 1-eps\], but unpaid moves can push a higher-order book's quote outside that range, so do not assume B = ln((1-eps)/eps) in this test.
6. TypeScript and Solidity agree on quotes and costs to 1e-9 across at least 10,000 random trades on up to 8 events with at most 3 legs.
7. Total premium collected minus the maximum payout over all atoms is at least minus the loss bound (reserve check).

### Fixed-point rules for Solidity

- Probabilities, shares and costs use 18-decimal fixed point (WAD, int256). The liquidity parameter b is in WAD units of the payout currency.
- Use Solady expWad and lnWad. Subtract the maximum aggregate before exponentiating. Revert if the absolute value of any Q/b exceeds 50 (this also prevents expWad overflow).
- The payout currency is test USDC with 6 decimals, and one contract pays 1 USDC. Convert at the boundary only: premium rounds up to the next USDC unit, minted contracts round down. Both favor the pool.
- Never take ln of zero. The clamp guarantees every target entry is at least about eps.
- Gas: a 3-leg trade has 7 sub-trades and touches 26 stored entries. Measure it at milestone M3 and record it in docs/SPIKE.md.

### Reserve guard

The paper's worst-case bound for honest, informed flow is b M ln 2 + b B times the number of paid moves on books of order 2 or more. Use B = ln((1-eps)/eps) as the working estimate; the paper derives it only when every posted quote stays inside \[eps, 1-eps\], which unpaid moves can break. A full trade on 2 legs adds 1 such move and on 3 legs adds 4. ParlayEngine tracks these counts and reverts a trade if the resulting bound would exceed the funded reserve. This is a guard under the paper's assumptions, not a proof of solvency against strategic traders, so also enforce per-human caps (section 10), per-market notional caps and an admin pause.

## 24. Contract interfaces (freeze at milestone M0)

These signatures are the starting point. Once the team freezes them at M0, change them only with a note in docs/PLAN.md, because the API and frontend are built against them.

```solidity
// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

struct Voucher {
    bytes32 humanId;   // derived from the World ID nullifier, stable per human
    address wallet;
    uint8 tier;        // 0 unverified, 1 selfie, 2 proof of human
    uint128 capUsdc;   // total premium this human may spend on this engine
    uint64 expiry;
    uint256 nonce;
}

interface IParlayEngine {
    // views
    function quote(uint16 mask, uint8 pattern) external view returns (uint256 priceWad);
    function previewTrade(uint16 mask, uint8 side, uint256 targetPriceWad)
        external view returns (uint256 premiumUsdc, uint256 feeUsdc, uint128[] memory deltas);
    function maxLossBound() external view returns (uint256 usdc);
    function reserve() external view returns (uint256 usdc);

    // actions
    function trade(
        uint16 mask, uint8 side, uint256 targetPriceWad,
        uint256 maxPremiumUsdc, uint64 deadline,
        Voucher calldata v, bytes calldata sig
    ) external returns (uint256 positionId);

    // only callable by a registered adapter (Aqua instruction, v4 hook or AquaApp)
    function tradeFor(
        address trader, uint16 mask, uint8 side, uint256 targetPriceWad,
        uint256 maxPremiumUsdc, uint64 deadline,
        Voucher calldata v, bytes calldata sig
    ) external returns (uint256 positionId);

    function claim(uint256 positionId) external returns (uint256 payoutUsdc);

    event TradeExecuted(uint256 indexed positionId, address indexed trader, uint16 mask, uint8 side, uint256 premiumUsdc, uint256 feeUsdc);
    event BlockUpdated(uint16 indexed mask, int256[] blockWad);   // one per sub-trade, drives the constellation
    event Claimed(uint256 indexed positionId, address indexed trader, uint256 payoutUsdc);

    error PriceMoved();
    error DeadlinePassed();
    error CapExceeded();
    error BadVoucher();
    error TooManyLegs();
    error LegNotOpen(uint8 eventId);
    error ReserveBreached();
    error Paused();
    error NotResolved(uint8 eventId);
    error AlreadyClaimed();
}

interface IEventRegistry {
    // state: 0 open, 1 closed, 2 resolved. outcome: 0 or 1, valid only when resolved.
    function createEvent(bytes32 questionHash, uint64 closeTime, address resolver, bytes32 sourceId) external returns (uint8 eventId);
    function status(uint8 eventId) external view returns (uint8 state, uint8 outcome);
    function resolve(uint8 eventId, uint8 outcome) external;   // ResolverReceiver or the designated resolver only
}
```

Rules:

- trade reverts with PriceMoved if the recomputed premium is above maxPremiumUsdc, DeadlinePassed after the deadline, LegNotOpen if any leg is closed, TooManyLegs above 3 legs, ReserveBreached if the reserve guard in section 23 trips.
- The delta array is flattened in sub-trade order (size ascending, then bitmask ascending). A 3-leg trade has 26 entries.
- The voucher is an EIP-712 typed message with domain name ParlayPool, version 1, the chain id and the engine address. The engine accepts it only if it is signed by the configured voucher signer, has not expired and names msg.sender (or the trader in tradeFor). It tracks spent premium per humanId and reverts with CapExceeded when spent plus premium plus fee exceeds capUsdc. An unverified wallet trades under a small default cap that the engine enforces itself; a voucher is needed only to go above it.
- claim computes the payout by summing the position's deltas at the resolved pattern of each sub-trade, and reverts with NotResolved if any leg is unresolved. It pays once.
- Immutable per engine: b, eps, number of events M, fee in basis points, payout token. Admin: pause, rotate the voucher signer, fund the reserve.
- Each engine instance is one market. A squad gets its own instance (a minimal proxy created by a SquadFactory) funded by the squad treasury. The public pool is the default instance.
- ResolverReceiver implements the CRE consumer interface from the Chainlink docs, checks that the caller is the configured forwarder, decodes (eventId, outcome) and calls resolve. Follow the docs for the exact receiver interface rather than guessing it.
- Deploy scripts write addresses to deployments/CHAIN\_ID.json. The API and web app read that file.

Foundry tests required before milestone M4: the three vectors from section 23 through the contract; PriceMoved, deadline and cap reverts; voucher replay and expiry; claim math across every resolution of a 3-leg position; reserve guard; fuzz parity with lopmm-core.

## 25. API, data and environment

Backend: Node and TypeScript, SQLite or Postgres for the indexer, viem for chain access. All amounts in API responses are decimal strings in USDC units. All probabilities are decimal strings between 0 and 1.

Endpoints:

| Method and path | Purpose | Response shape |
| --- | --- | --- |
| GET /api/markets | Events and current book quotes | events: id, question, closesAt, status, outcome, cluster, source, probability; books: legs, quote |
| GET /api/quote?legs=0,1&side=3&stake=10 | Price a slip | pStar, premium, fee, deltas, payoutTable (rows: z, payout, net), breakdown (rows: legs, contribution), maxPremium |
| POST /api/idkit/rp-signature | Sign the IDKit request server-side | per the IDKit docs |
| POST /api/idkit/verify | Verify the proof with World, then issue a capacity voucher | voucher, signature, tier, cap |
| GET /api/positions/:address | A wallet's positions | id, legs, premium, deltas, status, net by scenario |
| POST /api/events | Propose a custom event (squads) | eventId, ENS name (section 27) |
| GET /api/squads/:id | Squad room, members, treasury, events | per section 18 |
| POST /api/demo/replay | Admin only. Run a seeded flow through LOPMM and independent books | series for the duel meter |
| WS /ws | Live stream | messages of type trade, block, resolved, squad |

The breakdown in the quote response lists, for the chosen pattern, each stored block that contributes to the aggregate (single legs, pairs, triple) with its value. The explainer and the fair-price view read only this field, so every number shown to users comes from code.

Seed events (8 per engine instance, 3 clusters; adjust at M2):

- Cluster A, prices: ETH above a threshold at close; BTC above a threshold at close; ETH 1-hour move up. These are correlated by construction.
- Cluster B, chain activity: mainnet base fee above a threshold at close; a mainnet activity threshold.
- Cluster C, demo-controlled: two events resolved by an operator endpoint, clearly labelled DEMO in the UI so a round can settle on cue.
- Venue-anchored legs (section 20) are added after M5.
- Each event has: question, closeTime, source (type http with a URL and JSON path, or demo, or venue), cluster and a seed probability used only for display.
- An engine instance supports up to 12 events. For rolling rounds, a keeper script deploys a fresh engine instance for the next batch and retires the old one after claims.

Environment variables (list in .env.example, never commit values):

- CHAIN\_ID, RPC\_URL, ENGINE\_ADDRESS, REGISTRY\_ADDRESS, USDC\_ADDRESS
- VOUCHER\_SIGNER\_PRIVATE\_KEY and KEEPER\_PRIVATE\_KEY (server only)
- World IDKit values named in the IDKit docs, with the RP signing key server only
- CRE\_ETH\_PRIVATE\_KEY and CRE\_TARGET (the CRE CLI settings)
- ENS\_NETWORK and ENS\_PARENT\_NAME (section 27)
- DATABASE\_URL
- NEXT\_PUBLIC\_CHAIN\_ID and NEXT\_PUBLIC\_ENGINE\_ADDRESS (the only values that reach the browser)

## 26. Acceptance criteria, submission checks and working loop

This extends the milestones in section 12. Each gate is green only when every listed check passes. At the end of each gate, update docs/STATUS.md with what is done, what is broken and what is next, so a new agent session can resume cold.

- M0, kickoff: repo created at the event start; this document copied to docs/PLAN.md; the section 24 interfaces frozen; .env.example written; accounts ready (World developer portal app and RP id, CRE CLI logged in, funded wallets on the candidate testnets, an ENS parent name on the candidate ENS network).
- M1, spike: docs/SPIKE.md answers S1 to S5 with evidence (code or transaction hashes) and records the engine decision and the chain. IDKit sandbox verification works end to end. A CRE hello-world simulation runs. One ENSv2 name is created, a text record is set and read back in a script.
- M2, math: lopmm-core passes V1 to V3 and invariants 1 to 5. The independent-books baseline and the honest-flow bots exist. The duel series generates.
- M3, onchain math: the Solidity library passes V1 to V3 and fuzz parity (invariant 6). Gas for a 3-leg trade is recorded. The section 24 Foundry tests pass.
- M4, thin slice: verify, quote, trade through the chosen adapter, BlockUpdated events, UI graph update. ENS gate: ENSv2 reads and writes work in the app, or apply the fallback rule from section 21.
- M5, resolution: a CRE simulation with the broadcast flag writes an outcome; claim pays the right amount; demo-controlled events are labelled.
- M5b, Squad Mode core (required if ENS is submitted): squad room, per-squad engine, a custom event with its ENS name and a role-gated outcome, a shared slip.
- M6, wow layer: constellation ripple, duel meter, payout table, mobile pass.
- M7, automation: keeper rolls rounds; leaderboard by log-score; deployed on a public testnet with a live URL.
- M8, hardening: caps, breaker and pause tested; README; docs/DEBRIEF.md; architecture diagram; demo video; rehearsals; backup recordings.

Submission checks by sponsor:

- 1inch: official Aqua and SwapVM contracts or an allowed router redeploy; token transfers visible onchain; a commit history across days; README points to the instruction code.
- Uniswap (if chosen): open-source repo; docs/FEEDBACK.md; the feedback form submitted with the FEEDBACK.md link; README points to contracts and lines.
- ENS: ENSv2 central and functional; mainnet or Sepolia; live demo link; open-source repo; docs/ENS.md listing the ENSv2 calls actually used.
- World: trust moment stated in the README; minimum credential justified; a success path and a failure path in the demo; docs/DEBRIEF.md with time to first success, friction, missing docs and one improvement.
- CRE (if submitted): workflow source and a simulation log with the transaction hash.
- ETHGlobal: demo video of the length the event requires (past events asked for 2 to 4 minutes), and the right prize selections in the form.

Working loop for the agent: write a failing test, make it pass, commit, repeat. Run pnpm -w test and forge test before every commit. Prefer small commits with messages that say what changed. When a task touches a number the section 23 vectors cover, run the vectors first.

## 27. ENS design (ENSv2)

Goal: make ENS the place where squads, members and custom events live and where subjective outcomes are written under permissions, so ENSv2 is central to the product and not a display name. Confirm every item below against the ENSv2 docs and the ENS track page, record the calls you actually use in docs/ENS.md, and use the fallback in section 21 if a needed feature does not work.

Names, on a parent name we control on the chosen ENS network (mainnet or Sepolia):

- Squad: a subname of the parent, one per friend group, with its own permissions so the squad admin manages what lives under it.
- Member: a subname under the squad that resolves to the member's wallet. Make it non-transferable if ENSv2 supports that, since it is identity and not an asset.
- Event: a subname under the squad that expires at the event's close time plus the challenge window. Text records: question, closesAt, rule, source, outcome, evidence and engine (the engine address and chain).

Permissions (ENSv2 access control roles):

- The squad admin can create and revoke member and event subnames.
- The event creator can edit the descriptive records until the event closes.
- The designated resolver can write only outcome and evidence, and only after closing.
- After the challenge window, the outcome record is locked.

How it connects to the market:

- The app finds squads, members and events by name, and reads event details from records.
- Objective events resolve through CRE as before. For subjective events, the resolver writes the outcome record, members can dispute during the challenge window (a majority vote in the squad room decides), and then a keeper (or the CRE workflow, if it can read the ENS network) relays the final outcome to the EventRegistry on the engine chain.
- If the ENS network and the engine chain differ, say so in the README. ENS is the source of truth for names and subjective outcomes; the engine chain holds money and positions.

Demo moments and tests:

- Create a squad name, add a member, propose an event with records, see it in the app.
- Show that the resolver cannot edit question, that the creator cannot write outcome, and that a closed event's outcome locks.
- Show that an expired event name stops resolving.
- Test each permission from a script before building any UI on it.

Open questions to resolve in the M1 spike: which ENSv2 registry and resolver contracts to deploy on the chosen network, how roles are granted per record, whether non-transferable subnames are supported, and what the parent name registration costs.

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

Added with the engine decision and implementation spec (4 Nov 2026):

- [LOPMM: A Low-Order Parlay Market Maker (arXiv 2607.18299)](https://arxiv.org/pdf/2607.18299)
- [Uniswap v4 custom accounting and custom curves](https://docs.uniswap.org/contracts/v4/guides/custom-accounting)
- [Orbital Hook, a custom-curve v4 hook that won at ETHGlobal Buenos Aires](https://ethglobal.com/showcase/orbital-hook-no27o)
