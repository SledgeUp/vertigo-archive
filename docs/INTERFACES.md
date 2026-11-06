# Shared application contract version 0.1.0

> Historical design reference. Some future-tense architecture and fixture descriptions below belong to the initial implementation stage. Use [How Vertigo works](HOW_VERTIGO_WORKS.md) for the current deployed design; source types and ABIs define the actual interfaces.


Status: implemented application-side proposal for Engineer A's review, not a frozen deployed ABI.

Source: packages/interfaces/src/index.ts. Every amount on the HTTP boundary is an exact decimal string in whole 6-decimal test-token units. Probability is a decimal string. WAD/raw contract fields are explicitly named. Never use JS Number for transaction amounts.

## Provider boundary

ProtocolProvider exposes mode, engines(), markets(engineId), quote(engineId, sortedLegs, budget), trade(owner, quoteId), positions(owner), and claim(owner, positionId). The current provider is a backend-only fixture implementation. Real trade/claim must instead produce wallet transactions via A's SDK; never turn an HTTP endpoint into an unauthenticated server spender.

Quote includes engine address/chain, stateVersion, sorted event IDs/Yes-No sides, mask, side pattern, effective target, payment/fee/total, expiry and every payout/net row. Lowest selected ID is the most significant side bit. Any state change invalidates an outstanding fixture quote.

States: 0 open, 1 closed, 2 resolved. Outcomes: 0 No, 1 Yes, 2 Void; null until final. The current fixture averages its already token-rounded payout rows for Void. A's real contracts must average full-precision purchased-share payouts before rounding once; the fixture is not a rounding oracle for live settlement.

## World capacity proposal

EIP-712 domain: VertigoCapacity, version 1, chainId 11155111, verifyingContract=CapacityGate address.

CapacityVoucher field order:
poolId bytes32; humanId bytes32; wallet address; tier uint8; epoch uint64; maxSpend uint256; expiresAt uint64; nonce uint256.

Current service poolId = keccak256(UTF-8 lowercase engine address). A must adopt this convention or change both issuer and contract fixture together. epoch=floor(Unix seconds/86400); maxSpend=20,000,000 raw units; tier 1 means verified Proof of Human in this implementation. This differs from the source's three-tier numbering and must not be interpreted as Selfie Check.

The server HMACs normalized numeric nullifier + fixed RP/action with stable private salt. It persists one wallet per human and one human per wallet. Proof request nonce is bound to the authenticated wallet/session and consumed after successful upstream verification. Same-wallet verification does not imply allowance reset.

Engineer A adopted this domain, field order, poolId convention, epoch and tier 1 in packages/contracts/src/identity/CapacityGate.sol (2026-11-05), with persistent onchain per-pool and global promotional counters. The voucher is passed as taker instruction data `uint16 length | abi.encode(CapacityVoucher, signature)` after the order fields; see packages/contracts/src/engine/README.md. The voucher wallet must be the wallet calling the router. Verified in local and fork tests only; no deployment yet. Key rotation/domain changes require an explicit migration, not hidden defaults.

## ENS boundary

Direct configured resolver text reads use namehash; setText uses DNS-encoded name bytes. Current keys are in packages/ens/src/index.ts. The UI prepares a transaction, simulates through the wallet, sends only after the user's wallet confirms, and checks the receipt.

Registration, delegated grants, official deployment provenance, proposal encoding and A's proposeFromEns/finalization ABI are not frozen. Do not treat a free-text outcome write in the setup UI as a finalized event. A and B must agree canonical outcome bytes and criteria/engine binding before enabling event finalization.

## Logs and manifests

API exposes WS /ws public snapshot-required notifications and HTTP snapshots. It currently has no chain indexer. A must supply typed TradeExecuted/BlockUpdated/Claimed/EventResolved logs and deployment start blocks. B will add durable log IDs, checkpointing and reorg recovery.

Manifest contract is not yet emitted: A supplies actual Sepolia addresses, code hashes, gate/engine bindings, adapter transaction builder, event definitions and selected upstream versions. Never insert example fixture addresses in a live manifest.

## Engine factory (Engineer A, 2026-11-06)

`VertigoFactory.createSquad(CreateParams{name, ensNode, config, events[], funding})` creates a
privately funded squad engine in one transaction and emits `SquadCreated(index, engine, admin,
positions, ensNode, promotional, funding, name)`. Each event spec fixes `{eventId,
criteriaHash, closesAt, resolver}` before trading. The creator approves `funding` collateral to
the factory first. B links ENS names using `ensNode` and the emitted engine address; the
factory makes no ENS calls. Client: `buildCreateSquadTransaction` and `readSquads` in
`@vertigo/protocol-client/engine`. The public engine is created the same way (owner-only,
promotional). Engine resolution is now per event: `resolve` is accepted only from that event's
resolver.

