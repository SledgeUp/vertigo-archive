# Vertigo on Uniswap v4: live integration (verified)

A Vertigo prediction trade can be a **Uniswap v4 swap**, sent through the official Universal Router
and PoolManager on Sepolia. Our custom-accounting hook (`VertigoUniswapHook`) gives the trader's
payment to the squad's engine, the engine prices the bet and **mints the position NFT to the
trader**, and the pool curve never runs. Winners claim from the engine.

Network: **Ethereum Sepolia (11155111)**. The hook and the engine implementation are verified on
Etherscan. All checks below were run on 2026-11-07.


> **Update 2026-11-07:** the hook was redeployed with a sell branch at
> [`0xDeC8…E888`](https://sepolia.etherscan.io/address/0xDeC8924f6668e00bFa6114823F13f9B9F42AE888#code)
> (all 12 engines registered). The trade traced below went through the previous hook `0x0047…E888`,
> which no longer has a venue. Selling back is documented in [SELL.md](../SELL.md).

## Uniswap prize requirements, with evidence

| Requirement | Evidence |
| --- | --- |
| Build on or integrate the Uniswap stack | A v4 hook with `beforeSwap` + `beforeSwapReturnDelta` on the official **PoolManager** `0xE03A…3543`. Trades go through the official **Universal Router** `0x3A9D…F98b` and **Permit2**. |
| Public repo, README pointing at the integration lines | The [README](../../README.md) links the exact hook and engine lines. See also [INTEGRATION.md](INTEGRATION.md#where-the-integration-lives-in-the-code). |
| `FEEDBACK.md` + feedback form | [`FEEDBACK.md`](../../FEEDBACK.md). The form is submitted by the team. |

## One live trade, traced call by call

Transaction [`0xfe4e…9f09`](https://sepolia.etherscan.io/tx/0xfe4e8b7d750a6e9d2d1b0e4f1b0fa003d6387e54ba9f5620252c65d4f5679f09)
(block 12,077,656, 1,383,565 gas). A World-verified wallet bought Yes on Mumbai event 2. It paid
**1.996439 vTEST** and received **position NFT #6**. The trace comes from `cast run` on this
transaction:

```text
trader ──► UniversalRouter.execute(V4_SWAP)                       official router 0x3A9D…F98b
  └─ PoolManager.unlock ─► UniversalRouter.unlockCallback
       ├─ SETTLE: PoolManager.sync(vTEST)
       │          Permit2.transferFrom(trader → PoolManager, 1.996439)          payment in first
       │          PoolManager.settle()
       └─ SWAP_EXACT_IN_SINGLE: PoolManager.swap(pool vTEST / Mumbai positions, fee 0, hook)
            └─ VertigoUniswapHook.beforeSwap(router, key, params, hookData)    hook 0x0047…E888
                 ├─ trader = UniversalRouter.msgSender()                       real wallet, not the router
                 ├─ PoolManager.take(vTEST → Mumbai engine, 1.996439)          payment to the engine
                 ├─ engine.tradeFromHook(trader, hookData, 1.996439)           Mumbai engine 0xe527…4338
                 │    ├─ CapacityGate.consume(trader, …)                       World ID allowance  (Consumed)
                 │    ├─ LOPMM book update                                     (BlockUpdated v6)
                 │    ├─ VertigoPositions.mint(trader, full record)            NFT #6 → trader  (PositionRecorded)
                 │    └─ TradeExecuted(#6, trader, …)
                 ├─ HookTrade(engine, trader, #6, 1.996439)
                 └─ returns BeforeSwapDelta(+1.996439, 0)                      input consumed, zero output
            └─ Swap(poolId 0xce3a…e9c2, sender = UniversalRouter)              amount left to swap = 0: curve skipped
```

**Why the output is minted rather than swapped:** a bet is unique, so it can't be a fungible v4
output. The pool pairs vTEST with the engine's position token for identity only. The hook consumes
the whole exact-input amount, so v4 swaps a remaining 0 and `Pool.swap` returns early: no liquidity
and no price move. The engine mints the NFT straight to the trader.

**Why the payment is settled first:** the router runs `SETTLE` before `SWAP_EXACT_IN_SINGLE`, so the
PoolManager already holds the collateral when the hook `take`s it into the engine. Every delta nets
to zero by the end of the unlock.

## Live checks (Sepolia)

| Check | Result |
| --- | --- |
| Hook address flags | `0x2888` = beforeInitialize, beforeAddLiquidity, beforeSwap, beforeSwapReturnDelta, and nothing else |
| Hook → PoolManager | Official `0xE03A1074c86CFeDd5C142C4F04F1a1536e203543` |
| Trusted routers | Universal Router 2.0 `0x3A9D…F98b` ✓ and 2.1.2 `0x7E4f…43f3` ✓. Every other caller is rejected. |
| Pools | One per engine. All 10 Vertigo engines are registered, and every `poolId` maps back to its engine. |
| Pool price | **Every pool is still at its 1:1 starting price.** The curve has never moved; value only flows through the hook. |
| Liquidity | `beforeAddLiquidity` always reverts, so the pools have no LPs. |
| Venue switch | `venueMode` per engine: Mumbai = 2 (both, hook set), the others = 0 (1inch). Set in the admin portal. |
| Shared book | The live 1inch trade [`0x6852…af13`](https://sepolia.etherscan.io/tx/0x6852ce4bd70229df8e92e591b88b1176e0f93a29abbc5f036b4c2b00370aaf13) (NFT #5) and this Uniswap trade (NFT #6) move one book: `stateVersion` 4 → 5 → 6. |

## Full lifecycle against the live contracts (fork tests)

`forge test --match-contract UniswapHookForkTest` forks today's Sepolia state, with the live engine,
gate, PoolManager and Universal Router. **11/11 pass:**

- Universal Router swap: the NFT goes to the trader, the engine receives the payment, the reserve
  updates and the pool price is unchanged.
- **Trade, resolve, claim:** the Uniswap-bought position wins and the holder claims more than they
  paid. The reserve is released, and a second claim is refused.
- 1inch and Uniswap trades in sequence on one book.
- Wrong payment, stale quote, untrusted router, direct hook or engine calls.
- 1inch-only mode blocks Uniswap; Uniswap-only mode blocks 1inch.
- An outsider can't create pools or add liquidity.

The client builder end to end: `scripts/e2e-uniswap-fork.mjs` sends exactly the transactions the
app builds through the live Universal Router on an anvil fork. Result: paid 1.990112 vTEST, NFT
minted to the trader, 1.79M gas.

## Addresses

| Role | Address |
| --- | --- |
| Uniswap v4 PoolManager (official) | [`0xE03A1074c86CFeDd5C142C4F04F1a1536e203543`](https://sepolia.etherscan.io/address/0xE03A1074c86CFeDd5C142C4F04F1a1536e203543) |
| Universal Router (official) | [`0x3A9D48AB9751398BbFa63ad67599Bb04e4BdF98b`](https://sepolia.etherscan.io/address/0x3A9D48AB9751398BbFa63ad67599Bb04e4BdF98b) |
| Permit2 (official) | [`0x000000000022D473030F116dDEE9F6B43aC78BA3`](https://sepolia.etherscan.io/address/0x000000000022D473030F116dDEE9F6B43aC78BA3) |
| VertigoUniswapHook | [`0x00470d494f07f0fc339fBf602273A179d914E888`](https://sepolia.etherscan.io/address/0x00470d494f07f0fc339fBf602273A179d914E888#code) |
| Mumbai engine (pool `0xce3a…e9c2`) | [`0xe527Fe4c9c0A3967f613AA80B7861A366DA54338`](https://sepolia.etherscan.io/address/0xe527Fe4c9c0A3967f613AA80B7861A366DA54338) |
| Venue-aware engine implementation (first; current: [`0x88ab…324a`](https://sepolia.etherscan.io/address/0x88abdE07ACFBd32181e0022A65EC08b85888324a#code)) | [`0xA5154AB269c2F32243Ab87A31c09D92E96788d84`](https://sepolia.etherscan.io/address/0xA5154AB269c2F32243Ab87A31c09D92E96788d84#code) |

## Verify it yourself

```sh
R=https://ethereum-sepolia-rpc.publicnode.com
echo "Hook PoolManager: $(cast call 0x00470d494f07f0fc339fBf602273A179d914E888 'poolManager()(address)' --rpc-url $R)"
echo "Router trusted:   $(cast call 0x00470d494f07f0fc339fBf602273A179d914E888 'trustedRouter(address)(bool)' 0x3A9D48AB9751398BbFa63ad67599Bb04e4BdF98b --rpc-url $R)"
echo "Mumbai venue:     $(cast call 0xe527Fe4c9c0A3967f613AA80B7861A366DA54338 'venueMode()(uint8)' --rpc-url $R)"
cast run 0xfe4e8b7d750a6e9d2d1b0e4f1b0fa003d6387e54ba9f5620252c65d4f5679f09 --rpc-url $R
# Full lifecycle on a fork of live Sepolia:
cd packages/contracts && SEPOLIA_RPC=$R forge test --match-contract UniswapHookForkTest
```

## Honest notes

- vTEST is a valueless test token. The deployer owns the hook, the engines and the upgrade keys for
  the hackathon.
- Two squads created later from the app (Internet Pulse, Culture Club) don't have a Uniswap pool
  yet. The hook owner can register them with `registerEngine`.
- The fork tests and the e2e script use a capacity signer that exists only inside the fork. The live
  trade above used the real World ID voucher from the backend.
