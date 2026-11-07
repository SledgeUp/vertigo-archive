# How Vertigo works

A plain-language technical guide to the platform, pricing maths, liquidity, 1inch Aqua and SwapVM, Uniswap v4 hooks, identity and settlement. Implementation snapshot: 7 November 2026. The deployed contract addresses come from [the deployment manifest](../deployments/11155111.json); an old transaction may refer to an older implementation behind the same proxy.

Vertigo gives friends a funded prediction space. A person chooses one to three event outcomes, sets a maximum spend, reviews every possible payout, and buys a position NFT. Both trading venues use the same engine. On engines using the new graded rule, every additional correct prediction adds the same payout increment, apart from rounding. On a fresh book, no correct predictions pays zero after token rounding. Earlier correlated trades can leave a common base payout even under this rule. Old positions keep their original payouts. The displayed table always shows the actual contract values.

## Reading map

- **Platform:** squad, pool, event and position definitions below, followed by the purchase and settlement lifecycle.
- **Maths:** sections 2–5 explain prices, combination trades, a worked example and reserves.
- **ENS:** sections 6–8 explain names, stored records, signed proposals and voting.
- **Execution:** the 1inch and Uniswap sections explain the contracts, token movements, hook callbacks and sell paths.
- **Operations:** the final sections cover identity, system storage, evidence, limitations and code references.

## The system at a glance

```mermaid
flowchart TD
    USER["Friend chooses events and a spending limit"] --> APP["Web app and API
Verify identity, read state, prepare quote"]
    APP --> WALLET["Wallet reviews and signs transactions"]
    WALLET --> ONE["1inch SwapVM router
Built-in Extruction instruction"]
    WALLET --> UNI["Uniswap Universal Router
PoolManager and Vertigo hook"]
    ONE --> ENGINE["One squad engine
Shared pricing books, collateral and reserves"]
    UNI --> ENGINE
    ENGINE --> NFT["Position NFT
Owner and fixed payout table"]
    ENS["ENS signed outcome proposal"] --> VOTE["Squad voting resolver"]
    RES["Assigned wallet resolver"] --> FINAL["Final event outcomes"]
    VOTE --> FINAL
    FINAL --> CLAIM["Engine pays the NFT holder"]
    NFT --> CLAIM
```

The routers are execution routes, not separate prediction models. Neither venue supplies real-world truth, World identity nor reserve protection; Vertigo's contracts and verification service handle those jobs.

## 1. What is a squad?

A squad is a group of people with a shared prediction space. In the current implementation, each squad space has one independently funded engine/pool, a member list, events and shared prediction slips. People can belong to several squads.

- **Person:** a wallet, with World-backed eligibility where required.
- **Squad:** the friend group and its prediction space, such as Mumbai.
- **Pool/engine:** the contract that holds collateral and prices that space's predictions.
- **Event:** one frozen Yes/No question, closing time and designated resolver. Void is also supported at settlement.
- **Book:** internal pricing state for one event or a combination. It is not another bank account.
- **Slip/position:** one person's purchase involving up to three events in the same engine. Its NFT holds the purchased payout table.

Each engine supports up to eight events. A squad is not simply a category of events, although our demo collections are also implemented as squad pools. A shared slip is a reusable selection; members pay separately. Membership supports the social and voting features; it does not make the publicly accessible engine a private trading venue. Group treasury trading is not implemented. Currently you cannot combine events from different pools in one purchase.

## 2. What sets the price?

