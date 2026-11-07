# Vertigo: An Onchain Low-Order Parlay Market Maker with Graded Payouts, Sell-Back and Dual-Venue Execution through Uniswap v4 and 1inch Aqua

**Vertigo team, ETHGlobal Mumbai 2026** · Working paper, November 2026 · Live on Ethereum Sepolia

Related: [Uniswap v4 feedback](../FEEDBACK.md) · [How Vertigo works](HOW_VERTIGO_WORKS.md) · [Pricing policy](protocol/PRICING.md)

---

## Abstract

Prediction markets for small groups, such as friends, hackathon teams and city communities, need
three things that existing designs do not provide together: coherent prices for combinations of
related events, payouts that reward partial correctness, and execution through the liquidity venues
users already trust. We build on the **Low-Order Parlay Market Maker (LOPMM)** of arXiv 2607.18299,
which keeps a separate logarithmic market scoring rule (LMSR) book for each combination of legs and
shares information from lower-order parlays into the higher-order ones containing them. We make five
contributions on top of it.

1. **The first fully onchain LOPMM.** It is deterministic integer arithmetic that is bit-identical
   to a reference model, with a stateless pricing lens that keeps the engine under the EIP-170 size
   limit.
2. **A graded target rule.** It turns a trader's single probability into a full target belief whose
   payouts rise in **equal steps per correct leg**. We prove a closed form: on a fresh book, a
   graded k-leg order is exactly k independent single-event orders.
3. **An exact LMSR sell-back** for single-event positions, which the buy-only paper mechanism does
   not provide. We prove that a refund can never exceed the reserved payout and that a round trip
   never profits.
4. **A full-reserve solvency invariant.** It makes the maker solvent independently of whether
   prices are right.
5. **Two execution venues into one engine.** One is a **Uniswap v4 custom-accounting hook** in which
   the swap curve never runs. The other is a **1inch Aqua / SwapVM strategy** that uses the shared
   ERC-20/ERC-721 `transferFrom` selector, so the position NFT is the swap's output.

Sybil resistance comes from a World ID-gated daily allowance. Subjective events resolve through an
EIP-712 outcome published to ENS, followed by a challenge and a one-human-one-vote decision. The
system is live with 14 engines (13 squads and the public market) and more than 155 positions bought
and sold on both venues.

---

## 1. Introduction

A parlay is a "joint contract on the simultaneous resolution of several events" (LOPMM, §1). Three
standard ways to price parlays all fail small groups:

- **A joint LMSR over all M events** prices coherently but has 2^M outcomes: 256 for M = 8, all
  touched by every trade.
- **Independent books per parlay** are cheap, but "can quote mutually contradictory prices" and
  never learn from each other.
- **Order books** need counterparties a group of ten friends does not have.

LOPMM resolves the first two. Its cost "depends on the order (m) of the requested parlay rather than
the number (M) of base events", and its worst-case loss is bounded under a **low-order flow
condition**. The paper is a mechanism, not a system. To turn it into a product people can use with
real money, we had to answer questions the paper leaves open:

- **Q1.** Can the full-trade, the sub-trades and the buy-only realization run inside one Ethereum
  transaction, exactly reproducible offchain for quoting?
- **Q2.** A trader states "pattern s at probability p", not a full distribution. Which target belief
  should the system build, and can it make partial matches pay fairly?
- **Q3.** Can a position be exited before resolution without breaking the mechanism?
- **Q4.** How do we guarantee winners are paid regardless of pricing error?
- **Q5.** How do trades reach the engine through the venues users already use (Uniswap, 1inch)
  when the "output token" is a unique position, not a fungible balance?

Sections 3–8 answer each in turn.

---

## 2. Background: LOPMM

We use the paper's notation. There are M base events. A leg-set S ⊆ {0…M−1} with |S| = m ≤ k has
2^m outcome patterns. Each leg-set T keeps a parameter block r_T ∈ ℝ^{2^{|T|}}. The score of the book
for S at pattern x aggregates every lower-order block:

