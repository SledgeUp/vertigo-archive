# Vertigo × ENSv2 — booth brief

**Purpose:** explain and demonstrate how ENS supports Vertigo's squad identity, contract discovery, delegated publishing and signed outcome proposals.

**Network:** Ethereum Sepolia (11155111). **Evidence snapshot:** 6 November 2026, approximately 17:34 IST. This is a hackathon/test-token deployment.

## 1. Is the complete workflow done and tested?

**Implemented and deployed, with important live validation still pending.** We can confidently demonstrate live namespace resolution, contract records and delegated publishing. The signed outcome import and finalization path passed a fork rehearsal against the real ENS and Universal Resolver contracts. Its main-app UI and contract are deployed/implemented, but we have not completed that entire path with public user-signed transactions.

| Capability | What we can substantiate |
|---|---|
| Controlled parent and Mumbai squad namespace | Registered parent, verified resolver, wildcard name resolution and live record reads. |
| ENS-to-engine record | Public write and Universal Resolver read-back confirmed. Mumbai trading checks this record against the deployment manifest. |
| Delegated publishing | Public grant and delegated-write receipts verified again for this brief. |
| Revocation / blocked delegate | Revocation code and fork tests pass. Current live scoped/root permissions are absent and a fresh delegate write simulation reverts. A separate public revocation receipt is not captured in the saved evidence. |
| Signed ENS import contract | Upgraded live proxy, bound Mumbai name, signature-digest parity and strict import checks verified. |
| Signed import → finalization | Passed on an isolated Sepolia fork using the real ENS and Universal Resolver. **Not yet demonstrated publicly.** |
| App signing, publication and import | Implemented and tested. Public wallet walkthrough still pending. |
| Main-app challenge, voting, finalization and claim | Implemented in the Squad/Positions tabs. The HTTP API passed challenged majority, positive/zero claims and timeout branches on a real-contract Sepolia fork; public wallet cycle remains pending. |
| General trade → resolution → claim | Public purchases and a claim are confirmed. That claim used the engine owner's resolution path, **not ENS import**. |

The current workspace full check passed **351 tests**, both app builds, types, ABI checks, Solidity compilation and formatting. Five optional network/fork checks were skipped in that full run. The ENS permission and signed-import fork checks, including the main-app API's challenged-vote and claim rehearsal, were run separately and passed. These counts are workspace-wide, not 351 ENS-only tests. The main-app voting and activity feed are included in this update.

### Current demo blocker

Event 3 is open with three electors, but its frozen question asks whether import happens **before close**, while the contract permits import only **after close**. We will not claim Yes for that impossible condition. We requested a replacement event whose question concerns publishing the signed ENS records before close.

At the evidence snapshot, event 3's two outcome records were empty, no ENS proposal snapshot existed, and event 4 was not defined. **Do not present the replacement event or public import as already completed.**

## 2. Thirty-second introduction

> Vertigo lets friends combine predictions in their own funded squad pool and see what every outcome pays. We use ENSv2 as more than a display name: Mumbai's ENS record identifies its engine, and the app checks that identity before trading. Our deployed vote contract can also discover and read a signed event outcome directly from ENS. ENS is the publication and routing layer; the proposer's signature authorizes the outcome, and the squad can challenge it before settlement.

If asked how far it works today:

> Namespace reads, contract records and delegated publishing are live. The signed import contract is deployed, and we have completed import and finalization on a real-contract fork. We're finishing the public wallet demonstration on a corrected event.

## 3. Where ENS is central

| ENS role | Vertigo behavior | Why it matters |
|---|---|---|
| Squad identity | `mumbai.vertigo-mumbai-2026.eth` maps to the squad's engine. | A readable, independently inspectable link to the pool. |
| Trading integrity | Before a Mumbai live quote/trade preparation, the API checks its ENS engine record against the reviewed manifest. | A changed or mismatched record fails the check instead of silently selecting another engine. |
| Event namespace | Event records use `event<id>.<squad-name>`. The vote contract checks the squad name against the factory's stored namehash. | A supplied name cannot simply be swapped for an unrelated event or pool. |
| Publishing rights | Owners can delegate a particular text key and later revoke the grant. | A team can delegate publishing without transferring ownership or granting all record types. |
| Outcome publication | ENS holds the outcome payload and its proposer signature. | The smart contract consumes the canonical ENS records, rather than trusting a backend-supplied result. |
| Durable proposal | On import, the contract snapshots the payload hash, name node, resolver and deadline. | Later ENS edits do not rewrite the accepted proposal. |

**Be precise about scope:** Mumbai is ENS-bound. The five other deployed hackathon squads currently have zero ENS nodes. The platform also supports ordinary trading and direct proposals; ENS import is a concrete resolution path, not a mandatory dependency of every market. Membership and vote eligibility live in our registry/gate, not in ENS records.

## 4. The ENSv2 details worth showing

### Permissioned Resolver and named writes

We use the deployed ENSv2 Permissioned Resolver at:

`0xFb1dbd6d6a93cB1724909D4C8A2370FfbfA91ed6`

Writes use DNS-encoded names:

