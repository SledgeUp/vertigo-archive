# Vertigo implementation status

Updated 5 November 2026. Reconciles application commits ee491c2/0cdadd1 with Engineer A's main commits through 115be04. Shared application schema: 0.1.0; contract ABI/signing remains draft and needs joint review.

## Working application

- Next.js Explore, Positions and Squad screens, one-to-three-leg slips and all-scenario payout tables.
- Labeled reference-fixture trading and claims, SQLite persistence, stale/expired quote rejection, spending bounds, immutable results, claim ownership/replay checks, Void averaging and fresh rounds preserving prior positions.
- Wallet signature authentication and expiring HTTP-only sessions.
- World v4 signing/verification boundary, wallet/action/environment/signal checks, consumed nonces and persistent person-to-wallet binding. Configurable official IDKit widget; real portal/device proof is still pending.
- Configured ENS resolver reads and DNS-encoded setter preparation, wallet permission simulation and receipt checks. Owned namespace registration/delegation and real transactions are still pending.
- Public WebSocket invalidations with polling backup. Chain log indexing remains pending.

## Working protocol spike

- Exact Aqua, SwapVM, forge-std and solidity-utils submodules, OpenZeppelin 5.4.0 and pinned SDKs. Revisions, compiler/remappings and SDK ESM patch checked by pnpm check:compatibility.
- Test collateral, isolated maker vault, fixed-premium/maximum-payout Aqua smoke app and one-time delayed claims. Its synthetic resolver is controlled by a trusted test operator.
- Real stock SwapVM token-pair quote/swap plumbing, failure rollback and SDK-to-Solidity calldata fixtures. The builder is available from @vertigo/protocol-client/aqua; the root client entry remains the application HTTP client and does not load the SDK.
- Sepolia-only smoke deployment script prepared; no public broadcast. See SPIKE.md and docs/1inch for source evidence.

These contracts are independent of the app's fixture provider. They do not implement live LOPMM prices, prediction positions or production event resolution.

## Remaining gates

- Jointly review the real provider/contract boundary: amounts, masks/order, quote state and payout protection, gate/domain, vouchers, manifests and event finalization.
- Correct and independently test Q1/no-change targets and monotonic budget search; implement the pricing reference, V1–V3 and 10,000 valid parity cases.
- Meaningful position representation/custom LOPMM SwapVM execution. Stock v1.0.2 rejects zero output; the passing token-pair test is plumbing only.
- Production engine, collateral reserves, shared allowance gate, isolated squad factory and live wallet trade/claim integration.
- Real World proof and funded allocation accounting; ENS squad/member/event namespace and expiry/delegation evidence; CRE receiver/workflow and subjective voting/Void.
- Treasury, automation, bots and scoring follow the working trading loop.

No entire M0–M8 milestone is complete solely because scaffolds or plumbing compile. Live mode fails closed until a real protocol provider is connected.

## Shared setup

Node 24.18.0 and pnpm 11.18.0 are pinned for the SQLite application and CI; Foundry is pinned to 1.9.0. Compiler: solc 0.8.30, Cancun, optimizer 700, viaIR and A's upstream Yul sequence. Protocol viem stays at 2.48.4; app/ENS viem stays at 2.57.16.

Initialize recursive submodules, install with the frozen lockfile, then run pnpm check. pnpm dev starts loopback web 3000/API 4000. World/ENS need actual root .env configuration; no secrets were created or printed. CAPACITY_GATE_ADDRESS/CAPACITY_SIGNER_PRIVATE_KEY are the application environment names, replacing the original scaffold's allowance/voucher aliases.

## Verification

Application: 22 tests across six suites. SDK/client: three tests. Foundry: 16 local tests, with one network-dependent Sepolia fork test skipped unless SEPOLIA_RPC is supplied. A separately recorded a passing official-registry fork at block 12,070,394; this reconciliation does not present that as a new public transaction. See SPIKE.md for the original evidence.

Frozen installation and the full pnpm check passed after reconciliation on Node 24.18.0, pnpm 11.18.0 and checksum-verified Foundry 1.9.0: 41 tests passed, one optional fork test skipped. The check includes dependency/source pins, TypeScript, Foundry formatting, Solidity compilation and production web/package builds. A production smoke check rendered the moved src/app page and verified the API proxy with temporary fixture data. Prior browser checks at 390px and 1440px found no horizontal overflow and verified the fixture trade/resolve/claim/round journey; screenshot: docs/screenshots/first-build.jpg.

Upstream submodule tests are excluded from the application Vitest runner; the protocol's own Node and Foundry suites run separately. No public deployment, real World/ENS proof or completed LOPMM trade has been demonstrated. Shared main is the integration branch; both engineers' histories are retained without force-pushing.

## ENS parent registration follow-up

User registered vertigo-mumbai-2026.eth. Sepolia ETHRegistry ownership matches 0x034501cA001DcD286D9705AdaFbA21416c7734A0; its resolver is 0xFb1dbd6d6a93cB1724909D4C8A2370FfbfA91ed6. Parent and mumbai wildcard record reads succeed through the running API. A proposed org.vertigo.chain=11155111 write simulates successfully for the owner and reverts for an unrelated wallet. No record-write transaction was broadcast; wallet confirmation is next. Evidence: docs/ens/namespace-sepolia.json. Five ENS helper tests and ENS/web type checks passed for this follow-up. World credentials are locally loaded with successful request signing; no actual World proof has completed.

The first ENS squad metadata write is now confirmed: 0x5d15cb0ed0eb082648fd14fc6a8721bfa18c266ced079fd3a79b3a6a022496ac succeeded at Sepolia block 12071003. org.vertigo.chain on mumbai.vertigo-mumbai-2026.eth reads back as 11155111 through ENS resolution. See docs/ens/record-chain-sepolia.json. World proof completion and ENS delegated roles remain pending.

## World status follow-up

The local database now contains a real WorldService identity binding for the ENS owner wallet (confirmed without exposing identity/nullifier values). That binding is written only after upstream proof acceptance. The app was configured for staging during this flow; the earlier stored binding lacks per-proof environment/time metadata, so the status API deliberately reports those historical fields as unknown rather than inventing them. No production proof is claimed.

Added an authenticated World status endpoint and a separate persistent World-status display for the connected wallet; the sample demo identity label is explicitly unrelated. New successful verifications store environment, RP/action and verification time. Status lookups do not disclose the internal human identifier. Nine targeted World/API tests and API/web type checks passed. ENS permission delegation/revocation remains next.
