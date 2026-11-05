# Vertigo codebase plan

Updated 5 November 2026. This shared repository contains Engineer A's protocol spike and Engineer B's application slice. This is an
implementation roadmap, not a claim of completed markets or partner qualification.

## Current decisions and precedence

The latest user instructions select custom SwapVM execution. The supplied Aqua
brief calls for a minimal AquaApp smoke test before building the custom router.
That test proves plumbing only; it does not earn the SwapVM preference. Older
fallback-order and "you are Engineer B" wording in the preserved source documents
is superseded for this checkout. Do not build a second execution adapter by default.

Use Ethereum Sepolia for public/squad engines, ENS and finalization. Mainnet reads
are objective observations only; no trusted cross-chain outcome relay. Use the
current official Aqua registry after live verification, and a custom router based
on SwapVM v1.0.2 bound to that same registry. Pin exact upstream revisions. Target
solc 0.8.30, Cancun, optimizer 700, viaIR and the pinned upstream Yul sequence. Candidate JS SDK pins from the supplied
brief are @1inch/aqua-sdk 0.3.0 and @1inch/swap-vm-sdk 0.4.0; verify compatibility
before installing them. Never copy upstream licensed source into our own code.

Keep frontend, backend and contracts as independent codebases inside one pnpm
monorepo, with one reviewed lockfile. Frontend must not import backend internals;
backend must not import frontend internals. Solidity builds independently through
Foundry. Shared types/client/math are explicit packages, not duplicated files.

## Product and event boundaries

Two journeys: trade platform-curated events, or create squad events and combine
them. Public and squad pools use the same implementation with separate state/funds.
Start with up to eight events per engine; expand only after gas/storage checks.
Each order selects one to three distinct, open events inside one engine. Freeze
question, criteria, source/resolver, cutoff and failure rules before trading.

LOPMM connections are subset relationships over event IDs, not correlation scores
inferred from labels. Read lower-order pricing blocks when quoting higher-order
books; store only touched blocks. Display real engine quotes. Multi-scenario and
partial-match payouts are accepted. Do not claim global probability coherence.

A shared slip is a saved event/side selection. Each friend chooses an amount,
obtains a fresh quote, and signs an independent wallet transaction. Shared treasury
execution is later and requires the adopted approval/ownership rules.

## Package boundaries and ownership

| Codebase | Owner | Responsibility |
| --- | --- | --- |
| packages/web | B | Next.js frontend, wallet and transaction states, discovery/squads |
| packages/api | B | API, wallet auth, World, database/indexer, WebSocket, keeper |
| packages/contracts | A | Foundry pricing/engine/vault/adapter/identity/settlement/factory |
| packages/interfaces | A, reviewed with B | Versioned types, ABI, units, fixtures, signing/report encodings |
| packages/protocol-client | A | Reads, previews and transaction builders; hides router instructions |
| packages/lopmm-core | A | Pure TypeScript math, payouts, budget search and comparison model |
| packages/cre | A | Objective-resolution workflow and report validation inputs |
| packages/ens | B | Official name/record scripts, permission and expiry evidence |
| packages/bots | B orchestration; A math | Seeded replay and shared math comparison |
| root config, deployments, scripts/deploy | A | Single lockfile writer and reproducible chain manifests |

Web consumes interfaces/client. API consumes interfaces/client/math and owns secret
signing. Math never imports either execution partner, app code or network clients.
ENS/CRE share reviewed encodings; contracts enforce resolution. React screens do
not build SwapVM bytes. Root dependencies include TypeScript, test/runtime tooling and the formatter.

## Delivery gates

| Stage | Work | Acceptance before moving on |
| --- | --- | --- |
| Scaffold (this commit) | Package boundaries, docs, toolchain, CI, environment template | Clean install, structure/type/build/Foundry checks; no runtime claims |
| A0 / M0 shared draft | Engine identity, masks/order, WAD/raw amounts, preview/payout types, state reference, signed authorization, manifests and fake fixtures | B can build visible fixture-mode flows; trade ABI/signing remains draft until reviewed |
| A1 / M1 plumbing | Test collateral + protected maker vault + minimal AquaApp; then custom SwapVM instruction | Push/pull balances and receipts; static quote matches swap; atomic payment/position creation; meaningful ownership; gas and exact revisions |
| A2 / M2 pricing | Correct Q1, pure TS implementation and independent high-precision reference | V1–V3; normalized feasible targets; no-change/repeat; monotonic supported search; masks/mixed sides/extremes/rounding |
| A3 / M3 Solidity | Pure pricing library, stored deltas, protected engine/vault, shared allowance gate | 10,000 valid seeded parity cases; identical rounded payments/payouts; failure rollback/reserves/caps; gas/bytecode limits |
| A4 / M4 live trade | Final SwapVM adapter and protocol client; B integrates wallet/API/logs | Verify → quote → pay → owned position → BlockUpdated; stale quote/deadline/auth rejection |
| A5 / M5 settlement | Checked CRE receiver, ENS snapshots/finalizer, subjective dispute rules and Void | Real resolution/claim receipts; wrong/replayed report rejection; all scenarios including Void; name expiry cannot erase claims |
| A6 / M5b squads | Atomic factory initialization, separate funding and discoverability; B names/events/shared slips | Two isolated engines, named squad and custom-event claim |
| A7 / M7 later scope | Treasury approvals/contribution splits, round rollover and scoring; B chat/keepers | Adopted policy enforced; no withdrawals against liabilities; old rounds claimable |
| A8 / M8 release | Manifest, handoff, setup, source attribution, recorded demo and hardening | Clean reproduction, integrated negative cases, honest partner evidence and known limitations |

