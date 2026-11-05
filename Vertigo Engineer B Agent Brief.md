# Vertigo Engineer B Agent Brief

Prepared and updated 4 November 2026 IST. Assigned to you and your coding agent. Role: application, backend, identity, ENS and indexing engineer. Confirmed prize targets: Aqua, ENS and World. ENS squads are core. This handoff is planning material. Begin implementation only after the human confirms the allowed event start and the eligibility decision described in the main plan.

## Mission and required context

Build the independently runnable application half of **Vertigo**, a valueless-test-token prediction app. Users discover a real named ENS squad, select one to three binary events, inspect a multi-scenario position, verify human capacity, pay onchain, watch connected books reprice, and claim after resolution. A constrained squad-event creation and delegated ENS outcome lifecycle are required. The pricing engine buys shares across sub-books, so partial matches may pay. Do not show fixed conjunction odds or calculate a promised payout as stake divided by probability.

Read `Vertigo ETHGlobal Mumbai Team Build Plan.md`, especially sections 4–9 and 11–20. The original Parlay Pool file is background and references implementation sections that are absent. The main plan fixes cross-team boundaries; you choose your app’s granular design.

Your teammate is Engineer A and owns the math, core contracts, execution SDK, required pool-facing ENS finalizer, CRE workflow/receiver, and deployment manifest. CRE supports objective resolution without a Chainlink prize selection. Start with shared mock fixtures. Your app should switch from fixtures to their SDK by changing the provider, not by rewriting screens.

## Ownership

Own `apps/web`, `apps/service`, `packages/app-client`, app/identity/indexing tests, `tests/e2e`, `tests/acceptance`, `docs/app`, `docs/world`, required `integrations/ens` and `docs/ens`, and the submission pack. A supplies protocol README/evidence sections; you assemble the coherent final README.

After shared bootstrap, A owns `packages/interfaces` and root workspace/lockfile edits. Request dependency additions in a small package/version list rather than concurrently changing the lockfile. Do not patch protocol math or contract storage. Boundary changes require a version and updated fixture; ordinary component/service decisions are yours.

## Frozen boundary to consume

At kickoff jointly confirm interface v0.1 from section 9: QuoteV1, TradeRequestV1, snapshots, position/event shapes, exact ABI, typed transaction builder, EIP-712 capacity voucher, resolution report schema, manifest, errors and SSE events.

- JSON money/WAD/big integers are decimal strings; settlement is in raw 6-decimal mock-token units.
- Lowest selected event ID is the most significant pattern bit. Display all `2^m` scenario payouts in that order.
- Quote contains concrete target, version, max cost/deadline and payouts. Another trade invalidates its version; require the user to review the refreshed quote.
- Contract/indexed state is authoritative. Mocks visibly say “Demo fixtures”; pending indexing is not a failed onchain transaction.
- A’s SDK builds the execution transaction. No SwapVM bytecode construction inside UI components.
- Deployments are imported from one manifest. Reject chain/interface/token mismatches rather than guessing addresses.
- Freeze `SquadConfigV1`, `EnsOutcomeV1` ABI encoding, event text key and finalizer methods with A at G0. Your official ENS writes and their finalizer must consume identical bytes.
- Seven seeded events plus one squad-created event in reserved slot 7 keep the pool capped at eight. No arbitrary public event creation.

## Implementation sequence

| Step | Work | Acceptance evidence |
| --- | --- | --- |
| B0 | Typed mock provider, small Hono service and local product journey | Browse through claim using fixtures, including failures |
| B1 | Wallet authentication, actual IDKit flow, server verification, signed vouchers and bindings | Success plus duplicate-wallet, cancellation and invalid-context alternatives |
| B2 | Wallet/chain UI, event discovery, slip, quote/payout table, confirm, positions and claim | Complete usable mobile flow and correct states |
| B3 | Durable Postgres read model, log backfill, cursor/reorg handling, API and SSE | Restart/duplicate-log/reorg checks; consistent snapshots |
| B4 | Minimal eight-node constellation and one untouched-book repricing highlight | Values match fixtures/chain; accessible list and reduced motion; no live duel |
| B5 | Real protocol SDK and deployment manifest | Real approval, trade, indexed position, resolution and claim without screen rewrite |
| B6 | Familiar hosting, health, clean setup, video and evidence index | Accessible live app plus reliable local/recorded fallback |
| Required ENS | Namespace, isolated resolver roles, discoverable room, constrained event creation and delegated outcome lifecycle | Real ENSv2 transactions, canonical payload, unauthorized/revoked-write failure and finalization/claim integration |

Write `docs/app/DESIGN.md`: screen state model, API/auth flows, retention, database/indexer cursor and reorg plan, provider injection, deployment and feature flags. Keep required ENS in a separate package with its own design note and encoding/permission fixtures. Start its namespace/access probe alongside IDKit; it does not wait for the full trading core.

## Identity requirements

The trust moment is scarce subsidized trading capacity. Start with one supported credential and one verified tier, not three partially implemented tiers. Unverified browsing is the default. A per-wallet allowance does not prevent Sybil use; any unverified demo trade uses a separately limited pool-wide faucet budget.

