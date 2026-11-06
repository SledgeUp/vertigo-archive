# Vertigo

Prediction positions for friend groups. A shared engine prices one-to-three-leg combinations; every position shows all scenario payouts, including partial matches.

## Live on Sepolia

Trades execute on the official 1inch Aqua registry through a stock SwapVM v1.0.2 router, which runs
our LOPMM engine via the `Extruction` opcode and delivers an onchain position NFT. For the call
path, live addresses and transactions, see
**[docs/1inch/LIVE_INTEGRATION.md](docs/1inch/LIVE_INTEGRATION.md)**. The current status summary is
at the top of [docs/STATUS.md](docs/STATUS.md). Sections below describe earlier stages.

**Uniswap v4 venue.** The same engines also trade through Uniswap v4: a custom-accounting
`beforeSwap` hook ([`VertigoUniswapHook.sol`](packages/contracts/src/adapters/uniswap/VertigoUniswapHook.sol#L174-L211))
moves the trader's payment from the PoolManager into the engine, which mints the position NFT to the
trader; the pool curve never runs. Each engine's owner switches the venue onchain (1inch, Uniswap or
both) with [`setVenue`](packages/contracts/src/engine/LopmmEngine.sol#L305), from the Venues page of
the admin portal. Details and live addresses: **[docs/uniswap/INTEGRATION.md](docs/uniswap/INTEGRATION.md)**; live call trace and end-to-end checks: **[docs/uniswap/LIVE_INTEGRATION.md](docs/uniswap/LIVE_INTEGRATION.md)**.
Positions can be sold back before resolution on both venues: **[docs/SELL.md](docs/SELL.md)**.

**Live app:** https://vertigo-markets.vercel.app · admin https://vertigo-markets-admin.vercel.app ([deployment notes](docs/DEPLOYMENT.md)).
Developer feedback: [FEEDBACK.md](FEEDBACK.md).

## Current build

This branch implements the application-side foundation and a **local reference-fixture preview**. It is not a deployed prediction market.

Working:
- Responsive Explore, Positions and Squad screens; event filters, one-to-three-leg slips and fee-inclusive scenario tables.
- Persistent SQLite demo positions, quote expiry/version checks, spending limits, immutable outcomes, claim-once and Void payout averaging.
- Fresh rounds without deleting earlier positions or results.
- Wallet challenge/signature authentication and HTTP-only sessions.
- World v4 request signing and server verification boundary with wallet/action/environment/nonce checks and persistent person-to-wallet binding.
- Official IDKit widget connected to that boundary when credentials are provided.
- Sepolia ENS direct record reads, DNS-encoded setter transaction preparation and wallet-side permission simulation before a write.
- WebSocket refresh with polling backup, explicit unavailable states and tests.

Not yet working:
- Real LOPMM engine/adapter, live onchain trade/claim and actual collateral accounting. Engineer A owns these.
- A registered ENS squad/member/event namespace, registration/role management, factory-created squad engines and finalizer/voting integration.
- A completed real World proof: this requires your app/RP configuration and a supported test identity.
- CRE deployment/resolution, treasury trading, bot duel, automated live rounds and scoring.

Fixtures use fresh uniform-book examples generated from the supplied section 23 reference. They do not run persistent LOPMM pricing, infer correlations, or validate the source clamp. Every demo action is labeled and has no transaction hash. The graph's links are illustrative.

## Pricing core on this branch

Engineer A's adapter-independent TypeScript WAD model is implemented in
packages/lopmm-core. V1–V3, feasible targets, true no-change previews, all scenario
payouts, Void and bounded grid budget search are tested. A 70-digit independent
Decimal reference agrees across 10,000 seeded trades, including rounded payments
and payouts. The Solidity port adds 10,000 exact TS/Solidity comparisons; see
[Solidity pricing](docs/protocol/SOLIDITY_PRICING.md). A deployed LOPMM engine
is still pending.

The app still uses its visibly labeled reference-fixture provider. Do not silently
replace its quotes without reviewing the provider/contract boundary. Cost is not
generally monotonic under the adopted current-book proportional target path, so
the new budget helper searches documented discrete candidates rather than binary
search. See [pricing policy](docs/protocol/PRICING.md) and
[validation](docs/protocol/PRICING_VALIDATION.json).

The pricing reference tests require Python >=3.11 (standard library only).

## Run locally

Requirements: Node 24 or later and pnpm 11.18.0. Node's built-in SQLite is used; it is currently an experimental Node API.

1. Run `git submodule update --init --recursive`, then `pnpm install --frozen-lockfile`.
2. Optionally copy `.env.example` to `.env` and configure integrations. No credentials are needed for the fixture preview.
3. Run `pnpm dev`.
4. Open http://127.0.0.1:3000 (API: http://127.0.0.1:4000).

Select Yes/No on one to three events, choose a maximum budget of 2 test tokens, preview all outcomes, enable the explicitly labeled sample identity, and record a demo position. Under Positions, publish controlled fixture outcomes and claim. Start a fresh round after resolution; previous positions remain saved.

Data defaults to `packages/api/.data/vertigo.sqlite`. Do not share this file or `.env`. Set DATABASE_PATH to choose another location. Servers bind to loopback by default.

## Checks

- `pnpm check` (all checks; requires Foundry)
- `pnpm typecheck`
- `pnpm test`
- `pnpm build`

## Connect World

In the root .env set WORLD_APP_ID, WORLD_RP_ID, WORLD_RP_SIGNING_KEY and a private stable HUMAN_ID_SALT of at least 32 characters. Choose WORLD_EXPECTED_ENVIRONMENT=staging for the official simulator, production only for production proofs. The configured action is fixed server-side.

Connect/authenticate your browser wallet, then use Verify with World ID. This implementation requests v4 Proof of Human only; legacy proofs and other credential families are intentionally rejected until their semantics are integrated.

The sample demo identity is unrelated to IDKit. It never grants live capacity.

Live voucher signing additionally requires CAPACITY_SIGNER_PRIVATE_KEY, CAPACITY_GATE_ADDRESS and ENGINE_ADDRESS. Without these, a valid World proof can bind identity but returns no signed capacity voucher. The deployed gate must still enforce cumulative spending and the shared subsidy policy. See docs/INTERFACES.md before wiring A's contracts.

## Connect ENS

Set RPC_URL to a Sepolia RPC, ENS_RESOLVER_ADDRESS to your actual resolver instance, and ENS_PARENT_NAME if owned. The UI resolves records through the Universal Resolver, checks the actual resolver against the configured squad instance, and can read records and simulate/publish a permitted setter transaction from the connected wallet. It does not register names or claim a configured address is an official v2 deployment merely because code exists there.

For a read-only CLI trial, set ENS_NAME and run `pnpm --filter @vertigo/ens inspect`.

## Integration and handoff

Read docs/HANDOFF_A.md and docs/INTERFACES.md. API defaults to VERTIGO_MODE=fixture. Setting live explicitly disables demo mutations and fails real protocol requests with PROTOCOL_NOT_CONFIGURED until A's provider is connected. It never silently falls back to fixtures.

The root plans remain the product reference; implementation progress is in docs/STATUS.md. No production hosting, blockchain deployment, account creation or external submission was performed.

## Trust and attribution

World verifies the credential; the backend is a trusted allowance signer. ENS serves names/permissioned records; it does not establish event truth. Live contract settlement remains authoritative after integration. No analytics or remote font assets are included.

Original project-specific planning predates implementation and is preserved in the repository. Both humans must accurately disclose preparation, reused components and AI assistance under event rules. See docs/AI_USAGE.md and docs/REUSED_COMPONENTS.md.

## Reconciled protocol workspace

Engineer A's Foundry project, pure math/CRE/bots package boundaries, structure checker, protocol design and CI are preserved. See CODEBASE_PLAN.md and REPO_STRUCTURE.md. The combined toolchain is Node 24+ / pnpm 11.18.0 because the implemented local API uses Node SQLite. Web routes follow src/app. Run pnpm check for structure, compatibility pins, types, application/client tests, package/web builds and Foundry tests.

A's newer commits add real pinned Aqua/SwapVM smoke contracts and compatibility tests, plus a Sepolia-only deployment script that has not been broadcast. These are separate from the app's fixture provider and do not implement LOPMM pricing. See COMPATIBILITY_PLAN.md, docs/SPIKE.md and docs/1inch/README.md. Protocol SDKs use a dedicated @vertigo/protocol-client/aqua entry; the application HTTP client remains the main entry.

## World/ENS setup in progress

The local ignored .env holds the identity salt; keep it stable and private. Add WORLD_APP_ID, WORLD_RP_ID and WORLD_RP_SIGNING_KEY from the Vertigo app's World ID 4.0 registration at https://developer.world.org. Never share the signing key in chat. WORLD_ACTION remains vertigo-capacity-v1; actions scope uniqueness and must not change between checks. Production needs a usable Proof of Human credential. Neither engineer currently has one, so use an eligible tester or complete Orb verification before claiming a production success. Official simulator checks use WORLD_EXPECTED_ENVIRONMENT=staging and do not prove a real human identity. Keep production and test environments separate. No capacity gate/engine or wallet private key is needed just to verify identity.

ENS registration steps and the current public preflight result are in docs/ENS.md. The Sepolia parent is now registered and locally configured; the first squad chain metadata write is confirmed on Sepolia, while delegated permissions and a real World proof remain pending.

## Live Sepolia user flow

The local .env is configured for live mode after checking deployments/11155111.json and the rotated API signer. To reproduce on another machine, set VERTIGO_MODE=live, RPC_URL, CAPACITY_GATE_ADDRESS and ENGINE_ADDRESS from the reviewed manifest, plus the existing private capacity and World credentials. Keep the identity salt stable. Live mode uses a separate trading panel and never falls back to fixtures.

Connect/authenticate a Sepolia wallet, complete a fresh World verification (staging simulator for this test build), choose Mumbai/Public, mint test collateral if needed, select 1–3 event sides, enter an amount to spend (up to six decimal places), and fetch a real quote. The API uses the verified member’s remaining daily allowance. The UI displays the actual total, fee, unused-amount warnings and every payout/net amount. Approve the exact amount if needed, then confirm the purchase. Refresh owned positions to read the resulting NFT. Existing allowance survives an expired quote, so get a new quote rather than repeating approvals. A successful purchase can be re-verified without resending it if the API RPC lags.

Claims simulate before sending and are available only to the NFT holder after every selected leg resolves. The admin portal and designated event resolver handle event outcomes separately. Existing metadata/ENS permissions remain accessible. Current position discovery reads NFT transfer logs from the deployment block, checks current ownership, and returns 25 held positions per page with open/claimable/claimed/lost status and the exact resolved payout. It is not yet a durable event indexer. Squad descriptions, member counts and shared slips come from the deployed registry.


## Squads in the main app

Open Squad after connecting and signing in. Create a pool with a name, funding, 1–8 clear event criteria and a close time. Mint valueless test funding if needed, then approve funding, create, publish the event descriptions and register creator membership through your wallet. Interrupted setup can be resumed without redeploying. Optional ENS linking requires an existing name whose records your wallet can update; the app does not register names or overwrite another pool's existing record.

Select the squad, then use Trade the selected squad to quote/buy/claim from that pool. Under Manage squad, admins can sign invitations, add/remove members, revoke invite nonces, publish shared slips and define unused event slots. Invitation links open /join in this app; the invited wallet connects and confirms one join transaction. Registry membership is public and does not restrict who can trade a funded pool. The assigned resolver can finalize a closed event from Squad using its frozen criteria. Friends use Refresh owned positions to claim payable results. World verification is still staging and required for trading capacity, not membership alone.


## Signed ENS outcome proposals

In live mode, open Squad → Propose an outcome through ENS and choose a vote-enabled event in a bound squad (currently Mumbai). The designated proposer signs the exact Yes/No and evidence URI, publishes both outcome and signature records, and checks canonical read-back. Publication is allowed before close once the vote is open. After close, refresh and review the contract preview, then Submit to vote within ten minutes. The app checks the stored import snapshot after confirmation. Shared-resolver permissions still cover every served name; signed authorization prevents forged outcomes, not record overwrites. The existing admin portal provides challenge/vote/finalize. Existing wallet-resolved events cannot be switched to the vote resolver. At least three distinct gate-verified staging identities are needed to open a squad vote; no production World verification is claimed.


## World ID iOS Sandbox

The local application now uses WORLD_EXPECTED_ENVIRONMENT=sandbox for the TestFlight Sandbox app, following partner-booth guidance. Sandbox is accepted by both the client and server, using the existing app/RP credentials, action, identity salt and https://developer.world.org/api/v4/verify/<rp_id> endpoint. Refresh the browser and start a fresh World verification request; open it in the Sandbox app. This is a non-production proof. Old staging bindings remain saved and cannot grant Sandbox capacity without a fresh matching proof. Existing one-person/one-wallet binding rules and onchain allowance counters remain enforced; use the unbound wallet for the third-member test. Production and staging remain supported as explicit alternative configurations.