Our engine implements a bounded version of **LOPMM — Low-Order Parlay Market Maker**, using logarithmic market-maker pricing over singles, pairs and triples. [Research mechanism](https://arxiv.org/html/2607.18299v3#S4).

Fresh, untouched books start evenly: one binary event has 50%/50% weights; two have four 25% combinations; three have eight 12.5% combinations. These are starting market weights, not forecasts from an external data feed. Trades change them. ENS publishes identity and proposed outcomes; it does not supply these probabilities.

For a selected set S, the engine adds the relevant single/pair/triple pricing blocks to get an aggregate score Q for each outcome. It converts scores to quoted probabilities with:

```text
p(outcome) = exp(Q(outcome) / b) / sum(exp(Q(other outcome) / b))
```

Here b is the liquidity/depth parameter. A larger b means more spending is needed to move the quoted probabilities by the same amount. It is separate from the actual collateral balance.

A book's cost function is:

```text
C(Q) = b × ln(sum(exp(Q(outcome) / b)))
Cost of a paid book update = C(after) − C(before)
```

The actual implementation uses bounded integer arithmetic, stable exponentials and explicit rounding, rather than floating-point token amounts. Probabilities and internal shares use 18-decimal WAD units; log/exp calculations use 36-decimal intermediates. Collateral uses six decimals. Premium and fee round up; final payouts round down; maximum-payout reserves round up. The curve depth b is measured in the internal share/cost units.

For clarity, `exp(x)` means e raised to x, `ln(x)` is its inverse, and the sum in the denominator normalizes all weights to 100%. Q is an accounting score, not the cash in a pool. `C(after) − C(before)` is the additional collateral cost of the update, not the whole value of the book.

## 3. What happens when more events are selected?

For A Yes + B Yes, we process three books: A, B and AB. For A+B+C, we process seven: A, B, C, AB, AC, BC and ABC. This is 2^k−1 books for k selected events.

1. Read the current combination distribution.
2. Find a feasible target for the chosen combination that fits the user's spending limit.
3. On graded engines, keep that chosen target fixed and raise other combinations according to how many selected predictions they get right, using the weighting rule below. Older engines use the proportional rule.
4. Calculate the target's single-event and pair-event totals (its marginals).
5. Process smaller books first, then larger ones. At each step, account for updates already made through smaller books, so the larger book adds the required combination adjustment.
6. Sum the paid book costs and add the fee. Store all resulting scenario payouts in the position NFT.

For each book, purchased nonnegative share deltas are derived from b×ln(target/current probability), subtracting a common minimum. Its payout contribution is the delta corresponding to the outcome that eventually occurs. The position payout is the sum of its matching contributions across all purchased books.

With eight events there are at most 8 single, 28 pair and 56 triple blocks: 92 possible blocks, stored as needed. One purchase touches only its selected subsets. This bounds the work instead of maintaining one full market over every joint outcome.

Three selected events produce 26 share entries: 3×2 single entries + 3×4 pair entries + 8 triple entries. **That is accounting for contingent payouts, not 26 transfers or wallets.**

Changes in shared lower-order blocks also reprice connected books. We do not discover correlations by reading the wording of an event, and we do not always multiply independent probabilities. After a combination trade, the joint probability can differ from the product of the single-event probabilities. The model is not a claim that all overlapping books always form one globally consistent probability distribution.

### The new graded target rule

Let q[j] be a combination's current probability, s the selected combination, k the number of selected events, m[j] the number of predictions combination j gets right, and r the requested new probability of s. Solve for a multiplier w ≥ 1:

```text
Z = sum over all combinations j of q[j] × w^m[j]
q[s] × w^k = r × Z
Target[s] = r
Target[j other than s] = (1 − r) × q[j] × w^m[j] / sum(other weighted entries)
```

More matching predictions means another factor of w. Logarithmic pricing turns multiplication by w into an additive payout increment. The underlying single/pair/triple LOPMM route stays the same; this changes the target distribution it receives. Both TypeScript and Solidity solve w using the same 96-step integer search and allocate rounding remainders deterministically.

Payouts form an approximately linear ladder: **base + correct predictions × increment**. On fresh books the base rounds to zero. It is not universally zero after past correlated trades: the subset books can add a common offset. For example, a fresh b=100 book first receives a legacy AB Yes/Yes trade targeting 50%, then switches to graded. An ABC Yes/Yes/Yes trade targeting the midpoint of its feasible bounds pays approximately **16.64 / 51.70 / 86.76 / 121.82** for 0 / 1 / 2 / 3 correct. The equal increments are preserved; the base remains. This is covered by a regression test and [saved evidence](qa/graded-reconciliation.json). Zero matches does not necessarily mean zero gross payout or zero loss.

The **legacy proportional rule** instead sets each other target to `q[j] × (1 − r) / (1 − q[s])`. It usually gives a common payout to every non-selected combination. It remains relevant to older NFTs and engines that have not opted in.

For each subset, let t[i] be its target outcome weight and Qbefore[i] its aggregate score after smaller subsets have already been updated. Ignoring integer rounding for readability:

```text
raw[i] = b × ln(t[i]) − Qbefore[i]
delta[i] = raw[i] − minimum(raw)
Qafter[i] = Qbefore[i] + delta[i]
```

Subtracting the minimum makes every purchased delta nonnegative. The engine charges the cost-function increase for that step. It then stores each own block relative to a zero baseline: subtracting a common constant leaves its quoted probabilities unchanged. That storage cleanup does not rewrite a previous NFT's purchased payout table.

The current demo floor is 2% per outcome pattern, including all eight patterns in a three-leg book. This bounds feasible targets; it is not a promise that an observed real-world event is at least 2% likely. The app rejects impossible targets rather than quietly changing them. Graded engines find their maximum feasible target with a 64-step integer search. For a fresh three-event book the maximum is about 38.67%, versus 86% under the proportional rule: the all-wrong weight reaches the floor sooner.

Budget conversion scans 128 candidate targets by default, then tries up to 64 refinement points toward the next grid interval. It does not assume costs are globally monotonic or claim a mathematically optimal continuous allocation. The API cross-checks its result with the contract at the same block; execution rejects changed state or an excessive payment.

## 4. Reproducible examples

### Current graded rule: three events

Start with three untouched events, depth b=100, a 0.3% fee and the 2% floor. Select Yes/Yes/Yes and target 15%, up from 12.5%. The code produces a premium of 19.412303 vTEST and fee of 0.058237, giving **19.470540 paid**. This is an explicit probability-target example, not a promise that a 15-token budget buys this target.

| Correct predictions | Gross payout | Net after payment |
|---|---:|---:|
| 0 | 0.000000 | −19.470540 |
| 1 | 12.548152 | −6.922388 |
| 2 | 25.096305 | +5.625765 |
| 3 | 37.644458 | +18.173918 |

For this fresh book each additional match adds about 12.548153. All three one-match combinations share a level, as do the three two-match combinations. The app computes the budget's feasible target first and then shows the complete contract-checked table. Actual live books have their own prices and history.

### Legacy proportional rule: two events

This explains old positions; it is not the default rule on upgraded engines. Take two initially untouched events A and B. Choose A Yes + B Yes and move that combination's quoted probability from 25% to 50%. For easy numbers, use b=1 and the current 0.3% fee. This is an illustrative depth setting, not the b=100 used by our new demo pools.

The target distribution is:

| A | B | Before | Target |
|---|---|---:|---:|
| No | No | 25% | approximately 16.67% |
| No | Yes | 25% | approximately 16.67% |
| Yes | No | 25% | approximately 16.67% |
| Yes | Yes | 25% | 50% |

The pricing steps cost approximately 0.405465 for A, 0.405465 for B and 0.287682 for AB. These are pricing contributions, not separate cash deposits. Premium rounds to 1.098613 vTEST, fee to 0.003296, giving **1.101909 vTEST paid**.

| Final A | Final B | Position payout | Payout minus payment |
|---|---|---:|---:|
| No | No | 0.693147 | −0.408762 |
| No | Yes | 0.693147 | −0.408762 |
| Yes | No | 0.693147 | −0.408762 |
| Yes | Yes | 1.791759 | +0.689850 |

Partial matches can pay, but receiving a payout is not necessarily a profit. Here even No/No pays: the AB adjustment includes a hedge contribution for that scenario. This is the legacy rule's outcome, not a typo. Other positions can have different or zero partial-match payouts. Always show the full payout table; do not describe Vertigo as a fixed-odds, all-or-nothing accumulator.

After this update, A Yes and B Yes each quote about 66.67%, while Yes/Yes quotes 50%. Multiplying the singles would give about 44.44%, demonstrating why the joint book matters.

### What runs onchain and what runs offchain?

The API reads a pinned block and calculates candidate probability targets offchain to fit the spending limit. It runs the TypeScript model, then checks the chosen quote against the Solidity engine at the same block. The deployed engine independently constructs the target (including the graded multiplier and floor bound), routes the subset-book updates, computes cost, fees and every payout, checks identity/capacity and reserves, and stores the purchased table. The UI does not substitute a different payout schedule. At claim, the contract selects or averages the stored payout for the final outcomes.

Each engine opts in once. `gradedFromVersion` is the first pre-trade state version using the graded rule; enabling it does not increment that version. Mumbai switched at version 23. Position #22 and later use it, while earlier NFTs retain their terms. Chart replay chooses the rule at each historical trade version. Twelve engines have opted in; `praxxandraxxclub` remains proportional until its owner calls `enableGradedTargets()` on its engine. Its existing NFTs would still keep their purchased tables.

## 5. Where does liquidity actually go?

There are two distinct quantities:

- **Real funding:** collateral held by the squad engine, e.g. 500 vTEST.
- **Pricing depth b:** the curve parameter, e.g. 100. It is not 100 vTEST placed into every book or a measure of unspent cash.

The creator/operator supplies the seed funding in the current setup. Members buy their own positions; we do not issue proportional LP ownership shares or implement a jointly approved group trading treasury.

The prediction fee is part of the payment retained in the engine balance; there is no implemented proportional LP fee-distribution system. The Uniswap pool fee is zero, which does not remove the engine’s prediction fee.

A trade sends its fee-inclusive payment to the same engine. Selecting two events does not split the collateral 50/50, and selecting three does not divide b by seven. Books share the engine's backing, but each purchase creates an explicit liability.

The contract conservatively reserves the maximum possible payout of each unclaimed position:

```text
Available collateral after payment
    must cover
Existing reserved liabilities + new position's maximum payout
```

For example: start with 500 vTEST and 100 already reserved. A purchase pays 5 and creates a maximum payout of 12. The engine then has 505, reserves 112, and has 393 above the reserve. This is an illustrative accounting example, separate from the pricing example above.

Only one final scenario happens per position; we reserve its maximum, not the sum of mutually exclusive payouts. However, we add the maxima across different positions, which is deliberately conservative and can reject trades even when more sophisticated netting could fund them.

At claim, the engine pays the stored applicable payout and releases that position's full reserved maximum. Later trades change future quotes, not an existing NFT's payout table. Different squad engines have separate funds: a Mumbai trade cannot draw on Culture Club's collateral. Both trading venues route into the same selected engine; venue choice does not create another liquidity pool for its positions.

Single-event positions can also be sold back before their event closes. The engine reverses that position's book update, pays the current refund less a fee and releases its reserve. The refund can differ from the original payment. Multi-event positions must be held to resolution. See [sell-back details and live receipts](SELL.md).

Void averages the stored payouts across binary outcomes consistent with the other resolved legs, with final rounding. It is not automatically a refund. Numerical parity tests and reserve checks are evidence about this implementation, not a general economic safety proof for the research mechanism.

## 6. ENSv2 in ordinary language

Think of ENS as a named directory with two jobs:

- A **registry** says who controls a name, when it expires and which resolver answers for it.
- A **resolver** stores answers for that name: addresses, text records or content references.

A **registrar** supplies the registration/renewal rules. A **subregistry** is a child directory an owner can attach to manage separately owned subnames. A **Universal Resolver** is the lookup entry point: apps give it a full name rather than manually following contract pointers.

ENSv2 provides hierarchical registries and role-based permissions. Registered entries use single-owner ERC-1155-style tokens. Owners can choose which actions another account may perform; ownership, changing a resolver and editing a record are separate powers. [ENSv2 overview](https://docs.ens.domains/ensv2/overview/), [Permissioned Registry](https://docs.ens.domains/ensv2/permissioned-registry/).

Resolver permissions also have regular roles and corresponding admin roles. A normal publishing role does not automatically permit granting other publishers access. [Access control](https://docs.ens.domains/ensv2/enhanced-access-control/).

There are two useful subname setups. One is separately registered names with their own ownership/routing. The other is full-name record bundles served by a parent's shared resolver. **Vertigo currently uses the second approach** for Mumbai and its events. No separate token or subregistry is required for each event. [ENS subnames](https://docs.ens.domains/ensv2/subnames/).

Our Permissioned Resolver receives the full encoded name on writes. For reads it supports ENSIP-10 `resolve(name, encoded record request)`. A key-based publishing grant covers that key across all names on this shared resolver. It is not limited to the event name included in a grant call. Separate resolver instances are needed to isolate groups of writers. [Permissioned Resolver](https://docs.ens.domains/ensv2/permissioned-resolver/).

## 7. Our ENS hierarchy and actual storage

Solid arrows below show the logical name hierarchy. Dotted arrows locate the storage. The Mumbai and event names are wildcard-served record bundles, not independent registrations.

```mermaid
flowchart TD
    ROOT["ENS root: ."] --> ETH[".eth namespace"]
    ETH --> PARENT["vertigo-mumbai-2026.eth<br/>Registered parent name"]
    PARENT --> SQUAD["mumbai.vertigo-mumbai-2026.eth<br/>Squad identity / record bundle"]
    SQUAD --> EVENT["event4.mumbai.vertigo-mumbai-2026.eth<br/>Event proposal / record bundle"]
    SQUAD --> OTHER["Other event names<br/>Records only when published"]

    PARENT -. "ownership and routing" .-> REG["Parent's ENS registry entry<br/>Owner: 0x0345…34A0<br/>Expiry + resolver pointer<br/>No child subregistry in saved setup"]
    REG -. "points to" .-> RES["Shared ENSv2 Permissioned Resolver<br/>0xFb1d…ed6<br/>Stores text values + publishing roles"]
    SQUAD -. "stored in resolver" .-> SD["org.vertigo.chain = 11155111<br/>org.vertigo.engine = Mumbai engine address"]
    EVENT -. "stored in resolver" .-> ED["org.vertigo.outcome<br/>version + engine + event ID + YES/NO + evidence URI<br/>org.vertigo.outcome.signature<br/>version + deadline + proposer signature"]
    RES --- SD
    RES --- ED
    RES -. "optional metadata keys" .-> META["question / closesAt / rule / source / evidence<br/>Supported, not all confirmed populated"]
```

The parent is an ENS name; `org.vertigo.engine` is a text key; its value is an Ethereum contract address. The event node/namehash is a fixed-size hash identifying the full name, not another contract. Evidence is a URI: ENS stores the link, not the linked video or file. An ENS record bundle is unrelated to a pricing book.

## 8. Lookup, import and settlement: what lives outside ENS

```mermaid
flowchart TD
    APP["Vertigo app / import contract<br/>requests an ENS name and key"] --> UR["Universal Resolver<br/>finds canonical routing"]
    UR --> PR["ENS parent routing"]
    PR --> ER["Shared Permissioned Resolver<br/>ENSIP-10 record read"]
    ER --> REC["Outcome payload + signature"]
    REC --> IMPORT["SquadVoteResolver checks<br/>name binding, proposer signature,<br/>engine/event/criteria and time window"]
    FACT["VertigoFactory<br/>Engine + NFT addresses<br/>Squad namehash"] --> IMPORT
    IMPORT --> SNAP["Vote contract storage<br/>Fixed imported payload hash,<br/>event node, resolver and deadline"]
    SNAP --> VOTE["Challenge / frozen electorate / ballots / final result<br/>Stored in SquadVoteResolver"]
    VR["VertigoRegistry<br/>Members, readable event criteria, shared slips<br/>This is OUR registry, not an ENS registry"] --> VOTE
    GATE["CapacityGate<br/>Wallet-to-human bindings and spend limits"] --> VOTE
    VOTE --> ENGINE["Squad engine<br/>Pricing books + collateral + reserves<br/>Frozen criteria hash, close, resolver, final outcome"]
    ENGINE --> NFT["Position NFT<br/>Owner + purchased payout table + claim status"]
    NFT --> CLAIM["Holder claims from the engine<br/>after every selected event resolves"]
    BACK["Private backend<br/>Sessions, verified identity binding,<br/>quote preparation and receipt records"] -. "verifies World proofs and signs capacity" .-> GATE
```

The gate supplies eligibility when the vote opens; the electorate is then frozen. ENS publication is not finalization. An imported result can be challenged. An ENS record edit after import cannot change the stored proposal. The actual engine also retains its administrative owner override for the hackathon; this is not fully decentralized governance.

Member identities are not automatically ENS subnames, and creating a squad does not automatically bind an ENS name. The user has reported the complete ENS flow working. The older Mumbai event-4 publication receipts are evidence for that publication, not proof that its expired import window was completed. For a pitch, use the receipts from the actual successful demo event.

## 1inch Aqua and SwapVM from end to end

### What each component does

| Component | Simple meaning | Vertigo's use |
|---|---|---|
| Aqua registry | A ledger of which application can fill a maker's strategy and its virtual token balances | Registers each engine's strategy and accounts for transfers during fills |
| Maker | The account offering inventory | The squad engine, which holds collateral and mints positions |
| SwapVM router | Runs a small program describing a swap | Our Sepolia deployment of the unchanged v1.0.2 `AquaSwapVMRouter` |
| Program | The instructions the router executes | One built-in instruction, `Extruction`, pointing at the engine |
| Order | Maker, settings and program packaged together | Its exact encoded bytes identify the shipped strategy |
| Strategy hash | Fingerprint of those order bytes | Binds the Aqua registration, router order and engine checks |
| Taker | The person taking the offered trade | The wallet buying or selling a position |

Aqua's balances are **virtual accounting entries**. Shipping a strategy registers permissions and balances without depositing collateral into Aqua. Tokens move when the application executes a fill. Aqua's accounting alone does not prove that Vertigo can pay all winning positions; the engine's reserve checks supply that protection. See [Aqua's official overview](https://business.1inch.com/portal/documentation/aqua/overview).

### What Extruction means

Think of it as “ask this external contract to calculate and execute this part of the swap.” The stock instruction calls a read-only pricing entry point during a quote and a state-changing entry point during execution. It calls the engine normally; it does not borrow the engine's code with `delegatecall`.

Our program is `0x20 14 <engine address>`: instruction 32, a 20-byte argument, and the engine address. We did not add a custom opcode or modify the router. The custom behaviour lives in the engine reached by this existing instruction. [Official Extruction documentation](https://business.1inch.com/portal/documentation/aqua/swapvm/aqua-router-opcodes/extruction).

### Registering a strategy

The engine builds its order, hashes the encoded order, approves Aqua to transfer its position NFTs and ships the strategy under the chosen SwapVM router. A maker/application/strategy/token combination identifies an Aqua balance row. Different engines have different strategies and separate backing.

Changing the engine's books is normal state evolution. It does not change the shipped order bytes. Upgrading a proxy changes which implementation serves that engine address, which is a separate operator power.

### Buying through 1inch

1. The API reads an engine snapshot and finds a feasible trade within the wallet's maximum spend and remaining allowance. It prepares the order, requested target, state version, next position ID, deadline and capacity authorization.
2. The wallet approves the SwapVM router to spend collateral if its allowance is insufficient. Approval permits spending; it is not the purchase.
3. The wallet sends the router an **exact-output** swap: collateral in, the position contract out, and the expected position ID as the output amount. The maximum input is the person's spending limit.
4. SwapVM checks the Aqua strategy and executes `Extruction`. The engine checks caller, maker, strategy, tokens, state version, event status and backing. It recomputes the price itself and consumes the wallet's capacity authorization.
5. The engine updates its books, reserves the maximum payout and mints the position NFT to itself, ready for delivery.
6. The router transfers the actual fee-inclusive payment from the wallet. Aqua `push` credits and transfers that payment into the engine.
7. Aqua `pull` moves the newly minted NFT from the engine to the wallet. The swap completes.

```mermaid
sequenceDiagram
    participant W as Wallet
    participant R as Stock SwapVM router
    participant A as Official Aqua registry
    participant E as Squad engine
    participant N as Position NFT
    W->>R: Swap with maximum payment and expected NFT ID
    R->>E: Extruction calls shared trade logic
    E->>E: Check price, voucher, state and reserves
    E->>N: Mint position to engine
    W->>R: Actual collateral payment
    R->>A: Push payment into engine
    A->>E: Transfer collateral
    R->>A: Pull output position
    N->>W: Transfer NFT from engine
```

All these calls belong to one transaction. If payment or NFT delivery fails, earlier book changes, capacity consumption and minting revert too. A successful read-only quote does not guarantee that a later transaction will succeed: the state, allowance or balance may have changed.

### How an NFT fits this swap route

Stock SwapVM requires a positive output amount. Vertigo uses a real position NFT, not a dummy receipt. The ERC-721 function `transferFrom(from, to, tokenId)` has the same function selector as the ERC-20-shaped `transferFrom(from, to, amount)` call Aqua uses. The position ID occupies that final argument. Aqua's safe-transfer handling accepts the empty return value, so it transfers that exact NFT.

Thus an output “amount” of 14 means **position NFT #14**, not 14 fungible shares. The NFT contains the enforceable payout table and claim rights. Its onchain `tokenURI` exposes metadata including the payout table; a mutable image or backend response does not decide what it can claim. This is a deliberately specific integration with these pinned contracts, not a claim that arbitrary ERC-721s work as fungible tokens everywhere.

### Selling through 1inch

For a single-event position that remains sellable, the wallet approves its NFT to the SwapVM router. The router executes an **exact-input** swap of that position ID for collateral. The same strategy reaches the engine through `Extruction`, but the token direction identifies a sale.

The engine checks the seller, open event, unclaimed position, fresh state and refund calculation. It removes the purchased shares from the book, releases the position reserve and marks the NFT sold. Aqua moves the NFT back to the engine and pulls the refund to the seller. The engine authorizes only the calculated collateral refund for that fill, rather than leaving a broad standing collateral allowance. A minimum-output threshold protects the sale. Any later failed settlement rolls back the whole sale.

### What 1inch is and is not doing here

This is an Aqua/SwapVM integration, not a Fusion auction, cross-chain swap or aggregation API integration. Prices come from LOPMM. Collateral remains with each engine between trades. Claims are direct engine payments and do not require another SwapVM swap. The app uses the protocol client and official SwapVM SDK encoding; it does not assemble VM bytes in presentation components.

## Uniswap v4 and hooks from end to end

### What a hook is

A Uniswap v4 hook is a contract attached to a pool that receives callbacks at selected moments, such as before initialization, before adding liquidity or before a swap. PoolManager decides which callbacks apply from permission bits encoded in the hook's address. One hook can serve multiple pools. [Official hooks documentation](https://developers.uniswap.org/docs/protocols/v4/concepts/hooks).

A hook is not a price feed, browser callback or outcome oracle. In Vertigo it is the onchain bridge between Uniswap's swap settlement and our prediction engine.

### The contracts and pool setup

| Component | What it does |
|---|---|
| Universal Router | Accepts the user's bundled commands and exposes the original user through `msgSender()` |
| Permit2 | Handles approved ERC-20 spending for the router |
| PoolManager | Owns Uniswap v4 pool accounting and calls the attached hook |
| VertigoUniswapHook | Routes each registered pool to its engine, validates the router and performs custom accounting |
| Engine and position NFT | The same pricing, backing and ownership contracts used by 1inch |

New squad creation defaults to the 1inch venue. Uniswap support requires the operator to register that engine with the hook and enable its venue; creating a squad alone does not perform that registration. The hook owner registers one pool per engine. Its key contains the sorted collateral and position-contract addresses, fee `0`, tick spacing `1`, and the hook address. Initialization uses a fixed 1:1 square-root price. **That initialized pool price is not the probability of an event.** Event probabilities come from the engine.

This is a specialised route: the position contract appears as a pool currency address, but buys deliver the NFT directly from the engine, not through an ordinary fungible-token swap along the pool curve. It should not be described as a general-purpose NFT AMM or as automatically listed in the Uniswap consumer frontend.

### Exactly which hooks we use

| Enabled callback or permission | What our implementation does | Why it matters |
|---|---|---|
| `beforeInitialize` | Allows initialization only while the hook's owner-controlled registration function is running | Outsiders cannot invent a pool that uses our hook as though it were an approved Vertigo engine |
| `beforeAddLiquidity` | Rejects liquidity additions | Prices must come from the engine rather than an unrelated pool curve |
| `beforeSwap` | Authenticates the router, finds the engine and executes a buy or sale | Makes the Uniswap swap perform the prediction trade |
| `beforeSwapReturnDelta` | Permits `beforeSwap` to return custom balance adjustments | Accounts for payment/refund while leaving no amount for the ordinary curve to trade |

The enabled address flags are `0x2888`. The address was found with CREATE2 address search so its permission bits match the callbacks. This is deterministic deployment planning, not proof-of-work consensus. The constructor checks the flags. Other callbacks, including `afterSwap`, are not enabled in this design.

### Buying through Uniswap

1. The engine's venue setting must allow Uniswap, and the pool must be registered against the current hook.
2. The first purchase may need two approvals: collateral → Permit2, then Permit2 → Universal Router. The app sends only missing approvals.
3. The API returns a Universal Router `execute` transaction containing a `V4_SWAP` command. Its actions settle the exact collateral payment and request an exact-input swap. Hook data carries the engine trade arguments and capacity authorization.
4. The router uses Permit2 to move the payment to PoolManager and settles its input balance.
5. PoolManager calls `beforeSwap`. The hook accepts only PoolManager calls, accepts only trusted routers, and asks that router for `msgSender()` to recover the original trader. It does not trust a wallet address supplied in arbitrary hook data.
6. The hook takes the payment from PoolManager into the engine, then calls `tradeFromHook(trader, data, payment)`.
7. The engine checks the venue, current state, events, capacity, exact expected payment and reserve requirement. It updates the same LOPMM books and mints the position NFT directly to the trader.
8. The hook returns a custom accounting delta, `(+payment, 0)`, consuming the full specified input. No amount remains for the normal v4 curve to swap, so no ordinary pool liquidity is needed and its price does not move.

```mermaid
sequenceDiagram
    participant W as Wallet
    participant UR as Universal Router
    participant PM as PoolManager
    participant H as Vertigo hook
    participant E as Shared engine
    W->>UR: Execute V4_SWAP with exact quoted payment
    UR->>PM: Settle collateral via Permit2
    PM->>H: beforeSwap
    H->>UR: Who started this call?
    H->>PM: Take collateral into engine
    H->>E: tradeFromHook with verified trader
    E->>E: Check voucher, price, state and reserves
    E->>W: Mint the position NFT
    H-->>PM: Custom delta consumes all input
```

A **delta** is a signed entry in Uniswap's temporary balance ledger: who owes or receives how much during the operation. The signs refer to Uniswap's specified/unspecified currency accounting, not prediction profit or loss. Every balance must be settled before the operation completes; any failed check reverts the transaction.

This is why “we use Uniswap liquidity to pay winners” would be inaccurate. Uniswap settles the transaction. The funded Vertigo engine holds the collateral and backs the NFT's payout.

### Selling through Uniswap

The client requests **exact output** equal to the calculated collateral refund. The wallet approves its position NFT to the engine. The hook recognises this sale direction, decodes the position ID, synchronizes the collateral balance in PoolManager and calls `sellFromHook`.

The engine transfers the NFT from its current holder, verifies the current refund, removes its shares and reserve, marks it sold and sends collateral to PoolManager. The hook settles that balance and returns `(-refund, 0)`. The router's `TAKE_ALL` action sends the refund to the seller. There is no fungible NFT input transfer through the pool curve. An exact refund mismatch fails rather than silently paying less.

### Venue selection and shared state

The owner sets `venueMode`: 0 means 1inch only, 1 means Uniswap only, and 2 means both. This is enforced in the engine, not just hidden in the UI. The API chooses the enabled venue; in both mode its current selection policy prefers 1inch. Clients cannot force a disabled venue by adding a request field.

The 7 November venue snapshot in the manifest lists Tokyo, Bengaluru, Singapore and Dubai as Uniswap-only, Mumbai as dual, and the remaining listed squads as 1inch-only. These are operator settings that can change; the API reads the engine rather than relying on this snapshot.

A 1inch trade changes the books a following Uniswap trade sees, and vice versa. Both paths use the same reserve ledger, state version, capacity gate and NFT contract. Switching venues does not migrate positions, duplicate liquidity or change existing payout tables.

## Selling and claiming explained mathematically

A single-event purchase adds shares to one book. A sale removes those exact shares. Using the current book scores Q and the stored position share vector x:

```text
Gross refund = C(Q) − C(Q − x)
Net refund = gross refund, rounded down to collateral units, minus the sale fee
```

The fee rounds up. A sale must preserve the probability floor and return a valid positive refund. The refund can rise or fall as others trade. An immediate buy/sell round trip loses fees under the tested implementation; it is not a guaranteed profit strategy. The refund cannot exceed that position's reserved maximum payout, so releasing its reserve leaves other positions covered.

Multi-event NFTs store the combined scenario payouts, not a uniquely recoverable decomposition into each originally purchased book. The current sale logic therefore supports **single-event positions only**. A multi-event holder waits for resolution.

A claim requires every selected event to have a final outcome and the caller to hold the NFT. It uses the stored payout table, rather than today's market price, and pays that holder once. Transferring the NFT transfers the claim right. A sale or transfer concerns the whole NFT; partial position sales are not implemented. A sold NFT cannot also claim. Zero-payout positions can be closed without creating a payout.

## World identity and capacity

Wallet login proves control of an address. World verification supplies the separate person-level eligibility used for allocation. The server checks the proof's environment, action, signal, nonce and session/wallet binding. Our current demo environment is Sandbox; this must not be presented as a new production Orb proof.

The backend derives a stable private identity binding and signs a capacity voucher. The onchain gate trusts the configured signer and enforces the voucher's wallet, human identifier, pool binding, expiry and spending limits. The transaction sender must be the voucher wallet. A successful voucher-backed trade establishes the wallet/human gate binding used when choosing vote eligibility. Switching wallets does not create another human allowance.

This is **server-verified World proof plus onchain signed authorization**, not direct onchain verification of the full World proof. Demo seed wallets have synthetic gate identifiers and are not proof of World verification. The server's signing authority is a trust boundary, even when keys are stored as encrypted deployment settings.

## Platform lifecycle and data storage

1. **Create:** the creator funds a factory-created squad engine. Each event freezes its criteria hash, close time and resolver. Readable text must match that hash. Separate wallet confirmations publish descriptions, membership and optional ENS records; one button is not necessarily one transaction.
2. **Join:** an admin adds wallets or signs an invitation. Invitation expiry, use limits and revocation are checked. Squad membership supports shared slips and voting; it does not make a publicly callable engine private.
3. **Quote:** read a consistent block snapshot, cap the amount by remaining human allowance, search affordable targets, check onchain pricing and prepare the chosen venue's exact transactions. Typed failures include amount-too-small, exhausted allowance and no feasible target.
4. **Buy:** simulate, approve if needed, submit and verify the receipt. Never reuse a stale price after another trade; get a fresh quote. A revert also rolls back the engine's state changes.
5. **Resolve:** an assigned wallet posts the outcome, or a voting event uses the frozen electorate and proposal process. Questions need an observable definition: for example, rain at a specified location, on a specified date, measured by a named source with a stated threshold. A vaguely worded or physically unusual question is not made meaningful by being listed. Objective facts are not automatically fetched and made trustworthy merely because a market mentions Chainlink or weather; the event's actual configured resolver remains responsible.
6. **Sell or claim:** sell an eligible single-event position before close, or hold until all legs resolve and claim the stored payout.

For voting, an admin opens before close with at least three distinct gate-bound humans. Opening freezes that electorate. The proposer may publish signed ENS records before close, but importing a proposal is allowed only from close through close + 600 seconds. A valid signature deadline cannot exceed that limit. Members have two minutes to challenge a proposal; a challenge starts a five-minute vote. Strict majority means more than half the frozen electorate, not half the votes cast: two votes in a three-member electorate, seven in a thirteen-member electorate. No timely proposal or no majority resolves to Void through finalization. An unchallenged proposal can be finalized after its challenge period. Admin override powers also exist in the hackathon contracts.

| Where | Stored data |
|---|---|
| Factory | Squad engine and NFT addresses, creator/admin metadata, ENS namehash |
| Engine | Pricing blocks, state version, event criteria/close/resolver/final result, collateral and reserves |
| Position NFT contract | Current ownership, purchased scenario payouts, payment and claim/sale records |
| VertigoRegistry | Members, matching readable event text, shared slips, invitation controls |
| CapacityGate | Trusted signer, pool policy, wallet/human bindings and consumed allowance |
| SquadVoteResolver | Frozen voters, proposal, challenge, ballots, deadline and imported ENS snapshot |
| ENS Permissioned Resolver | Named text records and publishing permissions; evidence links rather than evidence files |
| Backend SQLite or hosted Redis | Sessions, proof-verification bindings, pending requests, quotes and confirmation receipts |

The web app forwards API requests to the API service. Browser chain reads use its read-only RPC proxy; write methods are rejected. The wallet sends transactions through its own provider. Local development uses SQLite; hosted deployment uses Redis through asynchronous storage calls. The API uses atomic operations where uniqueness is required. Wallet preference can persist across reload, but authentication remains in HTTP-only cookies; identity and quote checks are repeated server-side.

## Evidence and current limitations

The [deployment manifest](../deployments/11155111.json) is the contract-address source of truth. The current sell-capable hook is `0xDeC8924f6668e00bFa6114823F13f9B9F42AE888`; `0x00470d…E888` is an older hook. The engine and NFT proxies stay at their addresses across beacon upgrades. The engine delegates pure pricing to `LopmmEngineLens` to stay below the EVM runtime size limit.

| Demonstration | Saved evidence |
|---|---|
| Wallet-funded 1inch purchase | [Mumbai purchase](https://sepolia.etherscan.io/tx/0x6852ce4bd70229df8e92e591b88b1176e0f93a29abbc5f036b4c2b00370aaf13) |
| Wallet-funded Uniswap purchase | [Mumbai purchase](https://sepolia.etherscan.io/tx/0xfe4e8b7d750a6e9d2d1b0e4f1b0fa003d6387e54ba9f5620252c65d4f5679f09) |
| Sell-back through 1inch | [Sale](https://sepolia.etherscan.io/tx/0x1781091733a424ea0c29eafc03c5a503d85df9a6417e2d4732dc34e75296cea1), operator demo wallet; details in [SELL.md](SELL.md) |
| Sell-back through Uniswap | [Sale](https://sepolia.etherscan.io/tx/0xef87a830d3923e4bd553c85d380e4b08a726418bca44e1026be5410c4d216431), operator demo wallet |
| Direct engine claim | [Claim](https://sepolia.etherscan.io/tx/0x1c3516359d57f459ec9d0711561fcd263ceacf0f82ecf5a4b590656ef200ac70) |
| Numerical equivalence | TypeScript reference checks and 10,000 seeded exact TypeScript/Solidity pricing comparisons; [validation report](protocol/PRICING_VALIDATION.json) |
| ENS payload and signature format | [Frozen schema](ENS_OUTCOME_SIGNATURE.md) and [booth one-pager](../Vertigo%20ENS%20One%20Pager.md) |

These receipts demonstrate their individual transactions. They do not prove that one World App user completed every stage in both venues on the latest hosted release. Automated tests, fork rehearsals, seeded activity and public wallet transactions should be described separately.

Current limits include eight events per engine, three legs per purchase, one engine per slip, single-event-only early sale, conservative reserves and owner-controlled upgrades/venue settings. Backing uses freely minted Sepolia test collateral. The mechanism has numerical and integration tests, not a completed independent security audit or a general theorem of economic safety. No automatic semantic correlation detector, production outcome oracle, cross-pool parlay, LP ownership-share system or autonomous cross-chain settlement is implemented.

## Where to read the implementation

| Topic | Source |
|---|---|
| Pricing, targets, rounding and budget grid | [market.ts](../packages/lopmm-core/src/market.ts), [target.ts](../packages/lopmm-core/src/target.ts), [budget.ts](../packages/lopmm-core/src/budget.ts) |
| Onchain books, venue checks and shared trade core | [LopmmEngine.sol](../packages/contracts/src/engine/LopmmEngine.sol) |
| Stateless pricing and sale calculation | [LopmmEngineLens.sol](../packages/contracts/src/lopmm/LopmmEngineLens.sol) |
| Aqua order/traits encoding | [engine.ts](../packages/protocol-client/src/engine.ts) |
| Budget refinement, position reads and transactions | [amount.ts](../packages/protocol-client/src/amount.ts), [sell.ts](../packages/protocol-client/src/sell.ts) |
| Hook callbacks | [VertigoUniswapHook.sol](../packages/contracts/src/adapters/uniswap/VertigoUniswapHook.sol) |
| Universal Router actions and approvals | [uniswap.ts](../packages/protocol-client/src/uniswap.ts) |
| Proof verification and capacity signing | [world.ts](../packages/api/src/world.ts) |
| ENS verification and voting | [ens-outcomes.ts](../packages/api/src/ens-outcomes.ts), [SquadVoteResolver.sol](../packages/contracts/src/settlement/SquadVoteResolver.sol) |
| API quote, purchase, sale and claim preparation | [live.ts](../packages/api/src/live.ts) |

For operations use [DEPLOYMENT.md](DEPLOYMENT.md), for the directory of retained documents use [docs/README.md](README.md), and for change history use [STATUS.md](STATUS.md).