Obtain developer portal/RP access, current credential/device or simulator setup, and the server signing key. Authenticate the wallet using a one-use signed challenge. Bind the proof signal/context to that wallet, allowlist RP/action, expire and consume RP nonce, forward the original IDKit payload to the documented verifier, and validate expected environment and returned context before issuing a voucher. Read [current IDKit integration](https://docs.world.org/world-id/idkit/integrate).

Use the exact voucher type/domain from interfaces. Service signer is trusted; the contract checks aggregate spend per human/epoch and one bound wallet. Do not promise KYC, age/jurisdiction checks, or guaranteed honest flow. A repeat verification or second wallet must not reset capacity. Different credential families may not share a comparable uniqueness identifier; prove that before adding another tier.

Persist the minimum transformed identifier/binding/session state and avoid proof/nullifier logging. Use DB uniqueness for races and contract counters for actual spend. Keys are server-only and distinct from deployer/CRE/bot keys. Retain debrief notes from the first trial: time to success, friction, missing documentation and most useful improvement.

## Indexer and product states

Index from the manifest deployment block, persist cursor only with committed rows, record block hashes, replay an overlap idempotently, and recover from reorgs. One active worker is enough. Stream snapshots/updates by SSE with polling fallback. Host this on a persistent Node service rather than assume a short-lived frontend function can maintain it.

Required UI states: disconnected wallet, wrong chain, loading, fixture mode, unavailable source, invalid quote, stale quote, identity cancel/unavailable/denied, insufficient reserve, approval pending, signature rejected, transaction pending/reverted/confirmed, confirmed but indexing, unresolved event, claim ready/pending/claimed and zero-payout completion.

Show source and close/observation time clearly, plus actual/controlled source labels. Do not treat a synthetic duel as a historical replication. Constellation edges must describe their modeled interaction metric; do not imply proven real-world correlation. Keep a readable accessible table/list alongside the graph.

## Required ENS scope

The user confirmed Aqua, ENS and World as the three targets. Allocate four to five focused hours to the required ENS module within a 24–28 hour application workload, plus shared integration. Omit live bots, the live duel and elaborate graph polish; reuse one constrained event form. ENS is part of release acceptance and cannot be silently demoted to stretch work.

ENS Classic requires real ENSv2 on Ethereum mainnet or Sepolia. Confirm parent ownership/availability and current v2 deployments; never assume `vertigo.eth` is owned or use ENSv1 as a substitute. No cross-chain bridge. Work with A on same-chain finalization only.

Implement one real squad subname, actual discovery records, one constrained squad event and one delegated outcome writer lifecycle. Write the shared `EnsOutcomeV1` canonical hex ABI payload to the frozen event text key. Then use A’s SDK to call `proposeFromEns`; its contract starts the challenge clock and pins the payload hash. A changed record restarts the full proposal window; a challenged proposal stays frozen. Finalize through A’s same-chain finalizer, then claim against the immutable registry result.

The official Permissioned Resolver’s key-scoped grant applies across **every name served by its instance**. Use isolated resolver instances for unrelated squads. V2 setter names are DNS-encoded; do not copy v1 setter assumptions. An unauthorized/revoked writer must fail, and a later record edit cannot change an already finalized registry outcome. See [ENSv2 Permissioned Resolver](https://docs.ens.domains/ensv2/permissioned-resolver/).

Do not add chat, treasury voting, per-squad pool factories, public arbitrary custom events or joint position ownership. A simple squad room can coexist with each member buying their own position from the shared pool. If namespace access or permissions block the core route, record the exact failure and present concrete options to the humans; continue independent app work while the blocker is investigated. Do not substitute ENSv1 or app-only squads without a human scope decision.

## Checkpoints and handoff

G0 at roughly kickoff plus one hour: consume interfaces and freeze ENS encoding/finalizer methods. G1 at plus three hours: real identity result, actual ENS namespace/authorized-and-denied writes and mock journey. G2 at plus nine hours: usable app and squad modules. G3 around plus fourteen to sixteen hours: integrate real quote/trade and ENS proposal calls with A. Complete ENS settlement and claim by deadline minus fourteen hours, freeze features by minus ten hours, and reserve final hours for combination and submission. Current official deadline: **7 November 2026, 09:00 IST**, subject to Dashboard confirmation.

Handoff: commit SHA, owned paths, package versions, run/test command, public URLs, manifest/interface version, database migration/backfill/reorg procedure, environment variable names, screenshots or recording, identity debrief, known limitations, and required ENS namespace/role/outcome transactions. The primary demo shows real named-squad discovery and the authorized/denied outcome lifecycle; the duel is optional supporting material. Never include secret values or personal proof payloads. Prepare AI-use/reuse attribution and partner evidence; humans review and submit the final material.

Escalate access, prize eligibility, economic product promise, subjective event truth, or legal questions to the humans. Resolve normal app decisions autonomously inside your ownership. Preparing sponsor evidence does not authorize contacting people or publishing on social platforms.
