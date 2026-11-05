# Engineer A handoff

The application branch now provides runnable B0 scaffolding, shared proposed types, a fixture flow and integration boundaries. A's math/core/CRE directories were not created or modified.

## Start here

1. Install the root pinned workspace and run pnpm typecheck, pnpm test and pnpm build.
2. Read packages/interfaces/src/index.ts and docs/INTERFACES.md before implementing the live provider/contract client.
3. Keep your pricing in packages/lopmm-core and contracts in packages/contracts. The UI imports no fake pricing algorithm; examples live in protocol-client/src/fresh-book-fixtures.json.
4. Replace fixture reads with the real provider and expose wallet transaction builders for trade/claim. VERTIGO_MODE=live currently fails closed.
5. Publish your manifest and typed client, then integrate the first quote/payment/indexed position together.

## Decisions requiring boundary alignment

- Actual gate/verifier address, EIP-712 domain and poolId hashing.
- Verified tier numbering (B0 tier 1 currently means Proof of Human).
- Raw/WAD amounts, sorted masks/patterns and exact fee-inclusive cost cap.
- Quote version and payout protection.
- Real no-change/clamp correction: no application code claims to resolve Q1.
- Full-precision Void averaging and final-outcome enum.
- Canonical ENS proposal bytes, frozen criteria and finalizer ABI.
- Global promotional accounting versus squad allowance counters.

## Implemented artifacts

packages/interfaces: HTTP/provider types and exact money conversion.
packages/protocol-client: typed HTTP client and three fresh-book cardinality fixtures.
packages/api: Node/Hono server, SQLite document store, fixture provider, wallet challenge/session auth, v4 IDKit server module and WebSocket notifications.
packages/ens: direct reads and DNS-encoded record-write preparation.
packages/web: responsive app, wallet auth, IDKit widget, ENS setup and full fixture trade/claim journey.

No real World credentials, ENS namespace, deployed contracts, token transfers, CRE resolution or live pricing has been demonstrated. Do not submit the fixture preview as sponsor integration evidence.

Local working branch: codex/application. Review shared interfaces before merging your protocol work. No remote push was performed.
