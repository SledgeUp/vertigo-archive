# Vertigo × 1inch Aqua + SwapVM: how it works

**Pitch:** A Vertigo prediction trade on its 1inch venue is a **swap**. It goes through the **official 1inch Aqua
registry** and runs on an **unmodified SwapVM v1.0.2 router**. Our pricing engine is plugged in
with SwapVM's built-in `Extruction` opcode. The user pays test USDC (vTEST) and receives a
**position NFT** as the swap output.

Network: Ethereum Sepolia (11155111). All contracts are verified on Etherscan.

## 1. The pieces

```mermaid
flowchart LR
    U[User wallet] -->|swap| R[AquaSwapVMRouter<br/>stock SwapVM v1.0.2<br/>0xf24f…79b0]
    R <-->|balances, push, pull| A[Aqua registry<br/>official 1inch<br/>0x1111…6a90a]
    R -->|opcode 0x20 Extruction| E[LopmmEngine<br/>one per squad<br/>Aqua maker]
    E -->|check / consume| G[CapacityGate<br/>World ID voucher<br/>+ daily cap]
    E -->|mint| P[VertigoPositions<br/>ERC-721]
    F[VertigoFactory] -->|creates engine,<br/>engine ships strategy| E
    E -.->|ship once at init| A
    S[SquadVoteResolver / resolver] -->|resolve outcome| E
    U -->|claim| E
```

| Piece | Role |
| --- | --- |
| **Aqua registry** (official, `0x1111113CCf1426A8E30e2bfF5E005d929bF6a90a`) | Keeps the maker's strategy and balances. Moves the tokens with `push` (tokens in) and `pull` (tokens out). |
| **AquaSwapVMRouter** (`0xf24f3ddF08e8B7aE13cC58f1210065eCa95179b0`) | The stock v1.0.2 source, redeployed because the production router has no code on Sepolia. The prize rules allow this. `AQUA()` points to the official registry. |
| **LopmmEngine** (beacon proxy, one per squad) | The **Aqua maker** and the **Extruction target**. It holds the order books, the collateral and the reserves, and pays claims. |
| **VertigoPositions** | ERC-721 that stores the full position record and payout table onchain. |
| **CapacityGate** | Makes trades World-ID gated, with per-human daily caps. Runs inside the same swap. |
| **VertigoFactory** | Creates engines. Each engine calls `aqua.ship(...)` once in `initialize`. |

## 2. The strategy (SwapVM program)

Each engine ships **one instruction**:

```
0x20 14 <engine address>
 │   │   └─ 20-byte argument
 │   └─ argument length (0x14 = 20)
 └─ opcode 32 = Extruction (built into SwapVM): "call this contract to price the swap"
```

- Maker = the engine, with `useAquaInsteadOfSignature = true`. Aqua holds the strategy, so the
  maker doesn't sign each order.
- `strategyHash = keccak256(abi.encode(order()))`. Aqua stores the active rows under this hash.
- There is **no custom opcode and no forked router**. This is the main 1inch point.

## 3. One trade, step by step

```mermaid
sequenceDiagram
    autonumber
    actor U as User
    participant API as Backend (quote + voucher)
    participant R as SwapVM Router
    participant A as Aqua
    participant E as LopmmEngine
    participant G as CapacityGate
    participant P as Positions NFT

    U->>API: "Buy YES on event 2 for 5 vTEST"
    API->>API: price quote, sign World voucher, simulate router call
    API-->>U: wallet txs (approve + swap)
    U->>R: swap(order, tokenIn=vTEST, tokenOut=Positions, amountOut=nextPositionId)
    R->>A: safeBalances(engine, strategyHash)  (is the strategy live?)
    R->>E: Extruction → engine.extruction(query, registers, takerData)
    E->>E: checks: caller=router, hash, maker, tokens,<br/>stateVersion, positionId, events open, reserves
    E->>G: consume(wallet, payment, voucher)
    E->>E: update LOPMM books (stateVersion++)
    E->>P: mint position #N to engine
    E-->>R: amountIn = fee-inclusive payment
    R->>R: enforce maxIn (user's typed amount) + deadline
    R->>A: push: vTEST user → router → engine
    R->>A: pull: NFT #N engine → user
    Note over U,P: All-or-nothing. If any check fails, the whole tx reverts.
```

