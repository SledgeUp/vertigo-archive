# Vertigo: Claude Code project handoff

Snapshot: 5 November 2026, after Engineer A's Solidity pricing commit `e084533`,
merged into main by `b202170` (PR #2).
This document describes the implemented checkout, not a claim of deployment.
Check Git status, remote branches and newer team changes before starting work.

## What we are building

Vertigo is a social prediction-trading application using LOPMM (often called
LOPAMM in conversation). Users discover events, discuss/share selections with
friends, and buy positions across related events.

Two main journeys:

1. Trade platform-curated events.
2. Create squad events, combine their outcomes, and trade within that squad.

Follows, stories/news, trending events, group chats and shared selections belong
to the product scope; do not assume they are all implemented. A shared slip saves
an event/side selection. Each friend chooses an amount on their own device,
requests a fresh quote and signs their own transaction. Joint treasury trading
is a later feature with separate approvals and ownership rules.

We have selected **1inch Aqua with custom SwapVM execution**. Aqua/SwapVM will
execute the trading strategy; the engine must separately enforce authoritative
market state, collateral, ownership, authorization and delayed resolution/claims.
Do not replace this direction with Uniswap hooks or another adapter by default.

LOPMM connections are subset relationships over event IDs, not automatically
inferred real-world correlation scores. A routed position is a portfolio of
subset claims: partial matches can pay. Always expose scenario payouts; do not
present every position as an all-or-nothing parlay or claim global probability
coherence. Initial limits: 1–8 events per engine, 1–3 distinct legs per order.
Public and squad engines should use the same implementation with isolated funds.

## Repository and team boundaries

Separate frontend, backend and contracts live in one pnpm workspace:

| Path | Owner | Purpose |
| --- | --- | --- |
| `packages/web` | B | Next.js application and wallet UI |
| `packages/api` | B | Hono API, SQLite, wallet auth, World boundary, notifications |
| `packages/contracts` | A | Solidity pricing, engine, vault, SwapVM adapter, gates, settlement/factory |
| `packages/lopmm-core` | A | Pure TypeScript pricing, payouts and budget search |
| `packages/interfaces` | A + B review | Shared types, units and proposed integration contracts |
| `packages/protocol-client` | A, preserving B's HTTP client | HTTP client plus separate protocol helpers |
| `packages/cre` | A | Resolution workflow scaffolding; live integration remains pending |
| `packages/ens` | B | ENS reads and write preparation |
| `packages/bots` | B orchestration / A math | Scaffold for simulations and later automation |

We are **Engineer A**. Preserve Engineer B's application and coordinate the live
contract/provider boundary. Frontend must not import API internals or construct
SwapVM instruction bytes. Pure math must not depend on app or chain clients.
The root `@vertigo/protocol-client` export is the application HTTP client;
`@vertigo/protocol-client/aqua` is the isolated SDK helper. Preserve that split.

## What is already done

### Reproducible setup and sponsor plumbing

- Exact upstream submodule/compiler/SDK pins and compatibility checks.
- Local Aqua smoke contracts: six-decimal test collateral, isolated maker vault,
  fixed-premium/reserve accounting and one-time delayed test claims.
- Actual stock SwapVM token-pair quote/swap tests, rollback and SDK calldata parity.
- Sepolia smoke deployment script prepared; no public broadcast demonstrated.
- An official Aqua registry fork was tested locally. This is not a public trade.

The smoke app is a controlled synthetic test, not the production engine.
Stock SwapVM v1.0.2 requires positive token output. Meaningful prediction-position
representation and custom LOPMM execution remain to be implemented; dummy output
must not be presented as completing that integration.

### TypeScript pricing

`packages/lopmm-core` implements WAD math, canonical sparse books, feasible targets,
immutable purchased deltas, previews, fees, scenario payouts, Void and bounded
offchain budget search. Seventeen tests include 10,000 seeded comparisons with
an independent 70-digit Python Decimal reference; rounded money agrees.

### Solidity pricing

`packages/contracts/src/lopmm/` contains:

- `WadMath.sol`: bounded log/exp and exact allocation arithmetic.
- `EventMasks.sol`: subset ordering and marginal projection.
- `LopmmPricing.sol`: pure selected-book pricing and payout calculation.
- `LopmmQuoter.sol`: stateless external calculation interface.

Ten thousand seeded TS/Solidity comparisons pass exactly across every preview
field, including next books and rounded money. Thirteen unit/fuzz tests supplement
the parity suite. These pure functions accept caller-supplied books; they do not
establish authenticated state, custody or permission to trade.

Recorded quoter runtime is 10,207 bytes; pure pricing calls cost approximately
160k / 557k / 2.45m gas for one/two/three legs. These exclude storage, token
movement and full SwapVM execution. Keep the router thin and measure combined
bytecode and transaction gas before choosing an integration architecture.

### Engineer B's application

Explore, Positions and Squad screens, one-to-three-leg slips, scenario payouts,
SQLite fixture trading/claims, wallet sessions, stale/expired quote rejection,
World verification boundaries, ENS read/write preparation and WebSocket updates
exist. See `docs/STATUS.md` for details and remaining evidence requirements.

**The app still uses an explicitly labeled fixture provider. Live mode fails
closed.** No live engine, real World/ENS end-to-end proof or CRE resolution is
claimed. Do not silently substitute unauthenticated quoter results for live quotes.

### Recorded verification

At `e084533`, the pinned-toolchain `pnpm check` passed: 171 tests (129 Foundry,
22 app, 17 TS pricing, 3 SDK/client), one optional Sepolia fork skipped. Checks
include compatibility, types, formatting and production Next/package builds.
These are recorded results, not a guarantee for subsequent edits.

## What remains for Engineer A, in implementation order

1. **Stateful engine and protected vault.** Store/version authoritative books,
   immutable purchased deltas and ownership; collect payments; track conservative
   liabilities; protect reserves; implement safe claim accounting. Start here.
2. **Custom SwapVM instruction/router and position representation.** Make payment,
   pricing mutation, gate consumption and owned-position issuance atomic. Bind
   to the current official Aqua registry after live verification. Resolve the
   positive-output requirement with a meaningful design, not a placeholder.
3. **Shared allowance/authorization gate.** Enforce signed domain, identity binding,
   nonces, expiry, per-squad daily limits and global promotional allocation.
   Ensure no direct engine route can bypass it.
4. **Live client/provider integration with B.** Review ABI, amounts, state version,
   payout protection, authorization encodings and manifest. Supply typed reads,
   previews and wallet trade/claim builders plus indexable events. Demonstrate
   quote → payment → owned position → indexed state together.
5. **Resolution and claims.** Freeze event criteria before trading; enforce close
   and finalization lifecycle, authenticated CRE reports/source failure rules,
   subjective voting and Void, replay protection and claim-once payouts.
6. **Squad factory.** Atomic initialization, separate engine funds/state, custom
   events and ENS snapshot/finalizer integration with B. Prove two-pool isolation.
7. **Later treasury/rounds/scoring.** Implement adopted contribution/approval and
   withdrawal rules, preserve old claims across rollover, then bots/automation.
8. **Release evidence.** Actual deployment manifests, generated ABIs/client,
   integration/negative tests and a real trade → resolution → claim demo.

Pure pricing parity completes only part of M3. Do not declare entire M0–M8 stages
complete from scaffolds or smoke tests. Detailed policy is in `CODEBASE_PLAN.md`;
review it before implementing voting, allowances or treasury behavior.

## Pricing and safety rules to preserve

- Subsets sort by cardinality, then mask; lowest event ID is the most significant
  outcome bit. A three-leg order has seven selected subset books.
- WAD for internal math; six-decimal collateral. Premium and fee round up;
  payout rounds down once. Conservative maximum reserve rounds up.
- Impossible targets are rejected, not silently clamped. Consumer no-change
  orders bypass rerouting within the documented eight-WAD-quantum tolerance.
- General cost monotonicity is disproven by a committed counterexample. Budget
  search uses a bounded discrete candidate grid; do not restore binary search.
- Preserve bought deltas after repricing. Void averages payouts over compatible
  binary completions, then rounds once; fees stay paid.
- Trade payment, updates, authorization, position issuance and liabilities must
  all succeed or all revert. Enforce state version, deadline and fee-inclusive
  payment cap; payment cap alone does not protect a changed payout vector.
- Keep protected funds sufficient for outstanding conservative position maxima
  and agreed fees/buffer. No withdrawal against liabilities; no duplicate claim.
- Validate numeric domains and checked narrowing. Match existing arithmetic
  exactly before replacing log/exp or reordering integer operations.

## Toolchain and commands

Pinned: Node 24.18.0, pnpm 11.18.0, Foundry 1.9.0, solc 0.8.30, Cancun,
optimizer 700, viaIR and the recorded upstream Yul sequence. Exact revisions and
SDK versions live in `dependency-pins.json`, package manifests and lockfile.
Do not casually unify protocol viem 2.48.4 with app/ENS viem 2.57.16.
Preserve the tracked SwapVM SDK ESM patch under `patches/`.

```sh
git submodule update --init --recursive
pnpm install --frozen-lockfile
pnpm sync:check          # Fetch/report incoming main changes; does not merge
pnpm check              # Combined workspace checks
pnpm contracts:test     # Generates TS parity batches, then runs Foundry
pnpm dev                # Local web and API
```

Generated parity binaries are ignored. Run `pnpm contracts:test` before direct
Foundry parity tests in a fresh checkout. Python >=3.11 is needed for the
independent Decimal reference. Keep backend secrets out of frontend bundles;
use `.env.example` for names without committing credentials.

## Mandatory Git workflow

- **`main` is the parent/integration branch**, not `develop`.
- Create a task branch before changes; never push directly to main.
- Fetch and inspect B's incoming updates; preserve their work and local edits.
- **Always rebase onto `origin/main` before pushing a task branch.** Stop and
  resolve any rebase failure before pushing. Use `--force-with-lease` only when
  an already-published task branch genuinely requires history rewriting.
- Pricing commit `e084533` is merged into main via `b202170` (PR #2).
  This handoff branch was rebased onto that main commit before its initial push.
- Do not assume this snapshot's branch/commit remains the latest; inspect Git.

## Read next and source precedence

1. `docs/STATUS.md` — combined implementation status and latest validation section.
2. `docs/protocol/SOLIDITY_PRICING.md` and its validation JSON — Solidity specifics.
3. `docs/protocol/PRICING.md` and `packages/lopmm-core` — adopted target/math policy.
4. `docs/INTERFACES.md`, `packages/interfaces/src/index.ts`, `docs/HANDOFF_A.md` —
   B integration boundary; production ABI/signing still requires review.
5. `CODEBASE_PLAN.md`, `docs/protocol/DESIGN.md` — roadmap, policy and invariants.
6. `docs/SPIKE.md`, `docs/1inch/`, `COMPATIBILITY_PLAN.md` — sponsor/source evidence.
7. `packages/web/AGENTS.md` before frontend edits, plus any applicable local guidance.

Some older roadmap paragraphs still say Solidity parity is pending. The later
Solidity validation report and implemented tests supersede that historical status;
production execution and settlement are still pending. Latest user decisions
supersede older preserved briefs. Verify time-sensitive sponsor rules, deployments
and upstream changes against primary sources when working on those integrations.