```
Q_S(x) = Σ_{∅ ≠ T ⊆ S}  r_T( x|_T ),          π_S = softmax( Q_S / b ),          C(Q) = b · ln Σ_x exp(Q_x / b)
```

A **full-trade** answers a trader's target belief t over S with **sub-trades**, one per T ⊆ S
processed by increasing order. Each moves T's book to the marginal t|\_T, in a **buy-only
realization** whose constant offset is a **gauge shift**. A contract pays 1 on its pattern. The
paper bounds the operator's worst-case loss by O(M²) under low-order flow and the expected loss by
O(M) under local dependence.

---

## 3. An onchain LOPMM (answers Q1)

### 3.1 State and the sub-trade, in integers

Each squad is one `LopmmEngine` (an ERC-1967 beacon proxy) holding `books[mask]` as `uint128[8]`,
where bit i of `mask` is event i. With M ≤ 8 and k = 3 there are 8 + 28 + 56 = 92 blocks. A 3-leg
full-trade has seven sub-trades and 2+2+2+4+4+4+8 = **26 entries**, processed in the canonical order
(cardinality, then mask). For each T:

```
raw_i  = ⌊ b · lnWad(t_T,i) ⌋ − L_T,i − r_T,i                L_T = Σ_{U ⊊ T} r_U restricted to T
Δ_T,i  = raw_i − min_j raw_j                                  (buy-only, Δ ≥ 0)
cost_T = C(L_T + r_T + Δ_T) − C(L_T + r_T)                    (reject if < 0)
r_T    ← (r_T + Δ_T) − min(r_T + Δ_T)                          (canonical gauge: min entry 0)
```

The position's payout vector, stored in the position NFT, is
`payout(x) = Σ_{T ⊆ S} Δ_T(x|_T)`. Because the position holds shares in every lower-order book
inside S, a parlay pays something when only some legs are right. The paper does not consider this
consequence of routing a full target through sub-books; we use it in §4.

### 3.2 Arithmetic that agrees everywhere

All quantities are WAD integers (10^18). `lnWad` and `expWad` use 36-decimal series with range
reduction. Softmax subtracts the maximum score and the score spread is capped at 36·b.
Distributions are split by a largest-remainder `apportion` so they sum to exactly 1 WAD. The same
integer program runs in TypeScript (`packages/lopmm-core`, used for quotes) and Solidity
(`packages/contracts/src/lopmm`). Three results support it:

- **Parity.** 10,000 seeded full-trades over 1–8 events and 1–3 legs agree bit for bit in quotes,
  next blocks, deltas, premium, fee and every payout. The graded rule adds 1,657 orders and their
  feasible maxima, also exact.
- **Independent oracle.** A 70-digit Python `Decimal` model derives shares from
  log(target/quote) ratios rather than our block subtraction. It agrees within 10⁻⁹ and gives
  identical rounded money.
- **Budget search.** Converting "spend X" to a target cannot use bisection. We found and committed a
  counterexample where, after connected trades, a higher target costs _less_. We use a bounded
  128-point grid instead.

### 3.3 Fitting the EIP-170 limit

Pricing costs about 160k / 557k / 2.45M gas for 1 / 2 / 3 legs, and the full pricing library does
not fit beside engine state in 24,576 bytes. We split it out:

- `LopmmEngineLens` is a stateless contract holding every pure function: quote, bounds, preview,
  settle and previewSell.
- The engine passes its authoritative books and config to the lens and forwards the lens's
  ABI-encoded return data unchanged in assembly, so the engine never links an ABI encoder for the
  large preview struct.
- The lens is an immutable of the engine implementation, so upgrading pricing means deploying a new
  lens, deploying a new implementation, and pointing the beacon at it, all in one script.

---

## 4. The graded target rule (answers Q2)

### 4.1 From one probability to a full belief

A trader selects leg-set S (k legs), pattern s and probability p. Let q = π_S be the current quote.
The natural **proportional** rule

```
t_s = p,    t_j = (1 − p) · q_j / (1 − q_s)     (j ≠ s)
```