Live proof:
- trade [`0xcd1b…09e7`](https://sepolia.etherscan.io/tx/0xcd1b93e5912d2709eec2f1dfe742ad68ab011e9ba133414974a4ea06711c09e7)
- claim [`0x1c35…ac70`](https://sepolia.etherscan.io/tx/0x1c3516359d57f459ec9d0711561fcd263ceacf0f82ecf5a4b590656ef200ac70)

## 4. The clever trick: an NFT as SwapVM output

**Problem:** Stock SwapVM requires `amountOut > 0`, and Aqua sends the output with
`IERC20(tokenOut).safeTransferFrom(maker, to, amountOut)`. A prediction position isn't a fungible
amount.

**Solution:** The swap is **exact-out**, with `amountOut = the ID of the position minted during
the swap`.
- ERC-721 `transferFrom(from, to, tokenId)` has the **same selector** as ERC-20 `transferFrom`.
- Aqua's SafeERC20 accepts the empty return value.
- So the stock router delivers exactly that NFT.
- The engine checks that `amountOut == positions.nextId()`.

## 5. Safety properties (likely questions)

- **Can Aqua drain collateral?** No. The engine approves Aqua **only for position NFTs**. Its
  collateral allowance to Aqua is 0, so Aqua can only release NFTs minted during a swap.
- **Front-running or stale prices:** The taker binds the exact `stateVersion`. If someone traded
  first, the trade reverts with `StaleState`.
- **Overpaying:** The router's exact-out `maxIn` threshold equals the amount the user typed. The
  taker deadline equals the quote expiry.
- **Can the engine pay every winner?** Each trade reserves the position's worst-case maximum
  payout (`reservedUsdc`) and reverts if funds don't cover it. The owner can withdraw only the
  excess above that.
- **Sybil attacks:** `CapacityGate` sits inside the swap. There is one World-verified human per
  wallet, with daily caps, and no path trades without a voucher.
- **Quotes:** SwapVM's static quote runs the same Extruction with `isStaticContext = true`. The
  engine then calls `gate.check` and writes nothing.

## 6. After the trade: resolution and claims

1. Trading closes at `closesAt`.
2. The event's resolver calls `engine.resolve(id, outcome)` with No, Yes or Void. The resolver is
   one of:
   - a trusted address
   - the **SquadVoteResolver** (proposal → challenge → vote of verified members, with an optional
     signed ENS import)
3. The NFT holder calls `engine.claim(positionId)`. The payout comes from the **stored** payout
   table, not current prices. Void legs are averaged.

## 7. Quick Q&A for judges

| Question | Answer |
| --- | --- |
| Official contracts? | Yes. The Aqua registry is the official one (same code hash as mainnet). The router is the stock v1.0.2 source, redeployed (allowed). |
| Did you modify SwapVM? | No. We use the built-in `Extruction` opcode only. |
| Does it work on mainnet's production router? | Yes, in fork tests: `LopmmEngine*ForkTest` trades through the live mainnet router `0x1111…AC0De`. |
| Why one engine per squad? | Each squad has separate books, collateral and its own Aqua strategy. All engines are beacon proxies of one implementation. |
| What is LOPMM? | Our multi-event pricing engine. It prices 1–3 linked events from subset books. Opted-in engines use graded targets, adding an equal payout increment per correct leg; historical books can retain a base payout. Solidity matches TypeScript across 10,000 seeded cases. |
| Client side? | `packages/protocol-client` uses the official `@1inch/swap-vm-sdk` 0.4.0 to encode orders and taker traits. The backend simulates the router call before returning transactions. |
| Gas? | The earlier single-event live trade used about 1.55M. This is not a graded-parlay estimate: more selected books, target solving and new storage increase gas. |
| Trust caveats? | The deployer holds the upgrade keys and the demo override `closeAndResolve`. vTEST is a valueless test token. |

Graded targets change the requested payout shape, not Aqua's token path or the subset-book mechanism. Fresh books pay approximately zero for no matches and progressively more per correct leg; a positive common base can remain after earlier correlated trades. Old NFTs keep their stored tables. Both venues use the same engine rule. See [the current maths and worked examples](../HOW_VERTIGO_WORKS.md#4-reproducible-examples) and [reconciliation checks](../qa/GRADED_RECONCILIATION.md).

## 8. Verify it yourself

```sh
R=https://ethereum-sepolia-rpc.publicnode.com
cast call 0xf24f3ddF08e8B7aE13cC58f1210065eCa95179b0 "AQUA()(address)" --rpc-url $R      # official registry
cast call 0xe527Fe4c9c0A3967f613AA80B7861A366DA54338 "order()((address,uint256,bytes))" --rpc-url $R  # program 0x2014<engine>
cast run 0xcd1b93e5912d2709eec2f1dfe742ad68ab011e9ba133414974a4ea06711c09e7 --rpc-url $R  # full call tree
```

More detail: [LIVE_INTEGRATION.md](LIVE_INTEGRATION.md) and the code in
`packages/contracts/src/engine/LopmmEngine.sol`.