B can build fixture screens, World authentication and ENS permission scripts while
A works on execution/math. Pair at M4 and M5b; do not wait until final merge.

## Required invariants

- Trade payment, pricing updates, allowance consumption, position issuance and
  liability accounting all succeed together or revert. A direct path cannot bypass gates.
- Protect expected state version, deadline and fee-inclusive maximum payment;
  max payment alone does not protect a changed payout vector.
- Keep actual protected funds >= outstanding conservative position maxima plus
  agreed fees/buffer. Claims release reserve and pay stored purchased shares once.
- Process subsets by size then mask; lowest event ID is most significant pattern
  bit. Three legs have seven subsets and 26 entries. WAD internally; six-decimal
  payment rounds up and payout rounds down once. Review uint128/share limits.
- State: 0 open, 1 closed, 2 resolved. Outcome: 0 No, 1 Yes, 2 Void only if resolved.
  Void payout averages stored payouts across binary completions of Void legs;
  known legs remain fixed, fees stay paid, final rounding happens once.
- Do not port clamp-and-renormalize unchanged. A is authorized to choose a tested
  correction. Preserve valid no-change targets; expose effective target; reject
  infeasible targets. Validate monotonicity before binary-search budget conversion.

## Adopted policy reference

Section 20 of the team plan is authoritative for detailed prototype policy:

- Subjective events need >=3 verified members snapshotted before opening. Proposal
  within 10 minutes after observation; challenge 2 minutes; vote 5 minutes. Strict
  majority of all eligible members selects Yes/No/Void; timeout or no proposal
  leads to Void. Final outcomes have no admin override.
- Personal allowance: 20 fee-inclusive test tokens per squad per fixed UTC day.
  Application-funded promotional allocation: 40 per human/day across engines.
  Shared onchain counters; no voucher reset or unverified subsidized trading.
- Objective demo: ETH up, BTC up, ETH outperforming BTC, base fee up, transaction
  count up. Freeze N and B=N+100, close before B is observable, wait for finality,
  validate feed freshness and authenticated source-failure/timeout handling.
- Subjective demo: three-minute pitch, five-minute reference demo completion, and
  three-person attendance. Avoid self-referential resolution dependencies.
- Treasury later: ownership fixed before trading, strict member majority over an
  exact order, five-minute expiry, 5% per-order / 10% cumulative initial-funding
  budget. No withdrawal until liabilities settle; two-minute cooling-off after
  realized claim loss >=5% of initial funding. Define deterministic dust handling.

## Frameworks and implementation layout

Web: Next.js App Router + wallet client; API: Node/TypeScript with a SQLite document store and Hono HTTP server. The chain log indexer remains pending;
Postgres may replace SQLite for hosting. Keep controllers/routes, auth/services and database jobs separate.
Solidity: Foundry. Add viem, test tools and runtime SDKs only in the packages that
need them, pinned exactly. A owns root/lockfile additions after coordinating B.
The reconciled workspace includes the Next.js/Hono application and World/ENS boundary code. Pinned Aqua/SwapVM smoke contracts and compatibility tests are implemented; the production LOPMM engine and app integration remain pending.

Deploy web and API separately; backend signing keys never enter browser bundles.
Persist indexer block/hash cursor and replay logs idempotently from manifest blocks.
Add service dev/start, seed and demo commands only with working implementations.

## Evidence and checks

Use docs/STATUS.md for done/broken/next/interface status, docs/SPIKE.md for
execution evidence and docs/protocol/DESIGN.md for equations/storage/admin powers.
Commit generated ABI/client and deployments/11155111.json only from real builds
and broadcasts. No fabricated addresses, receipts or public-key fixtures passed
as live integrations. Local forks/mock forwarders must be visibly labeled.

Run targeted meaningful checks while implementing and workspace/Foundry checks
before sharing changes. `pnpm check` validates the combined workspace and application behavior. The
Foundry suite covers Aqua/SwapVM plumbing and smoke custody; LOPMM math and production settlement remain untested. Record upstream licenses, source commits and
pre-existing research attribution; organizer eligibility remains a human check.

## Pricing implementation update (branch codex/engine-a-lopmm-pricing)

The TypeScript core and independent 70-digit reference now pass V1–V3 and 10,000
seeded parity trades. Feasible targets reject impossible requests without clamping;
consumer no-change orders bypass paid subset reconciliation. A nonmonotonic-cost
counterexample means budget search uses a documented discrete grid, not bisection.
See docs/protocol/PRICING.md. Solidity parity, bots/comparison and production
execution/settlement remain separate gates; full M2/M3 are not declared complete.