scales every non-chosen pattern equally. Since a sub-trade's shares are ≈ b·ln(t/q), **every miss
pays the same**: all-wrong pays as much as two-of-three-right. For a group product this is
counter-intuitive, and it also makes the trader pay for an all-wrong payout they did not ask for
(see Table 1).

### 4.2 Definition

Let m_j be the number of legs on which pattern j agrees with s. We define the **graded target**

```
t_s = p,      t_j ∝ q_j · w^{m_j}  (j ≠ s),      where w ≥ 1 solves   q_s · w^k = p · Σ_j q_j · w^{m_j}.
```

The left side is the chosen pattern's tilted weight and the right side normalizes so that t_s = p
exactly. The function `f(w) = q_s·w^k − p·Σ q_j w^{m_j}` is negative at w = 1 whenever p > q_s and
eventually positive, because pattern s is the unique pattern with m = k. So a root exists, and we
find it by a fixed 96-step integer bisection on [1, 10^6]. Feasibility (every t_j ≥ floor e) is an
interval in p starting at the current price. Its upper end p_max is found by a fixed 64-step
bisection. Infeasible p is **rejected, never clamped**.

### 4.3 Equal steps

To first order, payouts are b·ln(t_j/q_j) = b·ln(c) + m_j · b·ln w, so **each correct leg adds the
same amount b·ln w**, and the all-wrong pattern pays ≈ 0. On a fresh book this holds exactly:

**Proposition 1 (fresh-book closed form).** On a book with no prior trades, a graded k-leg order to
probability p is identical to k independent single-event orders, each to probability
a = p^{1/k}. Specifically:

```
step   = b · ln( a / (1 − a) )                      payout(x) = m(x) · step
cost   = − k · b · ln( 2 (1 − a) )                  (before fee)
```

All pair and triple blocks receive zero shares.

_Proof sketch._ A fresh book is uniform, q_j = 2^{−k}, so t_j ∝ w^{m_j} = Π_legs w^{[leg agrees]}. That
is a product of independent per-leg distributions with per-leg probability a = w/(1+w) on the chosen
side. Normalization t_s = a^k = p gives a = p^{1/k}. The first k sub-trades are the singles. Each
moves its book from ½ to a, buying `b·ln(a/(1−a))` shares on the chosen side at cost
`b·ln(½/(1−a))`. After the singles, the aggregate score of any pair or triple is the sum of the
single blocks, whose softmax is the product distribution, which equals the target marginal. So
raw − min = 0 for every higher-order sub-trade. Payouts add over legs, giving m(x)·step. ∎

**Verification** (b = 100, from `packages/lopmm-core`):

| Order            | a = p^{1/k} | Predicted step | Library step | Predicted cost | Library cost |
| ---------------- | ----------- | -------------- | ------------ | -------------- | ------------ |
| 2 legs, p = 0.40 | 0.632456    | 54.2766        | 54.276565    | 61.55276       | 61.552758    |
| 3 legs, p = 0.25 | 0.629961    | 53.2047        | 53.204746    | 90.29952       | 90.299523    |

**Table 1.** Three-leg YYY order to p = 0.25 on a fresh book (b = 100, fee 30 bps):

| Correct legs       | Proportional payout | Graded payout |
| ------------------ | ------------------- | ------------- |
| 0 of 3             | 86.30               | **0**         |
| 1 of 3             | 86.30               | **53.20**     |
| 2 of 3             | 86.30               | **106.41**    |
| 3 of 3             | 171.03              | **159.61**    |
| Cost incl. fee     | 101.83              | **90.57**     |
| Feasible maximum p | 0.86                | 0.387         |

Graded orders are cheaper because the trader no longer buys a large all-wrong payout. Their
feasible maximum is lower because the all-wrong pattern reaches the floor first. On a correlated
book (after earlier trades), the target no longer factorizes and the higher-order blocks receive
shares. That is exactly where LOPMM's lower-order information sharing is needed.

### 4.4 Safe migration

Engines opt in once with an owner call, `enableGradedTargets()`, which records `gradedFromVersion`.
Several properties follow:

