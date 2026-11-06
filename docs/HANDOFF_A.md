# Engineer A handoff

Event-4 setup received and independently verified on 6 November at 19:33 IST.
The corrected criterion, close 1793980908, proposer, three electors and setup
receipts match. The earlier request to create a replacement event is fulfilled.
B's next action is user-signed ENS publication before close, then import from
21:31:48 to 21:41:48 IST and a main-app voting/claim demonstration. No additional
deployment or member setup is requested. See `docs/ens/mumbai-event4-setup-validation.json`.

## Main-app voting integration — 6 November 2026

B has implemented open/propose/challenge/vote/finalize in the main Squad tab,
alongside the signed ENS panel. Squad creation and additional events can now use
the deployed voting resolver. Existing contracts and addresses are reused; no
additional contract implementation or upgrade is needed for these controls.
The API simulates each authenticated wallet action and verifies exact receipts.
Positions refresh after finalization; winning and zero-payout positions settle.

An isolated Sepolia fork passed the HTTP API lifecycle, signed ENS import through
the real resolver, a challenged two-of-three majority, exact positive and zero
claims, an unchallenged result and both timeout-to-Void paths. Reproduction:
`packages/api/scripts/check-voting-fork.mts`; evidence:
`docs/ens/main-app-voting-fork.json`; user guide: `docs/MAIN_APP_VOTING.md`.
No public write was performed and no new World proof was verified in that test.

For the public demonstration, the remaining request is the corrected event
described at the end of this handoff, with its exact criteria, close time and
setup receipts. Keep event 3 and existing routing unchanged. B's owner and second
wallet can challenge/vote directly in the main app; A can use it or the admin
portal for the third elector. An unchallenged proposal needs no ballots; the
challenged demo needs two matching votes out of the frozen three. Existing World
Sandbox configuration and the capacity signer should not be recreated.

Current handoff — 6 November 2026: PR #9 is integrated locally with the app/API. Use the latest sections below; early scaffold notes are historical. Existing capacity signer, ENS records and deployments are preserved.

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

## Live user flow update — 6 November 2026

B now imports @vertigo/protocol-client/engine and its SDK-compatible createEngineReadClient RPC factory. Backend quotes select only manifest-listed Mumbai/public engines and verify signer/pool/gate/router/collateral/positions/ENS bindings. A fresh World proof is required for pool-specific vouchers. The user completed Mumbai UI purchase 0x40abcf2c6700f11733fec17f6228437135d30f09a4b45bda2d0663c60decec00, position #1 owned by 0x034501cA001DcD286D9705AdaFbA21416c7734A0. Claim UI is wired and disabled until onchain resolution. Please preserve the existing API signer and ENS records. Remaining integration work includes resolver-driven settlement evidence and a durable chain indexer; current ownership scans are paginated direct RPC reads.


## Amount-based app handoff — 6 November 2026

B now calls quoteByAmount with the authenticated member's humanId and exact six-decimal budget. The API issues the existing wallet-bound voucher, uses buildAmountTrade and validates the matching router quote before persistence. The frontend takes only an amount, displays actual spend/fees/warnings/all payout rows, and sends approve then trade through the selected wallet. Typed amount/allowance failures are handled. Current ownership/status/exact payout uses readPositionsOf from manifest.deployedAtBlock; registry member counts, event text and active shared slips use readSquadMeta.

Read-only Sepolia proof: typing 5 on open Mumbai event 1 Yes produced total 4.99104, payouts No=0 / Yes=9.716298. Existing staging identity and API voucher passed the deployed router. See docs/live/amount-quote-sepolia.json. This is a simulation; no public amount-based trade has been claimed. Existing Mumbai position #1 is now claimable for 0.4 test tokens; a read-only claim simulation passed. User wallet signatures remain required for both purchases and claims.

Small SDK fix included: public RPC nodes differed by one head block, causing readPositionsOf to fail eth_getLogs. Its final log chunk now uses toBlock='latest'; earlier chunks keep explicit bounds and ownerOf still checks holdings. A regression test covers the head mismatch. Full workspace validation passed, followed by the updated client tests and app/API types (284 tests across the validated suites; four optional skips). No new signer or namespace setup is needed.


## Confirmed public amount purchase and settlement handoff — 6 November 2026

First amount-based UI purchase is verified on Etherscan and directly on Sepolia: 0xcd1b93e5912d2709eec2f1dfe742ad68ab011e9ba133414974a4ea06711c09e7, block 12072336. Mumbai position #2, owner 0x034501cA001DcD286D9705AdaFbA21416c7734A0, event 1 Yes, typed amount 5, total paid 4.99104 including 0.014929 fee. Exact saved-quote calldata and onchain payout rows match (No 0 / Yes 9.716298). API confirmed-trade persistence is present.

The user also successfully claimed earlier position #1: 0x1c3516359d57f459ec9d0711561fcd263ceacf0f82ecf5a4b590656ef200ac70, block 12072328, exactly 0.4 test tokens transferred to the holder. Claim event, token transfer and position claimed state independently verified. Evidence: docs/live/first-amount-ui-purchase-sepolia.json.

Next joint step: event 1 is still unresolved. Use its real frozen criteria through the existing admin/resolver flow, then the holder can claim #2 if payable and we can verify that settlement. Preserve the current namespace, signer and deployed proxies. No setup needs repeating. App integration and public evidence are included in this reconciliation.


## Corrected ENS demo event request — 6 November 2026

Event 3 setup receipts, three electors, ENS context and the main-app view are confirmed. Its import preview currently returns OutsideWindow as expected before close. Its frozen question, however, requires importing before close while the resolver rejects import before close. The user chose a new event rather than a No demonstration on event 3.

Please use event 4 if free (otherwise report the free ID so the event-name wording can be updated), with this exact ASCII criterion:

Will both ENS records for event4.mumbai.vertigo-mumbai-2026.eth (org.vertigo.outcome and org.vertigo.outcome.signature) be published before this event closes, with the signature valid for the designated proposer and matching outcome payload?

Criteria hash for that exact event-4 string: 0xe78155ad7774f7f42a23c01cdd6b33d759dcc61698ab17253ebdb21ed3c87795.

Keep Mumbai engine and the current vote resolver. Keep proposer 0x034501cA001DcD286D9705AdaFbA21416c7734A0 and the same three gate-bound member wallets. Close two hours after the new setup. Publish matching text and open the vote before close. Preserve event 3, existing positions, bindings and ENS routing. Return the event ID, criteria hash, exact closesAt/import deadline in UTC and IST, and setup receipts. This tests publication before close and import after close without contradicting the question. No new event or proposal was broadcast by B.
