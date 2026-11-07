# Vertigo on Uniswap v4

**Verified end to end on Sepolia: see [LIVE_INTEGRATION.md](LIVE_INTEGRATION.md)** (live call trace, wiring checks, trade → resolve → claim).

## Public main-app purchases confirmed — 6 November 2026

Both venue checks passed on Mumbai, trading event 2 Yes from
`0x860eA021187e82547C84D71EA8a02Fd21B0e03d2`:

- [1inch purchase](https://sepolia.etherscan.io/tx/0x6852ce4bd70229df8e92e591b88b1176e0f93a29abbc5f036b4c2b00370aaf13): position #5, 1.998131 test tokens, block 12077634.
- [Uniswap v4 purchase](https://sepolia.etherscan.io/tx/0xfe4e8b7d750a6e9d2d1b0e4f1b0fa003d6387e54ba9f5620252c65d4f5679f09): position #6, 1.996439 test tokens, block 12077656.

Successful receipts, correct venue destinations, Mumbai TradeExecuted logs,
matching wallet collateral debits and current NFT ownership were independently
checked. Engine state versions advanced to 4 and 5. Saved evidence:
`docs/uniswap/public-venue-trades-sepolia.json`. These are public transactions,
separate from the local fork tests below.

Vertigo's prediction engines now take trades through **Uniswap v4** as well as 1inch Aqua/SwapVM.
A swap on a Vertigo v4 pool *is* a prediction trade. A custom-accounting hook hands the payment to
the squad's engine, the engine prices the bet and mints the position NFT to the trader, and the
pool curve never runs. Each engine's operator picks the venue onchain: 1inch, Uniswap or both.

Network: **Ethereum Sepolia (11155111)**. The hook and the engine implementation are verified on
Etherscan.

## Where the integration lives in the code

| What | File and lines |
| --- | --- |
| Hook: `beforeSwap`, the custom-accounting trade | [`VertigoUniswapHook.sol` L174–211](../../packages/contracts/src/adapters/uniswap/VertigoUniswapHook.sol#L174-L211) |
| Hook: the trader is the router's `msgSender()` | [`VertigoUniswapHook.sol` L186](../../packages/contracts/src/adapters/uniswap/VertigoUniswapHook.sol#L186) |
| Hook: collateral moved from the PoolManager to the engine | [`VertigoUniswapHook.sol` L206](../../packages/contracts/src/adapters/uniswap/VertigoUniswapHook.sol#L206) |
| Hook: zero-output delta (`toBeforeSwapDelta(+payment, 0)`) | [`VertigoUniswapHook.sol` L210](../../packages/contracts/src/adapters/uniswap/VertigoUniswapHook.sol#L210) |
| Hook: one pool per engine, created only by the hook (`registerEngine`) | [`VertigoUniswapHook.sol` L117](../../packages/contracts/src/adapters/uniswap/VertigoUniswapHook.sol#L117) |
| Engine: the venue switch `setVenue` | [`LopmmEngine.sol` L305](../../packages/contracts/src/engine/LopmmEngine.sol#L305) |
| Engine: 1inch path blocked in Uniswap-only mode | [`LopmmEngine.sol` L323](../../packages/contracts/src/engine/LopmmEngine.sol#L323) |
| Engine: `tradeFromHook` | [`LopmmEngine.sol` L355](../../packages/contracts/src/engine/LopmmEngine.sol#L355) |
| Engine: sell-back from the hook (`sellFromHook`), see [SELL.md](../SELL.md) | [`LopmmEngine.sol` L367](../../packages/contracts/src/engine/LopmmEngine.sol#L367) |
| Engine: the shared trade core used by both venues | [`LopmmEngine.sol` L411](../../packages/contracts/src/engine/LopmmEngine.sol#L411) |
| Client: Universal Router `V4_SWAP` builder | [`protocol-client/src/uniswap.ts`](../../packages/protocol-client/src/uniswap.ts) (`buildUniswapTrade`, `encodeV4SwapInput`) |
| Fork tests against the live PoolManager and Universal Router | [`test/integration/UniswapHookFork.t.sol`](../../packages/contracts/test/integration/UniswapHookFork.t.sol) |
| End-to-end check of the client transactions | [`protocol-client/scripts/e2e-uniswap-fork.mjs`](../../packages/protocol-client/scripts/e2e-uniswap-fork.mjs) |
| Admin switch (Vertigo Command, Venues page) | [`admin/src/components/Venues.tsx`](../../packages/admin/src/components/Venues.tsx) |

## How one Uniswap trade works

```mermaid
sequenceDiagram
    autonumber
    actor U as Trader
    participant UR as Universal Router
    participant P2 as Permit2
    participant PM as v4 PoolManager
    participant H as VertigoUniswapHook
    participant E as LopmmEngine
    participant G as CapacityGate

    U->>UR: execute(V4_SWAP: SETTLE, SWAP_EXACT_IN_SINGLE, hookData = trade args + voucher)
    UR->>P2: transferFrom(trader → PoolManager, exact payment)
    UR->>PM: settle (router is credited the payment)
    UR->>PM: swap(pool, exact-in = payment)
    PM->>H: beforeSwap(router, key, params, hookData)
    H->>UR: msgSender() → trader
    H->>PM: take(vTEST, engine, payment)
    H->>E: tradeFromHook(trader, hookData, payment)
    E->>E: venue on? stateVersion fresh? events open? price == payment? reserve covers payout?
    E->>G: consume(trader, payment, voucher)
    E->>E: update LOPMM books, mint position NFT to trader
    H-->>PM: BeforeSwapDelta(+payment, 0): input consumed, no output, curve skipped
    Note over U,G: Every delta nets to zero. Any failed check reverts the whole transaction.
```

## Design decisions

- **Custom accounting with no curve.** The hook consumes the trader's full exact-input amount in
  `beforeSwap`. v4 then swaps a remaining amount of 0, and `Pool.swap` returns early: no liquidity,
  no price change, no LPs. The pools exist to route trades into the engine.
- **The payment must be settled before the swap.** The router's action list is `SETTLE` then
  `SWAP_EXACT_IN_SINGLE`, so the PoolManager already holds the collateral when the hook `take`s it
  into the engine. That lets the engine's reserve check use its real balance.
- **The output is the position NFT, minted directly.** A bet is unique, so it can't be a fungible
  v4 output. The pool pairs vTEST with the engine's position token for identity only; the output
  delta is 0, and the engine mints the NFT straight to the trader.
- **Real trader identity.** The hook trusts only allowlisted Universal Routers and asks them
  `msgSender()`. The World ID allowance (CapacityGate) is therefore charged to the wallet that
  actually paid, never to a router or a third party.
- **Exact price, no slippage room.** The quote binds `stateVersion`, and the engine requires the
  price to equal the paid amount exactly. If anyone trades first, the swap reverts and the trader
  gets a fresh quote.
- **Locked-down pools.** `beforeInitialize` lets only the hook create pools with itself as the
  hook. `beforeAddLiquidity` always reverts.
- **One engine, two venues.** 1inch's `extruction` and Uniswap's `tradeFromHook` share one private
  `_trade` core: the same pricing, reserve, gate and NFT. With both venues on, they share one book.
  A stale quote on one venue fails on the other.

## The venue switch

**Only the operator chooses the venue.** It's done in the admin portal, and members never see or
pick one. The backend reads the engine's onchain mode for every quote: Uniswap-only engines get a
Universal Router transaction, and every other engine gets the 1inch transaction. Any venue a client
sends is ignored.

`engine.venueMode`: **0** = 1inch only (the default, so behaviour before the upgrade is unchanged),
**1** = Uniswap only, **2** = both. It's set by the engine owner through `setVenue(mode, hook)`,
from the **Venues** page of Vertigo Command or the engine drawer on the Command globe. The engine
enforces it: `extruction` reverts `VenueDisabled` in mode 1, and `tradeFromHook` reverts in mode 0.

## Live on Sepolia

| What | Address or transaction |
| --- | --- |
| VertigoUniswapHook (flags `0x2888`, sell-capable since 2026-11-07) | [`0xDeC8924f6668e00bFa6114823F13f9B9F42AE888`](https://sepolia.etherscan.io/address/0xDeC8924f6668e00bFa6114823F13f9B9F42AE888#code) (previous: `0x00470d…E888`) |
| Uniswap v4 PoolManager (official) | [`0xE03A1074c86CFeDd5C142C4F04F1a1536e203543`](https://sepolia.etherscan.io/address/0xE03A1074c86CFeDd5C142C4F04F1a1536e203543) |
| Universal Router (official) | [`0x3A9D48AB9751398BbFa63ad67599Bb04e4BdF98b`](https://sepolia.etherscan.io/address/0x3A9D48AB9751398BbFa63ad67599Bb04e4BdF98b) |
| Initial venue-aware implementation (current: [`0x88ab…324a`](https://sepolia.etherscan.io/address/0x88abdE07ACFBd32181e0022A65EC08b85888324a#code), with sells and graded payouts) | [`0xA5154AB269c2F32243Ab87A31c09D92E96788d84`](https://sepolia.etherscan.io/address/0xA5154AB269c2F32243Ab87A31c09D92E96788d84#code) |
| Engine beacon upgrade | [`0x40f8…462b`](https://sepolia.etherscan.io/tx/0x40f8133643fc48fb099e64ac4b76717360b4edc312be1f3f14a9e13a9724462b) |
| Hook deployment (CREATE2, mined address) | [`0xf49a…9f4b`](https://sepolia.etherscan.io/tx/0xf49ab33d963a07273256f3900d966074f2793b7e284d6f1a8702fbae33309f4b) |
| Mumbai pool registered | see `uniswap.transactions` in [`deployments/11155111.json`](../../deployments/11155111.json) |
| Mumbai switched to both venues | [`0x665c…24da`](https://sepolia.etherscan.io/tx/0x665cc054dbd3087923d5e8c350a2881c45c4f097fca14df905a1b237668424da) |
| **Live Uniswap v4 trade from the app** (Universal Router → PoolManager → hook → engine; position NFT #6 to the trader) | [`0xfe4e…9f09`](https://sepolia.etherscan.io/tx/0xfe4e8b7d750a6e9d2d1b0e4f1b0fa003d6387e54ba9f5620252c65d4f5679f09) |
| Live 1inch Aqua trade on the same engine right before it (NFT #5); `stateVersion` 4 → 5 → 6 shows the shared book | [`0x6852…af13`](https://sepolia.etherscan.io/tx/0x6852ce4bd70229df8e92e591b88b1176e0f93a29abbc5f036b4c2b00370aaf13) |
| Live switch test: Uniswap only, then back to both | [`0xf228…24f3`](https://sepolia.etherscan.io/tx/0xf228344aa02807bd231ddc6edc10ede317c59e0e6376c1b5215a103ad38224f3) → [`0x9d7f…5cb0`](https://sepolia.etherscan.io/tx/0x9d7f134145f8068325b76078de0f42d5f56cbb05247dd8ad55dca357ea025cb0) |

Pool IDs per engine are in `deployments/11155111.json` under `uniswap.pools`.

## Verify it

```sh
cd packages/contracts
SEPOLIA_RPC=<rpc> forge test --match-contract UniswapHookForkTest -vv   # 10 tests on the live contracts
```

The fork test covers:
- a trade through the Universal Router: the NFT goes to the trader and the pool price is unchanged
- 1inch and Uniswap trades in sequence on one book
- a wrong payment and a stale quote
- each mode blocking the other venue
- direct calls to the hook or engine, and an untrusted router
- outsiders creating pools or adding liquidity

`scripts/e2e-uniswap-fork.mjs` sends exactly the transactions the app builds through the live
Universal Router on an anvil fork.

## Honest notes

- vTEST is a valueless test token. The deployer owns the hook, the engines and the upgrade keys
  for the hackathon.
- The fork tests and the e2e script use a signer that exists only inside the fork. The live trades
  above used the real World ID voucher from the backend.