- Stored payouts are immutable, so existing positions keep their terms.
- Single-event orders (k = 1) are identical under both rules, so singles and sell-backs are
  unaffected.
- The price history is rebuilt by replaying position NFTs, using the rule in force at each
  position's `stateVersion`.
- No event logs or indexer are needed.

---

## 5. Exact sell-back (answers Q3)

The paper's mechanism is buy-only. A single-event position bought exactly one own-block delta Δ
equal to its stored payouts. We define its sale as removing those shares from the same book:

```
shift  = max(0, max_i (payout_i − r_i))           (keeps entries non-negative; C(x + s) = C(x) + s)
r'     = r + shift − payout
refund = ⌊ C(L + r) + shift − C(L + r') ⌋,        fee = ⌈ refund · φ ⌉,        trader receives refund − fee
```

**Proposition 2 (refund bound).** `refund ≤ max_i payout_i`, so a sale never needs more than the
position's reserve.
_Proof._ The gradient of C is the price vector π, which has non-negative entries summing to 1, so
C is 1-Lipschitz in the sup-norm: `C(Q) − C(Q − x) ≤ max_i x_i` for x ≥ 0. ∎

**Proposition 3 (no round-trip profit).** Buying then immediately selling returns at most the premium
paid, minus both fees.
_Proof._ With no intervening trade, r' equals the pre-purchase block up to a gauge constant, so the
cost-function drop equals the purchase cost exactly. Every rounding step (premium up, refund down)
and both fees act against the trader. ∎

Both are checked onchain-equivalently: `testRoundTripReturnsPremiumLessFeesAndRestoresTheBook` and
the fuzz test `testFuzzRoundTripNeverProfits` (`packages/contracts/test/integration/LopmmSell.t.sol`).
A sale that would push either price below the floor is rejected. Multi-event positions are held to
resolution, because their purchase is spread across lower-order blocks the payout vector cannot be
uniquely split back into. We leave a multi-book inverse to future work.

---

## 6. Full-reserve solvency (answers Q4)

The paper bounds the maker's loss under assumptions about trade flow. We do not want winners' payouts
to depend on those assumptions, so we enforce a stronger invariant.

**Invariant.** `collateral balance ≥ reservedUsdc = Σ_{open positions} maxPayout(position)`.

**Proposition 4.** The invariant holds after every state transition.
_Proof by cases._

- **Trade.** It commits only if `balance + payment ≥ reserved + maxPayout(new)`, then adds
  maxPayout(new) to reserved.
- **Sell.** It pays refund ≤ maxPayout (Proposition 2) and releases maxPayout.
- **Claim.** It pays payout(outcome) ≤ maxPayout and releases maxPayout.
- **Void settlement.** It averages stored payouts over the completions of voided legs, so it is
  also ≤ maxPayout.
- **Withdrawal.** The owner can withdraw only `balance − reserved`.

Every rounding favours the pool: premium up, fee up, payout down once, reserved maximum up. ∎

So every open position could be paid its best case simultaneously. Pricing error can cost the squad
its funding, which bounds how much risk the engine can take on. It cannot make a winner go unpaid.

Two further guards bind the trader's view to execution:

- Each order carries the `stateVersion` it was quoted at, so any intervening trade reverts it with
  `StaleState`.
- Each order carries an exact fee-inclusive payment, so a changed price cannot fill.

The payment cap alone would not protect a changed payout vector; the version binding does.

---

## 7. Two venues into one engine (answers Q5)

A position is a unique NFT whose payouts depend on the exact book state. AMMs move fungible
balances. Both integrations below reconcile the two without the venue's own pricing ever running.

### 7.1 Uniswap v4: a custom-accounting hook where the curve never runs

