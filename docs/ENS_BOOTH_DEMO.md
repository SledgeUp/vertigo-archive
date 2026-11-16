# Vertigo × ENS

### A social prediction market for friends

**[Open Vertigo](https://vertigo-markets.vercel.app)** · **[ENS one-pager](../Vertigo%20ENS%20One%20Pager.md)**

Friends create a squad, define events and combine up to three predictions in one position. Each person owns their position and can inspect its possible payouts before purchasing.

**ENS connects the squad’s readable identity, its market contract and its signed outcome proposals.**

---

## Start here · 30-second introduction

> Vertigo gives friends a shared prediction space. ENS gives that space a readable identity connected to its market contract. Each event has a name beneath the squad, where its proposer publishes a signed result and evidence link. Our contract reads those ENS records, verifies the proposer’s authorization, and brings the result into the squad’s challenge and voting process.
>
> ENS is part of both market discovery and result publication—not just a name displayed beside a wallet.

## The whole journey

**Squad name → Market contract → Event name → Signed ENS records → Onchain import → Review and voting → Final result → Claim**

| Name | What it represents |
|---|---|
| `vertigo-mumbai-2026.eth` | The parent name we control |
| `mumbai.vertigo-mumbai-2026.eth` | Mumbai’s squad identity and market connection |
| `eventN.mumbai.vertigo-mumbai-2026.eth` | A particular event’s proposed outcome and authorization |

Replace `N` with the event selected in the app. Squad and event names are served by our shared resolver; they are not separately registered or independently owned name tokens.

---

## 1 · Show the product

**In the app:** Homepage → select Mumbai on the globe → open an event.

**Explain:**

> A squad is a group of friends with its own events and funded market. Friends share the prediction space, while each person owns their position.

Keep this brief. The rest of the demonstration follows the ENS connection.

## 2 · Show the squad’s ENS identity

**In the app:** Squads → select Mumbai. Show the squad name and its market connection. Use the saved market-address receipt below if you want to show the actual record write.

**Explain:**

> This name identifies the squad’s market. ENS records specify its chain and engine address. For Mumbai, our app checks that the name points to the expected engine before preparing trades.

| ENS text key | Meaning |
|---|---|
| `org.vertigo.chain` | Blockchain identifier: `11155111` |
| `org.vertigo.engine` | The squad’s prediction engine contract |

## 3 · Show an event’s name

**In the app:** Squads → **Publish a result** → select the prepared voting event. Point to **Publish on** and the full event name.

**Explain:**

> Every event has a name beneath its squad. This keeps the group’s identity and its proposed results in one readable hierarchy. Our parent’s resolver can answer for these names without registering each event separately.

The lookup follows the Universal Resolver and uses ENSIP-10 wildcard resolution to read the full event name’s records.

## 4 · Publish the signed result

**In the app:** Show the proposed Yes/No answer and evidence URI. With the designated proposer wallet connected, use **Sign outcome as proposer**, then **Publish both ENS records and check**. Show the confirmed publication feedback.

**Explain:**

> The proposer signs an answer tied to this exact event, market and deadline. We publish the proposed result and its signature as two ENS records. The evidence is a link; ENS does not store the linked video or file.

| ENS text key | What it carries |
|---|---|
| `org.vertigo.outcome` | Format version, engine, event ID, proposed answer and evidence link |
| `org.vertigo.outcome.signature` | Format version, signature deadline and proposer signature |

**Signing and publishing propose an answer. They do not finalize it.**

## 5 · Import from ENS into the contract

**In the app:** After close → **Refresh records and vote** → review the successful preview and evidence → **Submit to vote**. Open the actual import transaction from the app’s feedback or activity.

**Explain:**

> The contract locates the resolver, reads both records and checks the name binding, event, engine, proposer signature and deadline. Anyone can submit a valid signed proposal. The contract saves a fixed snapshot, so later ENS edits cannot change the imported proposal.

This is the key demonstration: **a result published under an ENS event name becomes a verified onchain proposal.**

## 6 · Review, finalize and claim

**In the app:** **Voting room** → show the imported answer, evidence and challenge deadline. Show the completed finalization and a corresponding position’s claim or claim receipt.

**Explain:**

> ENS publishes the authenticated proposal. Our voting contract handles review, challenges and the final result. Once all events in a position are resolved, its holder claims the payout fixed at purchase.

- An unchallenged proposal can be finalized after two minutes.
- A challenge opens a five-minute vote. A strict majority of the frozen electorate decides the result; without a majority by the deadline, it becomes Void.
- Finalization requires a transaction. It is not automatic.

Use a completed example to avoid waiting at the booth. If showing a three-event position, all three events must be resolved before claiming.

## 7 · Show ENS access control

**In the app:** **ENS access** → show the selected record key and delegate → **Check onchain access**. If demonstrating a permission change, use a noncritical test key and the intended owner/delegate wallets.

**Explain:**

> The owner can grant and revoke publishing access without transferring the name. A publisher can edit the permitted record type, but a valid outcome import still needs the event proposer’s signature.

Optional live sequence: **Grant selected key → Publish as delegate → Revoke selected key → Simulate delegate write**.

**Permission boundary:** a key grant applies across all names served by this shared resolver, not one event. Broader permissions can survive removal of one grant; show the actual **Can write** status. The signature prevents forged authorization, while an authorized editor could still overwrite records and obstruct import.

---

## What we use from ENS

| Component | Product role |
|---|---|
| **ENSv2 Permissioned Resolver** | Stores squad and event text records and controls publishing access |
| **Permission roles and revocation** | Lets the owner delegate selected publishing rights without transferring ownership |
| **ENSIP-10 wildcard resolution** | Serves full squad/event names through parent routing |
| **Universal Resolver** | Finds the resolver that answers for the requested name |
| **Text records** | Carry the market connection, proposed outcome, evidence link and signature |
| **Vertigo’s signed import** | Checks application-specific authorization and snapshots the ENS proposal onchain |

The Permissioned Resolver and its roles are ENSv2 components. ENSIP-10 and the Universal Resolver are shared ENS infrastructure. The signature format, import window and voting rules are Vertigo’s application logic.

## Evidence to open if asked

These links prove specific operations; they are not interchangeable with final settlement receipts.

| Operation | Saved public evidence |
|---|---|
| Squad market-address record | [Confirmed ENS write](https://sepolia.etherscan.io/tx/0x6ca7ab5cdc9774b15756e9a46a1c299ef54181357e9898975a98abc3bba217b0) |
| Publishing permission granted | [Grant transaction](https://sepolia.etherscan.io/tx/0x5c3121e80206fdad6bfb3f465f7a2506ea7cc5c9bc229074e510a7a15ef902d7) |
| Delegate published a record | [Delegate write](https://sepolia.etherscan.io/tx/0x9ecf8577abf44057ddf2439567482744c8ce5a39ceec7bacc908d1b2f4b2e5d9) |
| Event 4 outcome publication | [Outcome record](https://sepolia.etherscan.io/tx/0x7d3b2c23070db20a629c49f94ab293af468e93949d645b3db9c00b2385c9deac) |
| Event 4 signature publication | [Signature record](https://sepolia.etherscan.io/tx/0x415d526fc217a618cf600e60a574352f59983ae1ad140904804d382204b3b188) |
| Resolver contract | [Permissioned Resolver on Sepolia](https://sepolia.etherscan.io/address/0xFb1dbd6d6a93cB1724909D4C8A2370FfbfA91ed6) |

For the demonstrated event’s **import, finalization and claim**, open its own receipts from the app. The old event-4 publication receipts alone do not prove those later steps.

## Quick answers

**Why ENS instead of only a database?** A readable, independently accessible identity and publication surface that our settlement contract can consume.

**Does ENS store the whole platform?** No. ENS stores identity links and proposed-result records. Vertigo contracts store members, votes, positions, collateral and payouts.

**Can anyone forge a result by editing ENS?** An import requires the designated proposer’s signature. Editing access alone cannot create that authorization.

**Can editing a record change an existing vote?** No. Import snapshots the accepted proposal.

**Is every event a registered subname?** No. The shared resolver serves the full names through the parent’s routing.

## Before starting a live transaction

- Confirm the selected event, proposer wallet and frozen electorate. A voting event needs to be opened before close.
- Import works only during the ten minutes after the event closes. If expired, show a completed import and its receipt rather than attempting a new one.
- Follow the event’s actual criteria. If they require publication before close, publish before close and import afterward.
- Keep the parent name registered and its routing intact until finalization plus one hour.

## Close with

> ENS connects our friends’ shared identity to the market they use and the authenticated results they publish. It is part of the product’s path from creating a squad to settling a prediction.
