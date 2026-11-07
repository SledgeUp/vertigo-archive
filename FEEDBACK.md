# Uniswap v4 developer feedback: Vertigo

**Project:** Vertigo, prediction markets for every squad (ETHGlobal Mumbai 2026)
**Track:** Uniswap Foundation, v4 hooks
**Network:** Ethereum Sepolia (official PoolManager, Universal Router and Permit2)
**Hook:** [`VertigoUniswapHook`](packages/contracts/src/adapters/uniswap/VertigoUniswapHook.sol) at
[`0xDeC8924f6668e00bFa6114823F13f9B9F42AE888`](https://sepolia.etherscan.io/address/0xDeC8924f6668e00bFa6114823F13f9B9F42AE888)

---

## TL;DR

- **The approach.** Vertigo turns a Uniswap v4 swap into a prediction-market trade using a
  **custom-accounting `beforeSwap` hook**. The swap curve never runs, and pools hold no liquidity
  and stay at their 1:1 starting price.
- **Buys.** A buy is an exact-input swap. The hook moves the payment from the PoolManager into our
  pricing engine, which mints a **position NFT** straight to the trader. The hook then returns a
  `BeforeSwapDelta` that consumes the whole input with zero output.
- **Sells.** A sell is an exact-output swap. The engine pays the exact refund into the PoolManager,
  and the hook's delta hands it to the swapper.
- **Status.** All of this runs through the official Sepolia **Universal Router** with Permit2. It
  is live on **13 squad pools**, with 60+ Uniswap buys including 3-leg parlays, plus sell-backs.
- **Feedback.** Below: what worked (a lot), eight concrete friction points with reproduction
  details, and suggestions ranked by impact.

---

## 1. What we built on v4

Each squad of friends, hackathon team or city community gets its own prediction market. A single
**engine contract** per squad prices bets with an LMSR-based market maker (LOPMM). Each squad also
gets **one v4 pool**:

| Pool parameter            | Value                                                            |
| ------------------------- | ---------------------------------------------------------------- |
| `currency0` / `currency1` | vTEST collateral and that squad's position-NFT contract (sorted) |
| `fee`                     | 0                                                                |
| `tickSpacing`             | 1                                                                |
| `hooks`                   | `VertigoUniswapHook`                                             |
| Starting price            | `SQRT_PRICE_1_1`, and it never moves                             |
| Liquidity                 | none; `beforeAddLiquidity` reverts                               |

### Hook permissions

The address was mined with CREATE2 to carry exactly these permission bits:

| Permission              | Why                                                                                                               |
| ----------------------- | ----------------------------------------------------------------------------------------------------------------- |
| `beforeInitialize`      | Only the hook's own `registerEngine` can create pools that use it, so nobody can attach a fake pool to our engine |
| `beforeAddLiquidity`    | Reverts with `NoLiquidity()`: prices come from the engine, never from pool reserves                               |
| `beforeSwap`            | The whole trade happens here                                                                                      |
| `beforeSwapReturnDelta` | Custom accounting: the hook consumes the specified amount, so the AMM math is skipped                             |

### Architecture

```mermaid
flowchart LR
  T["Trader wallet"] -->|"execute V4_SWAP"| UR["Universal Router<br/>(official)"]
  UR -->|"Permit2 pays in"| PM["PoolManager v4<br/>(official)"]
  PM -->|"beforeSwap"| H["VertigoUniswapHook"]
  H -->|"msgSender()"| UR
  H -->|"tradeFromHook / sellFromHook"| E["LopmmEngine<br/>(one per squad)"]
  E -->|"mint / mark sold"| P["VertigoPositions<br/>(position NFTs)"]
  E -->|"consume daily allowance"| G["CapacityGate<br/>(World ID)"]
```

### Buy: exact-input swap, NFT out

Router actions: **`SETTLE` → `SWAP_EXACT_IN_SINGLE`**. `hookData` carries the order (event mask,
side, quoted state version, target probability and a signed World ID allowance voucher).

1. `SETTLE` pays the vTEST from the trader into the PoolManager through Permit2.
2. In `beforeSwap` (`amountSpecified < 0`), the hook:
   - checks the router is trusted;
   - looks up the pool's engine;
   - reads the **real trader** from `IMsgSender(router).msgSender()`;
   - calls `poolManager.take(collateral, engine, payment)`
     ([L206](packages/contracts/src/adapters/uniswap/VertigoUniswapHook.sol#L206)).
3. `engine.tradeFromHook(trader, hookData, payment)`:
   - re-prices the order against its current book;
   - requires the payment to match the quote exactly, and reverts if the state version moved;
   - checks reserves and consumes the trader's daily allowance;
   - mints the position NFT **directly to the trader**.
4. The hook returns `toBeforeSwapDelta(+payment, 0)`
   ([L210](packages/contracts/src/adapters/uniswap/VertigoUniswapHook.sol#L210)). The specified
   amount is fully consumed, so `Pool.swap` sees zero and returns early. No tick moves and no output
   is owed.

### Sell: exact-output swap, collateral out

Router actions: **`SWAP_EXACT_OUT_SINGLE` → `TAKE_ALL`**, with `hookData = abi.encode(positionId)`.

1. In `beforeSwap` (`amountSpecified > 0`), the hook checks the output currency is the collateral
   and then calls `poolManager.sync(collateral)`
   ([L195](packages/contracts/src/adapters/uniswap/VertigoUniswapHook.sol#L195)).
2. `engine.sellFromHook(trader, positionId, refund, poolManager)`:
   - checks the trader holds the NFT;
   - prices the sale (the exact LMSR inverse of the purchase) and requires it to equal the requested
     output;
   - marks the position sold;
   - transfers the refund **into the PoolManager**.
3. `poolManager.settle()` credits it. The hook returns `toBeforeSwapDelta(−refund, 0)`
   ([L200](packages/contracts/src/adapters/uniswap/VertigoUniswapHook.sol#L200)), and `TAKE_ALL`
   pays the trader.

### Where to look

| What                                                         | Link                                                                                                                                                  |
| ------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| Hook (212 lines)                                             | [`VertigoUniswapHook.sol`](packages/contracts/src/adapters/uniswap/VertigoUniswapHook.sol)                                                            |
| Engine entry points                                          | [`tradeFromHook` L371](packages/contracts/src/engine/LopmmEngine.sol#L371), [`sellFromHook` L383](packages/contracts/src/engine/LopmmEngine.sol#L383) |
| Client: buy calldata (`SETTLE` + `SWAP_EXACT_IN_SINGLE`)     | [`protocol-client/src/uniswap.ts`](packages/protocol-client/src/uniswap.ts)                                                                           |
| Client: sell calldata (`SWAP_EXACT_OUT_SINGLE` + `TAKE_ALL`) | [`protocol-client/src/sell.ts`](packages/protocol-client/src/sell.ts)                                                                                 |
| Fork tests on live Sepolia v4                                | [`UniswapHookFork.t.sol`](packages/contracts/test/integration/UniswapHookFork.t.sol)                                                                  |
| Integration notes                                            | [`docs/uniswap/INTEGRATION.md`](docs/uniswap/INTEGRATION.md)                                                                                          |
| Research write-up                                            | [`docs/VERTIGO_RESEARCH.md`](docs/VERTIGO_RESEARCH.md) §7.1                                                                                           |

---

## 2. Live proof on Sepolia

Official contracts: PoolManager
[`0xE03A…3543`](https://sepolia.etherscan.io/address/0xE03A1074c86CFeDd5C142C4F04F1a1536e203543),
Universal Router
[`0x3A9D…F98b`](https://sepolia.etherscan.io/address/0x3A9D48AB9751398BbFa63ad67599Bb04e4BdF98b),
Permit2 [`0x0000…8BA3`](https://sepolia.etherscan.io/address/0x000000000022D473030F116dDEE9F6B43aC78BA3).

| What                                                                    | Transaction                                                                                                             |
| ----------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| Buy: single event, position #14, paid 1.990112 vTEST                    | [`0x205ef5b0…52c8`](https://sepolia.etherscan.io/tx/0x205ef5b0e3c3e22242495823dfea70728bb4f0102fbc8f383fd5b616262152c8) |
| Sell #14 back for 1.978205 vTEST (exact-output swap)                    | [`0xef87a830…6431`](https://sepolia.etherscan.io/tx/0xef87a830d3923e4bd553c85d380e4b08a726418bca44e1026be5410c4d216431) |
| 3-leg parlay #22, graded payouts 0 / 1.96 / 3.92 / 5.88 by correct legs | [`0xa954cc7d…9bd6`](https://sepolia.etherscan.io/tx/0xa954cc7d35f941e0cca24ebc37419ec6152d9677381776d7b07cd46cb8529bd6) |
| New squad _ETH Mumbai_: pool created by `registerEngine`                | [`0x118fa948…d400`](https://sepolia.etherscan.io/tx/0x118fa9480e57b021ff2993e5856074d16864115a1c837ae53d6b5053e1aad400) |
| _ETH Mumbai_ switched to Uniswap-only                                   | [`0xdc6ed4ba…ab61`](https://sepolia.etherscan.io/tx/0xdc6ed4badef87dd2d30a405e4945d0c791fcb2002b3f7c2256f43ac8e994ab61) |
| _ETH Mumbai_ 3-leg parlay via Universal Router                          | [`0x6903a74e…13e0`](https://sepolia.etherscan.io/tx/0x6903a74e45e5837a9aa755fcb5bc8c542afa93eb8682dde5212fd19b2fab13e0) |
| _ETH Mumbai_ 2-leg parlay via Universal Router                          | [`0x1cbaedaf…dd0e`](https://sepolia.etherscan.io/tx/0x1cbaedaf4d31a5f212c26f21b221d06bb4eaf717c3db2a7a565254207e01dd0e) |
| _ETH Mumbai_ sell-back via exact-output swap                            | [`0xda050383…cb30`](https://sepolia.etherscan.io/tx/0xda0503830bec386d76680cd0cd715b0da83cb54028d845b19c19df9e6f18cb30) |
| Tokyo squad switched to Uniswap-only                                    | [`0xbd2133ff…5219`](https://sepolia.etherscan.io/tx/0xbd2133ff4f5598e1e33192b37e2f822ba2d20df321c1f06b6ff19dba57e25219) |

Every pool, engine and transaction is recorded in [`deployments/11155111.json`](deployments/11155111.json)
(`uniswap`, `sell`, `gradedTargets`, `venueSplit`, `ethMumbai`).

### Tests on a live fork

The fork suite runs against the real Sepolia PoolManager, Universal Router and Permit2. It covers:

- a Universal Router swap minting the position to the trader;
- sell-back paying the refund and releasing the engine's reserve;
- a wrong refund or a non-holder sale reverting;
- a wrong payment reverting, and a stale state version reverting;
- a resolved position claiming;
- an untrusted router being rejected;
- direct hook or engine calls being rejected;
- outsiders being unable to create pools or add liquidity;
- a graded 3-leg parlay end to end.

---

## 3. What worked really well

1. **`BeforeSwapDelta` custom accounting is the right primitive for non-AMM venues.** Returning
   `(+amountSpecified, 0)` makes the PoolManager skip the curve entirely. We got Uniswap's
   settlement, routing, Permit2 and wallet support while keeping our own pricing. Not one line of
   AMM special-casing.
2. **Flash accounting made atomicity free.** Payment, pricing, the reserve check, the allowance and
   the NFT mint either all happen in one `unlock` or the whole swap reverts. We did not need an
   escrow or a two-step flow.
3. **`msgSender()` on the Universal Router solved identity.** Our World ID allowance is charged to
   the wallet that actually paid, and a sale is bound to the NFT holder, not to the router.
4. **Hook permissions in the address** plus `Hooks.validateHookPermissions` in the constructor made
   a misconfigured deploy fail immediately instead of at the first swap.
5. **`beforeInitialize` as an access gate.** Requiring `sender == address(this)` during our own
   `registerEngine` call means only we can create pools that use our hook.
6. **The official Sepolia deployments behaved exactly like mainnet in fork tests.** Every test above
   runs against the live PoolManager and Universal Router.
7. **Currencies are just addresses.** Because the curve never runs, the second currency can be our
   ERC-721 positions contract. The pool is a routing identity, not an inventory.

---

## 4. Friction we hit (with reproduction details)

Ordered by impact on our build.

### 4.1 `ExactInputSingleParams` layout differs between periphery `main` and the deployed router

v4-periphery `main` added `minHopPriceX36` to `IV4Router.ExactInputSingleParams` (March 2026). The
Universal Router deployed on Sepolia still decodes the **original** layout. Encoding with current
`main` structs makes the router revert while decoding `V4_SWAP`, with no useful revert data. We only
found it by bisecting periphery history.
**Ask:** a table on the deployments page mapping every deployed Universal Router to the exact
v4-periphery commit it was built from.

### 4.2 SETTLE-before-SWAP is required for input-taking hooks, but the examples show the opposite

The canonical action sequence is `SWAP_EXACT_IN_SINGLE → SETTLE_ALL → TAKE_ALL`. A hook that `take`s
the input inside `beforeSwap` fails with that order, because the PoolManager does not hold the
currency yet. The fix is `SETTLE → SWAP_EXACT_IN_SINGLE` (pay first, then swap). It is obvious in
hindsight, but nowhere in the custom-accounting docs.
**Ask:** one paragraph in the custom-accounting guide: "if your hook takes the input in
`beforeSwap`, settle before the swap action".

### 4.3 Paying into the PoolManager from a hook needs `sync → transfer → settle`, undocumented for hooks

For exact-output sells, our engine transfers the refund into the PoolManager during `beforeSwap`.
That only credits the hook if it calls `poolManager.sync(currency)` **before** the transfer and
`poolManager.settle()` **after** ([L195-L197](packages/contracts/src/adapters/uniswap/VertigoUniswapHook.sol#L195-L197)).
We had to work this out from `PoolManager` source: the custom-accounting guide only shows hooks that
_take_ currency, and a missing `sync` surfaces later as an unsettled-currency revert, far from the
cause.
**Ask:** a custom-accounting example where the hook _pays out_, showing the `sync`/`settle`
bracket.

### 4.4 Sign conventions across `amountSpecified` and `BeforeSwapDelta` need a single table

| Case                | `amountSpecified` | Specified currency | Our returned delta |
| ------------------- | ----------------- | ------------------ | ------------------ |
| Exact input (buy)   | negative          | input              | `(+payment, 0)`    |
| Exact output (sell) | positive          | output             | `(−refund, 0)`     |

We pinned this down with a fork test per case rather than from the docs: "specified" flips
between input and output depending on exact-in versus exact-out, and the delta signs are from the
hook's perspective.
**Ask:** this exact table in the `BeforeSwapDelta` docs.

### 4.5 No interface for `msgSender()` in core or periphery

Every hook that needs the real trader declares its own `IMsgSender`. Because any contract can
implement `msgSender()`, hooks must also keep their own router allowlist (we call it
`trustedRouter`).
**Ask:** ship `IMsgSender` in periphery and document the recommended allowlisting pattern for
hooks that rely on it.

### 4.6 v4-periphery has no release tags and core pins `pragma 0.8.26`

Pinning periphery means picking an arbitrary commit. With `PoolManager.sol` at `=0.8.26`, a project
on solc 0.8.30 must import interfaces and libraries selectively and cannot compile the core
contracts alongside its own.
**Ask:** tagged periphery releases, and floating-pragma interface and type packages
(`IPoolManager`, `PoolKey`, `BeforeSwapDelta`, `Hooks`).

### 4.7 `HookMiner` lives in `test/shared`

Address mining is required for every hook, but the miner is not importable from `src` without
pulling test paths into a production build.
**Ask:** move `HookMiner` to `src/utils`.

### 4.8 No example of a non-fungible or zero-output swap

There is no example of a hook that mints an NFT or returns nothing, which is exactly what prediction
markets, options, tickets and other claim-style products need.
**Ask:** a minimal "swap pays in, hook mints an ERC-721 to `msgSender()`" example. We are happy for
ours to be used as a reference.

---

## 5. Product and UX notes

- **Permit2 needs two approvals per wallet** (ERC-20 → Permit2, then Permit2 → Universal Router with
  an expiry) before the first swap. For consumer apps, a documented one-signature path
  (`permit2.permit` inside the same `execute`) would remove a step from onboarding.
- **Quoting is the hook's job when the curve never runs.** We quote from our engine's
  `previewOrder` view and pass the exact payment and state version in `hookData`. A note that
  `V4Quoter` results are meaningless for pure custom-accounting pools would save the next team from
  trying it.
- **Explorer readability.** On Etherscan, a Vertigo buy shows as a swap with zero output. A standard
  event for "custom-accounting fill" that indexers could render would make these trades legible.

---

## 6. Suggestions, ranked

| #   | Suggestion                                                                                          | Why                                                       |
| --- | --------------------------------------------------------------------------------------------------- | --------------------------------------------------------- |
| 1   | Deployed-router → periphery-commit table                                                            | A silent struct mismatch is the hardest bug we hit        |
| 2   | Custom-accounting guide: settle-before-swap, and the `sync`/`settle` bracket for hooks that pay out | Every hook that takes input or pays output hits these     |
| 3   | Sign-convention table for `amountSpecified` × `BeforeSwapDelta`                                     | Removes trial-and-error for exact-in versus exact-out     |
| 4   | `IMsgSender` in periphery plus an allowlist pattern                                                 | Safe trader identity is needed by any gated or KYC'd hook |
| 5   | Tagged periphery releases and floating-pragma interface packages                                    | Reproducible builds on newer compilers                    |
| 6   | `HookMiner` in `src`, and an NFT-output hook example                                                | Opens v4 to claim-style products                          |

---

## 7. Summary

v4's custom accounting let us put a full onchain prediction market behind a standard Uniswap swap.
Users trade from any wallet that speaks the Universal Router. The pool is never a liquidity
position, and every payout is fully reserved by the engine. The building blocks are excellent; the
gaps are in documentation for hooks that take input, pay output, or return something that is not a
fungible token.
