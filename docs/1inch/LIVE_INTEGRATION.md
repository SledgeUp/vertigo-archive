# Vertigo on 1inch Aqua + SwapVM: live integration

Vertigo is a social prediction market. Every trade is a **swap on the official Aqua registry,
executed by an unmodified SwapVM v1.0.2 router**. The router runs our LOPMM pricing engine through
SwapVM's built-in `Extruction` opcode. The output token is an onchain **position NFT** that carries
the full position record, so prediction positions settle through the stock Aqua/SwapVM path,
with real token transfers in both directions.

Network: **Ethereum Sepolia (chain ID 11155111)**. All contracts are source-verified on Etherscan.


> **Update 2026-11-07:** positions can also be sold back through the same Aqua strategy, as an
> exact-in swap of the position for collateral. See [SELL.md](../SELL.md).

## Prize requirements, with evidence

| Requirement                      | Evidence                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| -------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Official Aqua/SwapVM contracts   | Official Aqua registry [`0x1111…6a90a`](https://sepolia.etherscan.io/address/0x1111113CCf1426A8E30e2bfF5E005d929bF6a90a) (code hash `0x720bc0…41f8`, the same as the official deployment). Our redeployment of the **stock** SwapVM v1.0.2 `AquaSwapVMRouter` [`0xf24f…79b0`](https://sepolia.etherscan.io/address/0xf24f3ddF08e8B7aE13cC58f1210065eCa95179b0#code) (verified source, 20,541 bytes, `AQUA()` = the official registry). The prize rules allow redeploying SwapVM. |
| Uses SwapVM                      | Each engine ships a one-instruction SwapVM program, `0x20 14 <engine>`: opcode 32 (`Extruction`) calling the engine. No custom opcode and no forked router.                                                                                                                                                                                                                                                                                                                      |
| Onchain token transfers          | Live trade [`0xcd1b…09e7`](https://sepolia.etherscan.io/tx/0xcd1b93e5912d2709eec2f1dfe742ad68ab011e9ba133414974a4ea06711c09e7): vTEST user → router → Aqua `push` → engine, and position NFT engine → Aqua `pull` → user. Claim [`0x1c35…ac70`](https://sepolia.etherscan.io/tx/0x1c3516359d57f459ec9d0711561fcd263ceacf0f82ecf5a4b590656ef200ac70): the engine pays the winner.                                                                                                 |
| Position shown via UI or scripts | The app UI (purchase above, sent from the user's wallet), the admin portal (`packages/admin`), and scripts (`packages/protocol-client/scripts/demo-trade.mjs`, `demo-vote.mjs`).                                                                                                                                                                                                                                                                                                 |
| Proper commit history            | Incremental PRs #1 to #11 on `main`.                                                                                                                                                                                                                                                                                                                                                                                                                                             |

**Still live after the Uniswap v4 venue upgrade (6 Nov 2026).** The engine beacon was upgraded to
add an optional Uniswap v4 venue. Aqua remains a full venue, with the same router path and the same
Extruction call:
[`0x6852…af13`](https://sepolia.etherscan.io/tx/0x6852ce4bd70229df8e92e591b88b1176e0f93a29abbc5f036b4c2b00370aaf13)
is a fresh Mumbai trade through the SwapVM router after the upgrade (position NFT #5).

## How one trade executes

Traced from the live transaction
[`0xcd1b93e5…09e7`](https://sepolia.etherscan.io/tx/0xcd1b93e5912d2709eec2f1dfe742ad68ab011e9ba133414974a4ea06711c09e7)
(block 12,072,336, 1,552,857 gas). A user typed an amount of 5 test tokens in the app; the trade paid
4.991040, including the fee, and minted position #2 on the Mumbai squad engine.

```text
user wallet ──► AquaSwapVMRouter.swap(order, tokenIn = vTEST, tokenOut = positions, amount = positionId 2)
  ├─ Aqua.safeBalances(engine, router, strategyHash, vTEST, positions)    strategy is live in Aqua
  ├─ SwapVM runs the shipped program: opcode 0x20 Extruction ─► engine.extruction(...)
  │     engine = beacon proxy 0xe527…4338 ─► implementation 0x41b1…b3bF
  │     ├─ checks: caller is the router · order hash = shipped strategy · maker = engine
  │     │          tokens vTEST → positions · exact state version · position ID · open events · reserves
  │     ├─ CapacityGate.consume(wallet, 4.991040)        World-verified voucher + daily allowance
  │     ├─ LOPMM books updated                            BlockUpdated(subset, stateVersion)
  │     ├─ VertigoPositions.mint(engine, full record)     PositionRecorded(#2, payouts…)
  │     └─ returns amountIn = 4.991040                    TradeExecuted(#2, taker, …)
  ├─ vTEST.transferFrom(user → router, 4.991040)
  ├─ Aqua.push(engine, router, strategyHash, vTEST, 4.991040)   vTEST router ─► engine   (Pushed)
  ├─ Aqua.pull(engine, strategyHash, positions, 2, user)        NFT #2 engine ─► user    (Pulled)
  └─ Swapped(orderHash = engine strategyHash, …)
```

**Why the output is a position NFT.** Stock SwapVM requires `amountOut > 0`, and Aqua settles the
output with `IERC20(tokenOut).safeTransferFrom(maker, to, amountOut)`. The order is exact-out, with
`amountOut` set to the ID of the position minted during the swap. ERC-721
`transferFrom(from, to, tokenId)` has the same selector, and Aqua's SafeERC20 accepts the empty
return value, so the stock router delivers exactly that NFT. The router's exact-out `maxIn`
threshold enforces the amount the user typed as the maximum payment, and the engine enforces the
quoted state version. Payment, allowance, book updates and the NFT all succeed together or revert
together.

**Collateral safety.** Each engine is the Aqua maker for its own strategy. Purchases approve Aqua
for position delivery without a standing collateral allowance. A sale authorizes only its exact
refund for Aqua settlement; see [SELL.md](../SELL.md). A purchase releases the newly minted position; claims remain direct engine payments. Claims pay out directly from the
engine against stored payouts.

## Live addresses (Sepolia)

| Role                                                                     | Address                                                                                                                                                                                             |
| ------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Aqua registry (official 1inch)                                           | [`0x1111113CCf1426A8E30e2bfF5E005d929bF6a90a`](https://sepolia.etherscan.io/address/0x1111113CCf1426A8E30e2bfF5E005d929bF6a90a)                                                                     |
| SwapVM `AquaSwapVMRouter` (stock v1.0.2)                                 | [`0xf24f3ddF08e8B7aE13cC58f1210065eCa95179b0`](https://sepolia.etherscan.io/address/0xf24f3ddF08e8B7aE13cC58f1210065eCa95179b0#code)                                                                |
| Public engine (beacon proxy)                                             | [`0x46bB1420e621A58a24Cc43E7af770a62b0725bd6`](https://sepolia.etherscan.io/address/0x46bB1420e621A58a24Cc43E7af770a62b0725bd6)                                                                     |
| Mumbai squad engine (beacon proxy, ENS `mumbai.vertigo-mumbai-2026.eth`) | [`0xe527Fe4c9c0A3967f613AA80B7861A366DA54338`](https://sepolia.etherscan.io/address/0xe527Fe4c9c0A3967f613AA80B7861A366DA54338)                                                                     |
| Engine implementation at the traced initial trade (current implementation in manifest) | [`0x41b1C082f6A2Ece560acf61037095211a970b3bF`](https://sepolia.etherscan.io/address/0x41b1C082f6A2Ece560acf61037095211a970b3bF#code)                                                                |
| Public / Mumbai position NFTs                                            | [`0x677d…c838`](https://sepolia.etherscan.io/address/0x677d07a8947ADB79F149e3bbc963f565f48Fc838) / [`0x824D…08d3`](https://sepolia.etherscan.io/address/0x824DB28622219c5eC8537fDd71993833590408d3) |
| CapacityGate (UUPS)                                                      | [`0xE6BECBC57c16412cE9458507A9b2C1a104391446`](https://sepolia.etherscan.io/address/0xE6BECBC57c16412cE9458507A9b2C1a104391446)                                                                     |
| Factory (UUPS)                                                           | [`0xc3595CEaEBa470A637B836bb7d27bA0E3852AF8F`](https://sepolia.etherscan.io/address/0xc3595CEaEBa470A637B836bb7d27bA0E3852AF8F)                                                                     |
| Registry / squad vote resolver (UUPS)                                    | [`0x3E49…3007`](https://sepolia.etherscan.io/address/0x3E49b0d52283148C9B6Eb0E9189B52312c653007) / [`0x4b76…70B8`](https://sepolia.etherscan.io/address/0x4b76EE3DeA8e937676f28ea0384c1d5f03Cd70B8) |
| Test collateral vTEST (6-decimal mock USDC)                              | [`0x2452bD8af693A629475aEdA81C22d4DeE69F893d`](https://sepolia.etherscan.io/address/0x2452bD8af693A629475aEdA81C22d4DeE69F893d)                                                                     |

The full manifest, with every deployment and upgrade receipt, is
[`deployments/11155111.json`](../../deployments/11155111.json).

## Verify it yourself

```sh
R=https://ethereum-sepolia-rpc.publicnode.com
cast call 0xf24f3ddF08e8B7aE13cC58f1210065eCa95179b0 "AQUA()(address)" --rpc-url $R
#  → 0x1111113CCf1426A8E30e2bfF5E005d929bF6a90a (official registry)
cast call 0xe527Fe4c9c0A3967f613AA80B7861A366DA54338 "order()((address,uint256,bytes))" --rpc-url $R
#  → program bytes 0x2014e527…4338: opcode 0x20 Extruction, 20-byte arg = the engine
cast run 0xcd1b93e5912d2709eec2f1dfe742ad68ab011e9ba133414974a4ea06711c09e7 --rpc-url $R
#  → the call tree above (router → Aqua → engine.extruction → gate → mint → push → pull)
```

`keccak256(abi.encode(order()))` equals each engine's `strategyHash()`, the hash Aqua holds
active rows for:

- public engine: `0x5250bc6d…6eee`
- Mumbai engine: `0xf6e16895…ba3a`

## Where it lives in the code

- Engine (maker and Extruction target): `packages/contracts/src/engine/LopmmEngine.sol`. Position
  NFT: `VertigoPositions.sol`.
- Tests on real Aqua/SwapVM: `packages/contracts/test/integration/LopmmEngine.t.sol`, including
  fork tests that trade through the **live mainnet production router** `0x1111…AC0De`.
- Pricing: `packages/contracts/src/lopmm/`, byte-identical to the TypeScript model across 10,000
  seeded cases (`LopmmParity.t.sol`).
- Client (no SwapVM bytes in the UI): `packages/protocol-client/src/engine.ts`, which uses the
  official `@1inch/swap-vm-sdk` 0.4.0 for order and TakerTraits encoding; `src/amount.ts`
  (`quoteByAmount`, `buildAmountTrade`).
- Backend: `packages/api/src/live.ts`. It verifies chain, router → registry binding, gate signer and
  ENS before quoting, and simulates the router call before returning wallet transactions.

## Honest notes

- The router is the unmodified v1.0.2 source, redeployed because the current production router has
  no code on Sepolia. Its EIP-712 name reads "Vertigo SwapVM".
- vTEST is a valueless test token with open minting, used only for the demo.
- The engine, gate, factory, registry and vote resolver are upgradeable. The deployer holds the
  upgrade keys and the engine owner's demo override (`closeAndResolve`) for the hackathon.