Each squad has a v4 pool (vTEST against that squad's position token, fee 0) with
`VertigoUniswapHook`.

- **Hook address.** Mined with CREATE2 to carry exactly the `beforeInitialize`,
  `beforeAddLiquidity`, `beforeSwap` and `beforeSwapReturnDelta` permission bits.
- **Pools.** Only the hook can initialize a pool, and adding liquidity reverts. Pools hold no
  liquidity and stay at their 1:1 starting price.
- **Buy.** The Universal Router executes `SETTLE` then `SWAP_EXACT_IN_SINGLE`.
  1. In `beforeSwap`, the hook takes the trader's payment from the PoolManager into the engine.
  2. It calls `tradeFromHook`, which prices, reserves and mints the NFT directly to the trader.
  3. It returns `BeforeSwapDelta(+payment, 0)`.
- **Sell.** The router executes `SWAP_EXACT_OUT_SINGLE` then `TAKE_ALL`, with
  `hookData = positionId`. The engine pays the PoolManager the refund, and the hook returns
  `BeforeSwapDelta(−refund, 0)`.
- **Who is charged.** The trader is read from the trusted Universal Router's `msgSender()`, so the
  World ID allowance is charged to whoever paid, not to the router.

**Accounting identity.** The returned specified delta equals the negated amount specified, so the
amount left for the curve is zero, and pool state (sqrtPrice, liquidity) is invariant across every
Vertigo swap. Uniswap provides settlement, routing, Permit2 and wallet support. LOPMM provides the
price. The `UniswapHookFork` tests run this against the live Sepolia PoolManager and Universal
Router, including a graded three-leg parlay.

### 7.2 1inch Aqua / SwapVM: the position NFT as swap output

The engine is an Aqua maker that ships a one-instruction SwapVM program: an **Extruction** (opcode
`0x20`) that calls the engine for the price. The difficulty is that SwapVM requires a positive token
output, which a prediction position is not. Our resolution rests on the fact that

```
ERC-20  transferFrom(address,address,uint256)   selector 0x23b872dd
ERC-721 transferFrom(address,address,uint256)   selector 0x23b872dd
```

are the same function signature. The router's "token out" is the positions contract and
`amountOut` is the **id of the NFT being minted** (`nextId`), so an exact-out swap delivers exactly
that NFT. Sells reverse it as an exact-in swap of the NFT for collateral, with a just-in-time
approval of exactly the refund, so no standing allowance ever exists. We mapped every side effect of
the overlap:

- Only the freshly minted id can move.
- Only our router can pull.
- No ERC-721 receiver callback runs.
- SwapVM's per-order lock rules out reentrancy.

### 7.3 One engine, venue as policy

The owner sets `venueMode` per squad: 0 = 1inch only, 1 = Uniswap only, 2 = both, and the engine
rejects calls from the other venue. Both paths share one internal `_trade` / `_sell`. Pricing,
reserve, allowance and minting therefore cannot diverge between venues, and the same book serves
traders arriving from either.

---

## 8. Identity and resolution

- **Sybil resistance.** `CapacityGate` enforces a per-human, per-pool daily spending cap
  (20 vTEST/day on the ETH Mumbai squad). Vouchers are signed by our backend only after a World ID
  proof, and a human is bound to one wallet. Small squads cannot be farmed with fresh wallets.
- **Resolution.** Event criteria are hashed and frozen before trading. Objective events are resolved
  by the assigned resolver. For subjective events:
  1. The designated proposer signs an EIP-712 outcome and publishes it as an ENS text record on an
     ENSv2 permissioned resolver.
  2. `SquadVoteResolver` reads it through the Universal Resolver and verifies the signature against
     the frozen event facts.
  3. Verified members get a challenge window and a one-human-one-vote decision before the engine
     resolves.
- **Void.** A voided leg averages the stored payouts over both completions, rounded down once.

---

## 9. Evaluation

| Measure               | Result                                                                                                 |
| --------------------- | ------------------------------------------------------------------------------------------------------ |
| TS ↔ Solidity parity | 10,000 full-trades + 1,657 graded orders, bit-identical                                                |
| Independent oracle    | 70-digit Decimal, ≤ 10⁻⁹ difference, identical rounded money                                           |
| Contract tests        | 225 Foundry tests, including fork tests against live Sepolia Aqua, PoolManager and Universal Router    |
| Client and app tests  | 150+ TypeScript tests                                                                                  |
| Deployment            | 14 engines (13 squads + the public market, beacon proxies) on Sepolia, each independently funded       |
| Activity              | 155+ positions; singles, 2- and 3-leg graded parlays; sell-backs on both venues                        |
| Example squad         | _ETH Mumbai_: 8 hackathon events, Uniswap-only, graded; 29 buys and 2 sells moved all 8 events off 50% |

Gas for pricing alone is about 160k / 557k / 2.45M for 1 / 2 / 3 legs. The bound in m rather than M
is what makes LOPMM viable onchain. A joint book over 8 events would update 256 entries on every
trade, against at most 26 here.

---

## 10. Limitations and future work

- **Limits.** M ≤ 8 events per engine and k ≤ 3 legs per order, set by gas and by the tested range.
  The 2% floor makes very confident orders unavailable rather than mispriced.
- **Multi-event sell-back.** This needs an inverse across lower-order blocks.
- **Parity is not a proof of strategic safety.** Solvency comes from the reserve invariant, not from
  pricing.
- **Future work.**
  - Shared squad treasuries with contribution and approval rules.
  - Automated resolution through oracle networks for objective events.
  - Adaptive liquidity b as a squad's volume grows.
  - Measuring how often real squad flow satisfies the paper's low-order flow condition.

---

## 11. Conclusion

LOPMM gives a coherent, tractable way to price parlays. Vertigo turns it into a working onchain
market for any group:

- **Exact integer execution** in a single transaction.
- **A graded target rule** that makes partial correctness pay in equal steps, with a provable closed
  form on fresh books.
- **An exact sell-back.**
- **A full-reserve invariant** that keeps winners paid regardless of pricing error.
- **Two production venues:** a Uniswap v4 hook whose curve never runs, and a 1inch SwapVM strategy
  whose output is the position NFT.

---

## References

1. _Low-Order Parlay Market Maker (LOPMM)_, arXiv 2607.18299v3. https://arxiv.org/html/2607.18299v3
2. R. Hanson, _Combinatorial Information Market Design_, Information Systems Frontiers, 2003 (LMSR).
3. Uniswap v4 core and periphery: hooks, `BeforeSwapDelta`, PoolManager, Universal Router.
4. 1inch Aqua and SwapVM v1.0.2: maker strategies, Extruction instruction.
5. EIP-170 (contract size limit), EIP-712 (typed signatures), ERC-721, ERC-1967 (beacon proxies).
6. ENSv2 permissioned resolver and Universal Resolver; World ID proofs.

### Appendix A. Where each result lives in the code

| Result                              | Code                                                                                         |
| ----------------------------------- | -------------------------------------------------------------------------------------------- |
| Aggregation and sub-trades (§3.1)   | `LopmmPricing.sol` `lower/aggregate/start/route/finish`; `lopmm-core/src/market.ts`          |
| Integer ln/exp, apportion (§3.2)    | `WadMath.sol`; `lopmm-core/src/fixed.ts`                                                     |
| Lens split (§3.3)                   | `LopmmEngineLens.sol`; `LopmmEngine.previewOrder` assembly forward                           |
| Graded rule and bounds (§4)         | `LopmmPricing.sol` `gradedTarget/buildGradedTarget/gradedBounds`; `lopmm-core/src/target.ts` |
| Sell-back (§5)                      | `LopmmEngineLens.previewSell`; `LopmmEngine._sell`; `LopmmSell.t.sol`                        |
| Reserve invariant, stale guard (§6) | `LopmmEngine._trade/_commit/claim/withdrawExcess`                                            |
| Uniswap hook (§7.1)                 | `adapters/uniswap/VertigoUniswapHook.sol`; `UniswapHookFork.t.sol`                           |
| Aqua strategy (§7.2)                | `LopmmEngine.order/extruction`; `VertigoPositions.sol`                                       |
| Identity and resolution (§8)        | `identity/CapacityGate.sol`; `SquadVoteResolver`; ENS resolver                               |
