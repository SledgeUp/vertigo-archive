Vertigo lets friends create a shared prediction pool, combine up to three related events, and see what each possible outcome pays before buying. Each position is an NFT. Once the events are settled, its holder can claim the payout.

**ENS connects the squad’s name, market contract and proposed results.** Our Mumbai squad uses `mumbai.vertigo-mumbai-2026.eth`. Its ENS records identify the market contract and chain. The app checks that contract address before preparing Mumbai trades.

Each event has a name such as `event4.mumbai.vertigo-mumbai-2026.eth`. The chosen proposer signs a result and evidence link, then publishes the result and signature as two ENS text records. After the event closes, anyone can ask our contract to read and verify them. Squad members can challenge the proposal and vote before the result is finalized. Publishing a record alone does not settle a market.

**Data stored through ENS**

- **Squad dataset — `mumbai.vertigo-mumbai-2026.eth`:** `org.vertigo.chain` = `11155111` (Sepolia); `org.vertigo.engine` = `0xe527Fe4c9c0A3967f613AA80B7861A366DA54338` (Mumbai pool).
- **Event-4 outcome dataset — `event4.mumbai.vertigo-mumbai-2026.eth`:** `org.vertigo.outcome` contains format version `v1`, the Mumbai engine address, event ID `4`, outcome `YES`, and the evidence link `https://www.youtube.com/watch?v=ckKi01gqW7A`. It is a proposed result, not a final result.
- **Event-4 authorization dataset — same name:** `org.vertigo.outcome.signature` contains version `v1`, deadline `1793981508`, and the proposer's public signature. The full stored values are available through the publication links below.

Additional supported text keys are `org.vertigo.question`, `org.vertigo.closesAt`, `org.vertigo.rule`, `org.vertigo.source` and `org.vertigo.evidence`; these are optional metadata, not all confirmed populated. ENS stores the evidence **link**, not its video/file. Membership, ballots, positions and payouts live in our contracts; World proofs and private keys are not stored in ENS.

| ENS feature / component | How Vertigo uses it | Onchain proof / test status |
|---|---|---|
| **ENSv2 Permissioned Resolver** | Stores named squad and event records. Writes use the full encoded name through `setText(bytes,string,string)`. | [Live resolver](https://sepolia.etherscan.io/address/0xFb1dbd6d6a93cB1724909D4C8A2370FfbfA91ed6) · [confirmed chain-record write](https://sepolia.etherscan.io/tx/0x5d15cb0ed0eb082648fd14fc6a8721bfa18c266ced079fd3a79b3a6a022496ac). |
| **Text records / named record bundles** | Store the squad’s chain and market address; separate event names hold proposed results. | [Mumbai market-address record](https://sepolia.etherscan.io/tx/0x6ca7ab5cdc9774b15756e9a46a1c299ef54181357e9898975a98abc3bba217b0). |
| **Key-based permission roles** | The owner lets another wallet publish a selected record type without transferring ownership. | [Permission grant](https://sepolia.etherscan.io/tx/0x5c3121e80206fdad6bfb3f465f7a2506ea7cc5c9bc229074e510a7a15ef902d7) · [delegate’s successful write](https://sepolia.etherscan.io/tx/0x9ecf8577abf44057ddf2439567482744c8ce5a39ceec7bacc908d1b2f4b2e5d9). |
| **Permission revocation** | Remove a wallet’s selected publishing permission and check that further writes fail. | Passed local fork tests. Saved live checks show no remaining write access; a separate public revocation receipt is not recorded. |
| **Wildcard resolution / ENSIP-10** | Squad and event names work beneath our parent name without registering each one separately. Reads use `resolve(bytes,bytes)`. | Live reads verified in [saved Sepolia checks](docs/ens/booth-status-sepolia.json). These names are not separately owned subname tokens. |
| **Universal Resolver** | Finds the current resolver for the name. Both the app and outcome-import contract follow this route. | [Live Universal Resolver](https://sepolia.etherscan.io/address/0xeEeEEEeE14D718C2B47D9923Deab1335E144EeEe); reads and contract import passed fork tests. |
| **ENS name binding** | Our contract checks that the squad name matches the name stored when its pool was created. | [Confirmed Mumbai name binding](https://sepolia.etherscan.io/tx/0xf24250aa8e85e08cf80984efa8d639e01591581b7cfff03c8457c0ea44dbc8a8). |
| **Signed outcomes in ENS — Vertigo’s integration** | `org.vertigo.outcome` and `org.vertigo.outcome.signature` carry the result and proposer’s authorization. Import saves a fixed snapshot, so later edits cannot change the accepted proposal. | Event 4: [outcome published](https://sepolia.etherscan.io/tx/0x7d3b2c23070db20a629c49f94ab293af468e93949d645b3db9c00b2385c9deac) · [signature published](https://sepolia.etherscan.io/tx/0x415d526fc217a618cf600e60a574352f59983ae1ad140904804d382204b3b188). Both confirmed before close; proposer signature verified. Import → vote → claim passed a [local fork rehearsal](docs/ens/main-app-voting-fork.json); public import and settlement remain pending. |

**Permission boundary:** a key grant covers that key across every name on the shared resolver, not one event. Proposer signatures prevent forged outcomes; a writer could still overwrite records and block an import.

**What is ENSv2-specific?** The Permissioned Resolver, named record storage and permission roles. Universal Resolver and ENSIP-10 are shared ENS standards; the signed outcome and voting rules are our application logic. Evidence updated 6 November 2026, 20:13 IST: public signed publication is confirmed; a complete public ENS settlement demo is still pending.