```solidity
setText(bytes dnsName, string key, string value)
```

Reads go through the Universal Resolver and the resolver's ENSIP-10 interface:

```solidity
resolve(bytes dnsName, bytes profileCalldata) returns (bytes)
// profileCalldata contains text(bytes32 node, string key)
```

This deployed resolver does not expose a standalone callable `text(node,key)` getter. The inner node is ignored by its dispatcher; the DNS name selects the record. We tested both the populated Mumbai record and an empty wildcard event record. Correctly binding the DNS name is therefore essential. [Permissioned Resolver documentation](https://docs.ens.domains/ensv2/permissioned-resolver/).

### Wildcard names, without pretending they are owned tokens

The parent is `vertigo-mumbai-2026.eth`. Mumbai and its event names are served through wildcard resolution. They are **not separately registered, individually owned subname tokens** in our current setup. We do not require a registry transaction for each event name. Wildcard resolution is ENSIP-10, not a feature unique to ENSv2. [ENSIP-10](https://docs.ens.domains/ensip/10/).

### Key-scoped access, with its actual boundary

The UI prepares `grantSetterRoles`, shows the resolver-wide scope acknowledgement, and verifies receipts and current rights. Revocation uses the text-key resource and role; broader/root rights are shown separately.

A text-key grant covers **that key on every name served by the resolver**. It is not restricted to the name encoded in the grant call. We explicitly proved this with a cross-event fork test. Different record bundles do not create per-name permission isolation.

To isolate writers by event, we would need separate resolver/routing arrangements or another authorization layer. For this build, we keep the shared resolver and authenticate outcome content with a proposer signature. A delegated writer could overwrite records and disrupt availability, but cannot forge another proposer's accepted outcome. [ENS access model](https://docs.ens.domains/ensv2/permissioned-resolver/).

## 5. Signed outcome flow: the complete design

```text
Factory's squad namehash
          ↓ checked against bound squad DNS name
    event<id>.<squad>
          ↓
Designated proposer signs outcome + event context
          ↓
Publish outcome and signature as two ENS text records
          ↓ canonical read-back and contract preview
Anyone imports through proposeFromEns(engine, eventId)
          ↓
Contract verifies routing, fields, signature and deadline
          ↓ immutable proposal snapshot
Challenge → optional squad vote → finalization → eligible NFT claim
```

The two keys are:

- `org.vertigo.outcome`: version, engine, event ID, Yes/No and evidence URI.
- `org.vertigo.outcome.signature`: deadline and signature over the exact payload/context.

The signature binds chain, vote-resolver proxy, engine, event ID, event namehash, frozen criteria hash, close time, payload hash and deadline. The contract supports EOA and ERC-1271 signature verification; the public app demo currently uses an EOA proposer.

The import follows current canonical Universal Resolver routing, rejects mismatched names/engines/events, malformed or empty records, invalid signatures and unsupported/offchain reads. It does not fetch arbitrary web evidence or prove the evidence's truth. The squad's challenge process handles disputed claims.

Timing:

1. Open the vote before close, freezing at least three distinct gate-bound member identities.
2. Sign and publish records before close if appropriate to the event's criteria.
3. Import from `closesAt` through `closesAt + 600` seconds. Deadline must be current and no later than that upper bound.
4. Allow two minutes for challenges after the actual proposal time.
5. A challenge opens five minutes of Yes/No/Void voting. A strict majority of the frozen electorate wins; otherwise the timeout path is Void.
6. Anyone can finalize when the rules allow it. Holders claim according to their stored position payouts.

ENS publishes the proposal; it does **not** automatically determine truth, change prices or finalize an event when someone edits a text record.

## 6. A five-minute booth walkthrough

### Show now: public ENS integration

1. Open Vertigo on the laptop, select Sepolia and Mumbai, then open **Squad**.
2. Show the Mumbai ENS name and engine link. Inspect `org.vertigo.chain = 11155111` and `org.vertigo.engine = 0xe527Fe4c9c0A3967f613AA80B7861A366DA54338` in the ENS interface used for registration. Show the engine-record transaction below.
3. Explain that the API independently resolves and checks this record before preparing Mumbai trades.
4. Open **Delegate and revoke ENS access**, choose `org.vertigo.evidence`, and show the scope acknowledgement. Show the grant and delegated-write receipts. A read-only permission check currently shows the delegate cannot write; a fresh simulation rejects it.
5. Open **Propose an outcome through ENS**. Show the event namespace, proposer, close time and guarded import flow. Explain the outstanding corrected-event test rather than signing an incorrect result for event 3.
6. Show the signed-import upgrade receipt, digest-parity evidence and fork test. Describe the fork explicitly as a fork.

### Optional live permission demonstration

Only if the owner and delegate wallets are ready: owner grants the harmless evidence key, delegate publishes a public test string, owner revokes, then simulate the rejected write. These are wallet-signed transactions and temporarily change resolver-wide key permissions. Keep the scope visible and finish by confirming no surviving scoped/root write right.

### After A supplies the corrected event

Verify its frozen criteria and times first. If demonstrating the final claim, buy a position on that new event before it closes; existing positions on event 1 do not automatically include it. Use the designated ENS owner wallet to sign and publish the two records. After close, refresh the preview, review the result/evidence and import within ten minutes. Then demonstrate challenge/voting/finalization in the main app's Squad voting panel and claim from Positions. The admin portal is optional. Capture public hashes for each stage before calling this public end-to-end complete. See `docs/MAIN_APP_VOTING.md` for the steps and `docs/ens/main-app-voting-fork.json` for the separate local rehearsal evidence.

## 7. Evidence to open at the booth

| Evidence | Link |
|---|---|
| First public ENS chain record | [Sepolia transaction](https://sepolia.etherscan.io/tx/0x5d15cb0ed0eb082648fd14fc6a8721bfa18c266ced079fd3a79b3a6a022496ac) |
| Mumbai engine record | [Sepolia transaction](https://sepolia.etherscan.io/tx/0x6ca7ab5cdc9774b15756e9a46a1c299ef54181357e9898975a98abc3bba217b0) |
| Public evidence-key delegation | [Sepolia transaction](https://sepolia.etherscan.io/tx/0x5c3121e80206fdad6bfb3f465f7a2506ea7cc5c9bc229074e510a7a15ef902d7) |
| Public delegated evidence write | [Sepolia transaction](https://sepolia.etherscan.io/tx/0x9ecf8577abf44057ddf2439567482744c8ce5a39ceec7bacc908d1b2f4b2e5d9) |
| Signed ENS import upgrade | [Sepolia transaction](https://sepolia.etherscan.io/tx/0x23de38671ba0839cf56d08e9db8c837d23686f300b3348eb9cc3bfd51df6ea73) |
| Factory-namehash-checked Mumbai binding | [Sepolia transaction](https://sepolia.etherscan.io/tx/0xf24250aa8e85e08cf80984efa8d639e01591581b7cfff03c8457c0ea44dbc8a8) |
| Fresh namespace/event status | [Read-only evidence](docs/ens/booth-status-sepolia.json) |
| Fresh permission/receipt checks | [Read-only evidence](docs/ens/booth-permissions-sepolia.json) |
| Signature digest matches live contract | [Live check](docs/ens/signed-import-live-check-sepolia.json) |
| Cross-event permission test | [Fork evidence](docs/ens/outcome-delegation-fork-validation.json) |
| Frozen signature schema | [Technical specification](docs/ENS_OUTCOME_SIGNATURE.md) |

Useful addresses:

| Component | Sepolia address |
|---|---|
| ENS owner / proposer | `0x034501cA001DcD286D9705AdaFbA21416c7734A0` |
| Evidence-key test delegate | `0x860eA021187e82547C84D71EA8a02Fd21B0e03d2` |
| ENS Permissioned Resolver | `0xFb1dbd6d6a93cB1724909D4C8A2370FfbfA91ed6` |
| Universal Resolver | `0xeEeEEEeE14D718C2B47D9923Deab1335E144EeEe` |
| Mumbai engine | `0xe527Fe4c9c0A3967f613AA80B7861A366DA54338` |
| SquadVoteResolver proxy | `0x4b76EE3DeA8e937676f28ea0384c1d5f03Cd70B8` |

## 8. Answers to likely ENS-team questions

**“Why ENS instead of your database?”**  
ENS gives us a publicly inspectable named publication surface and canonical routing. The import contract reads it independently. Our database still handles sessions and convenience records; it cannot invent a valid proposer signature or make an arbitrary ENS payload pass the contract's checks.

**“Can a delegate change another event?”**  
Yes, if the same resolver serves it and the delegate holds that key. We document this. The proposer signature prevents an overwritten result from being accepted as someone else's authorized outcome; it does not prevent denial of service.

**“Does an ENS record edit settle the market?”**  
No. It requires a valid signed import, the correct time window, and the challenge/finalization process. Later edits cannot change the imported snapshot.

**“Are the event names independently owned or nontransferable?”**  
No. They are currently wildcard-served records. We have not implemented tokenized member identities, nontransferable subnames or a separate resolver for each event.

**“Is this fully trustless?”**  
No. The namespace owner controls routing/records, contracts are upgradeable, and the engine owner retains the hackathon's direct resolution override. Keep the ancestor name and routing available through finalization plus a one-hour grace period. World eligibility is test-environment backed; gate bindings alone do not prove production Orb verification.

**“Is ENS central to every squad?”**  
It is central to Mumbai's checked identity and the ENS-import resolution path. Unnamed squads and direct resolution paths exist. We are showing an operational integration, not claiming the entire platform ceases to function without ENS.

## 9. Questions worth asking the ENS team

- For many squads with different proposers, what resolver/routing layout best balances operational simplicity with write isolation?
- What expiry, routing-change and renewal checks do you recommend before an onchain import and during an active vote?
- Which additional public transaction evidence would you want to see to assess our ENSv2 integration?

**Best closing line:** “We use ENSv2 to connect a readable squad identity to executable market infrastructure and a signed, contract-readable outcome publication workflow. We understand the actual permission boundaries, and we can show the receipts.”
