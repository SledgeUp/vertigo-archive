# Vertigo: squads, pricing, liquidity and ENS

A plain-language guide for the team and partner booths. Based on the current implementation; the numerical example below is an offchain calculation from our pricing code, not a public trade.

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

The actual implementation uses bounded integer arithmetic, stable exponentials and explicit rounding, rather than floating-point token amounts.

## 3. What happens when more events are selected?

For A Yes + B Yes, we process three books: A, B and AB. For A+B+C, we process seven: A, B, C, AB, AC, BC and ABC. This is 2^k−1 books for k selected events.

1. Read the current combination distribution.
2. Find a feasible target for the chosen combination that fits the user's spending limit.
3. Keep that chosen target fixed and distribute the remaining probability across other combinations in proportion to their current weights.
4. Calculate the target's single-event and pair-event totals (its marginals).
5. Process smaller books first, then larger ones. At each step, account for updates already made through smaller books, so the larger book adds the required combination adjustment.
6. Sum the paid book costs and add the fee. Store all resulting scenario payouts in the position NFT.

For each book, purchased nonnegative share deltas are derived from b×ln(target/current probability), subtracting a common minimum. Its payout contribution is the delta corresponding to the outcome that eventually occurs. The position payout is the sum of its matching contributions across all purchased books.

Three selected events produce 26 share entries: 3×2 single entries + 3×4 pair entries + 8 triple entries. **That is accounting for contingent payouts, not 26 transfers or wallets.**

Changes in shared lower-order blocks also reprice connected books. We do not discover correlations by reading the wording of an event, and we do not always multiply independent probabilities. After a combination trade, the joint probability can differ from the product of the single-event probabilities. The model is not a claim that all overlapping books always form one globally consistent probability distribution.

Budget conversion scans a bounded candidate grid and performs limited local refinement. It does not assume costs are globally monotonic or claim a mathematically optimal continuous allocation. The API cross-checks its result with the contract at the same block; execution rejects changed state or an excessive payment.

## 4. A reproducible two-event example

Take two initially untouched events A and B. Choose A Yes + B Yes and move that combination's quoted probability from 25% to 50%. For easy numbers, use b=1 and the current 0.3% fee. This is an illustrative depth setting, not the b=100 used by our new demo pools.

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

Partial matches can pay, but receiving a payout is not necessarily a profit. Here even No/No pays: the AB adjustment includes a hedge contribution for that scenario. This is the actual model's outcome, not a typo. Other positions can have different or zero partial-match payouts. Always show the full payout table; do not describe Vertigo as a fixed-odds, all-or-nothing accumulator.

After this update, A Yes and B Yes each quote about 66.67%, while Yes/Yes quotes 50%. Multiplying the singles would give about 44.44%, demonstrating why the joint book matters.

## 5. Where does liquidity actually go?

There are two distinct quantities:

- **Real funding:** collateral held by the squad engine, e.g. 500 vTEST.
- **Pricing depth b:** the curve parameter, e.g. 100. It is not 100 vTEST placed into every book or a measure of unspent cash.

The creator/operator supplies the seed funding in the current setup. Members buy their own positions; we do not issue proportional LP ownership shares or implement a jointly approved group trading treasury.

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

Member identities are not currently ENS subnames. The five original city/demo pools and our new collections are not automatically ENS-bound merely because they are squads. Event 4's publication was verified, but its public import window was missed. The complete ENS import/vote/claim path has passed a local fork rehearsal; a fresh public cycle is still required.

## 9. A concise booth explanation

“Vertigo gives a friend group its own funded prediction pool. A purchase can cover up to three events. We price singles and combinations together, so joint outcomes need not be priced as independent events. One engine backs the purchase and reserves its maximum payout; the money is not divided equally between event pools. The position NFT stores the full payout table, including partial outcomes. ENS gives the squad a readable contract identity and a public place for signed outcome proposals; our voting contract verifies the records and handles disputes before settlement.”

Implementation references: `packages/lopmm-core/src/market.ts`, `target.ts`, `budget.ts`; `packages/protocol-client/src/amount.ts`; `packages/contracts/src/engine/LopmmEngine.sol`; `packages/api/src/ens-outcomes.ts`; `docs/ENS_OUTCOME_SIGNATURE.md`. Earlier scaffold notes in older pricing documents are historical; the deployed engine and current code are authoritative for implementation status.
