# Engineer A handoff

The reconciled workspace combines A's protocol/math/CRE/bot scaffolds with B's runnable application, shared proposed types, fixture flow and integration boundaries. Both histories are preserved. A's Aqua/SwapVM smoke implementation is also preserved; the production LOPMM engine is the next step.

## Start here

1. Use Node 24+ and pnpm 11.18.0, install the root pinned workspace and run pnpm check (Foundry is also required).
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

Shared integration branch: main. Web routes are in packages/web/src/app. Review the draft interfaces together before implementing the real contract boundary. Root environment names CAPACITY_GATE_ADDRESS and CAPACITY_SIGNER_PRIVATE_KEY replace the scaffold-only ALLOWANCE_GATE_ADDRESS and VOUCHER_SIGNER_PRIVATE_KEY names.

Protocol SDK helper: import buildAquaSwapTransaction from @vertigo/protocol-client/aqua. The root client entry remains the application HTTP client. Protocol viem 2.48.4 and its SDK patch are preserved separately from app viem 2.57.16. pnpm check runs both engineers’ checks, including actual Foundry smoke tests.

## Solidity pricing handoff

The pure quoter and selected-book libraries are implemented under
packages/contracts/src/lopmm. See protocol/SOLIDITY_PRICING.md for numeric bounds,
ordering and reproducible parity validation. These caller-supplied state previews
are not authenticated quotes. Keep the application fixture provider until the
stateful engine, collateral protection and custom SwapVM execution are reviewed
and integrated. No deployed engine ABI or live quote endpoint is supplied yet.
