# Selling positions back before resolution

A holder can sell a **single-event** position back to its engine while the event is open, on
either venue. The sale is priced by the engine's own book, pays the holder in collateral, releases
the position's reserve and closes the position (it can no longer be claimed).

Network: Ethereum Sepolia (11155111). Live since 2026-11-07; all new contracts are verified.

## How a sale is priced

A single-event purchase adds exactly one delta to that event's book, and the position stores it as
its payouts. Selling removes those shares from the same book: the LMSR inverse of the purchase.

- Refund = `cost(book) - cost(book - payouts)`, rounded down to collateral units, less the fee
  (rounded up). Because `cost(q) - cost(q - x) <= max(x)`, a refund never exceeds the position's
  reserved maximum payout, so every other position stays covered.
- A buy followed by an immediate sale returns the premium less both fees; a 256-run fuzz test checks
  a round trip never profits. If others moved the price toward your side, the sale pays more.
- Sales that would push the price below the probability floor are rejected.
- **Multi-event positions are held to resolution.** Their purchase is spread over lower-order books
  that their stored payouts cannot be split back into, so they have no exact inverse.

The math lives in `LopmmEngineLens.previewSell`; `LopmmMarket.applySale` in `lopmm-core` applies the
identical book update so price history replays sales exactly.

## The two venues

| | 1inch Aqua / SwapVM | Uniswap v4 |
| --- | --- | --- |
| Swap | Exact-in of the position (amount = its ID) for collateral on the engine's shipped Aqua strategy | `SWAP_EXACT_OUT_SINGLE` of exactly the refund in collateral, then `TAKE_ALL` |
| Approval | Position approved to the AquaSwapVMRouter | Position approved to the engine |
| NFT path | Router pulls it, Aqua pushes it to the engine | Engine takes it from the seller inside `beforeSwap` |
| Refund path | Engine approves Aqua for exactly the refund during the swap; Aqua pulls it to the seller (no standing allowance) | Engine pays the refund into the PoolManager; the hook's delta hands it to the swapper with zero input |
| Protection | Taker data carries the expected `stateVersion`; router min-out threshold | Exact refund must match; trader is the trusted router's `msgSender()` |

Both paths run the same engine core (`_sell`): holder check, open event, single-event check,
lens pricing, book update and version bump, reserve release, `markSold`, payment. The venue switch
applies: Uniswap-only engines refuse Aqua sales and 1inch-only engines refuse hook sales.

Sold positions stay in the engine with `claimed = true` and a `sales(id)` record (state version,
time, refund) on the positions contract, so the app lists them as "Sold" and charts replay them.

## Live evidence (Sepolia)

Mumbai squad engine, event 1, 2 vTEST each, from `scripts/demo-sell.mjs` (operator demo wallet,
labelled demo human ID):

| Venue | Position | Paid | Refund | Buy | Sell |
| --- | --- | --- | --- | --- | --- |
| Uniswap v4 | #14 | 1.990112 | 1.978205 | [`0x205e…52c8`](https://sepolia.etherscan.io/tx/0x205ef5b0e3c3e22242495823dfea70728bb4f0102fbc8f383fd5b616262152c8) | [`0xef87…6431`](https://sepolia.etherscan.io/tx/0xef87a830d3923e4bd553c85d380e4b08a726418bca44e1026be5410c4d216431) |
| 1inch Aqua | #15 | 1.990112 | 1.978205 | [`0xfc31…be54`](https://sepolia.etherscan.io/tx/0xfc31a0ceff10b033035cca7384b4eb6d216907b2368ccd548911374b1445be54) | [`0x1781…cea1`](https://sepolia.etherscan.io/tx/0x1781091733a424ea0c29eafc03c5a503d85df9a6417e2d4732dc34e75296cea1) |

| Contract | Address |
| --- | --- |
| LopmmEngineLens (sell rollout; current: [`0xde02…0093`](https://sepolia.etherscan.io/address/0xde028db7608312F3b37A17bC0d8c924A61800093#code)) | [`0xc88F…22f7`](https://sepolia.etherscan.io/address/0xc88F9d760A220a91a37B1E7f62b497133B5122f7#code) |
| LopmmEngine implementation (sell rollout; current: [`0x88ab…324a`](https://sepolia.etherscan.io/address/0x88abdE07ACFBd32181e0022A65EC08b85888324a#code), graded payouts) | [`0xfca1…2922`](https://sepolia.etherscan.io/address/0xfca11Dc20879B3b14116E627B56eDF7977E92922#code) |
| VertigoPositions implementation (beacon) | [`0x9ecb…9270`](https://sepolia.etherscan.io/address/0x9ecba35B39Fa051B56d67ED3Df3fb52fE9ed9270#code) |
| VertigoUniswapHook (sell-capable) | [`0xDeC8…E888`](https://sepolia.etherscan.io/address/0xDeC8924f6668e00bFa6114823F13f9B9F42AE888#code) |

Rollout transactions are in `deployments/11155111.json` under `sell`.

## Engine size

Adding sales took `LopmmEngine` past EIP-170. The engine now calls `LopmmEngineLens`, a stateless
contract, for every pure pricing step (order previews, quotes, bounds, settlement and sales),
passing its authoritative books each time. The library code is unchanged, so the 10,000-case
TS/Solidity parity suite still passes; the engine runtime is 20,739 bytes.

## Tests

- `test/integration/LopmmSell.t.sol`: round trip, profit after a favourable move, sold cannot be
  claimed, multi-event refused, holder-only, stale version and min-out, closed event, venue switch,
  fuzzed no-profit round trip.
- `test/integration/UniswapHookFork.t.sol` (Sepolia fork, live routers): Universal Router sale,
  wrong refund and non-holder refused, and an Aqua sale on the live AquaSwapVMRouter.
- `scripts/e2e-sell-fork.mjs`: the exact client-built transactions on an anvil fork.

## In the app (live mode)

Positions tab → **Get sell price** → **Sell for X test tokens**. The backend returns the venue's
approval and swap (`POST /api/live/sell`); the venue follows the operator's switch in the admin
portal, like purchases.