Upgradeability (2026-11-06): engines and positions are beacon proxies (one upgrade moves all);
`CapacityGate` and `VertigoFactory` are UUPS proxies. Addresses B stores (engine, positions,
gate, factory) are proxy addresses and stay stable across upgrades; read ABIs from
`@vertigo/protocol-client/engine`. Upgrade rights belong to the deployer for the hackathon.

## Registry and admin controls (Engineer A, 2026-11-06)

`VertigoRegistry` (Sepolia `0x3E49b0d52283148C9B6Eb0E9189B52312c653007`, UUPS) is readable by the
app: `members(engine)` / `isMember(engine, wallet)`, `eventText(engine, id)` (verified against
the frozen criteria hash) and `parlaysOf(engine)` featured selections. Invite links are
`/join?e=<engine>&n=<nonce>&x=<expiresAt>&m=<maxUses>&s=<signature>` and are served by the A-owned
admin app (`packages/admin`), or B can call `join(invite, signature)` from the main app.
Engines now also have owner-only `closeAndResolve(id, outcome)`; index `EventResolved` for both
resolution paths.

## Amount-based quotes for the live provider (Engineer A, 2026-11-06)

`ProtocolProvider.quote(engineId, legs, budget)` maps to `quoteByAmount(client, engine, { legs,
amountUsdc: parseUnits(budget, 6), humanId, deadline })` from `@vertigo/protocol-client/engine`.
It returns a schema-0.1.0 `Quote` (live mode, stateVersion, effective target, premium/fee/total,
every payout row) computed with the contract-identical model and verified against the engine's
`previewOrder` at the same block. The API then issues the capacity voucher for the member's wallet
and returns `buildAmountTrade(result, { voucher, signature })` = `{ approve, trade }` for the
wallet to send in order. The router enforces the typed amount as the maximum payment and the
engine enforces the quoted `stateVersion`, so the member never pays more than typed and a moved
price reverts instead of filling worse. Pass `humanId` so the quote is capped by the remaining
daily allowance instead of failing at the gate. Positions: `readPositionsOf(..., { fromBlock:
deployedAtBlock })`; squad metadata: `readSquadMeta`.

## Squad voting and activity feeds (Engineer A, 2026-11-06)

Subjective squad events can name `SquadVoteResolver` (`voteResolver` in the manifest) as resolver.
App screens: `readVote(client, resolver, engine, eventId)` (phase, deadlines, tally, majority,
finalizable outcome, evidence, challenge), `canVote(..., wallet)`, and `voteTransactions.{open,
propose, challenge, vote, finalize}` for the member's wallet. Electors are squad members whose
wallet the gate has bound to a verified human (they traded once with a voucher). Feeds:
`readActivity(client, engine, { fromBlock })` returns ordered trades, claims and resolutions;
`summarizeActivity` gives volume, fees and a per-wallet leaderboard.


## ENS outcome import (Engineer A, 2026-11-06)

`SquadVoteResolver` v2 (same proxy) adds `proposeFromEns(engine, eventId)`, which anyone may send.
It imports `org.vertigo.outcome` and `org.vertigo.outcome.signature` from `event<id>.<squad>`, and
requires the designated proposer's EIP-712 `EnsOutcome` signature. The frozen schema, the checks
and the client helpers (`readEnsOutcomeContext`, `ensOutcomeTypedData`,
`encodeEnsSignatureRecord`, `previewEnsProposal`, `voteTransactions.proposeFromEns`) are in
`docs/ENS_OUTCOME_SIGNATURE.md`.

## Live HTTP amount flow (B, 6 November 2026)

POST /api/live/quote requires the wallet session and {engineId: "mumbai" | "public", legs, budget: "5"}. It rejects nonpositive amounts, scientific notation and more than six decimal places rather than silently rounding. The server obtains humanId from a fresh verified binding; callers do not supply an identity. The result retains schema 0.1.0 quote fields plus the wallet-bound owner, snapshot, expected positionId, raw totalPaymentUsdc, allowance, approve, transaction and matching router quote call. Persisted quote IDs are random and wallet-scoped. Typed amount failures return their codes with HTTP 409.

GET /api/live/positions requires a session and accepts engine and a one-based cursor into current holdings. It returns up to 25 positions and nextCursor, with status and payoutUsdc (null until resolved, otherwise an exact raw six-decimal amount). The reader checks ownership against transfer-log candidates from the deployment block. Claimable rows include a wallet transaction; open/claimed/lost rows have no claim transaction. Registry metadata on /api/live/market includes members, eventText and active parlays. Frozen criteria hashes remain authoritative; registry text does not resolve an event.
