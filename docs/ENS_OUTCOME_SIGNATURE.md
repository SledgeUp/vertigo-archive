# ENS outcome proposals: signed import (frozen v1)

Engineer A's reply to [ENS_OUTCOME_HANDOFF.md](ENS_OUTCOME_HANDOFF.md). The schema below is
**frozen**: the live contract verifies exactly this. Any change needs a new version label and a
resolver upgrade.

Decision: we keep the shared resolver and use **signed authorization**, as B recommended. We did
**not** build per-event write isolation. Any wallet holding the `org.vertigo.outcome` text role can
overwrite another event's record, which blocks that import (denial of service). It still cannot
make the contract accept an outcome the designated proposer did not sign. Direct `propose` remains
the proposer's fallback.

## Live on Sepolia

| What | Value |
| --- | --- |
| SquadVoteResolver proxy (address unchanged) | `0x4b76EE3DeA8e937676f28ea0384c1d5f03Cd70B8` |
| New implementation (Etherscan-verified) | `0x65A96D6A55B891CE95dD1dA3F5F82c49c9D1dAD0` |
| Upgrade tx (`upgradeToAndCall` + `initializeEns`) | `0x23de38671ba0839cf56d08e9db8c837d23686f300b3348eb9cc3bfd51df6ea73` (block 12,075,052) |
| Mumbai name binding (`registerEnsName`) | `0xf24250aa8e85e08cf80984efa8d639e01591581b7cfff03c8457c0ea44dbc8a8` (block 12,075,053) |
| Universal Resolver used for routing | `0xeEeEEEeE14D718C2B47D9923Deab1335E144EeEe` (viem's Sepolia default) |
| Bound squad | `0xe527…4338` = `mumbai.vertigo-mumbai-2026.eth`, node `0x7668…593f` (equal to the factory `ensNode`) |

Capability check: `eventNameOf(engine, id)`, `previewEnsProposal(engine, id)` and
`proposeFromEns(engine, id)` exist on the proxy. Receipts are in `deployments/11155111.json` under
`voteResolverEnsUpgrade`.

## Records on `event<id>.<squad>`

Both records live on the same name, `event<id>.<squad>` (for example
`event2.mumbai.vertigo-mumbai-2026.eth`). Use the contract's `eventNameOf(engine, id)` to get the
DNS-encoded bytes for `setText(bytes,string,string)`.

1. `org.vertigo.outcome`: the unchanged v1 payload from `packages/ens/src/outcomes.ts`:
   `v1;engine=<lowercase 0x address>;event=<0-7>;outcome=YES|NO;evidence=<https|ipfs|ar URI>`
   - At most 256 ASCII bytes.
   - The evidence URI must have at least one character after the scheme, using only characters
     0x21–0x7E, with no `;`.
2. `org.vertigo.outcome.signature`: `v1;deadline=<uint64 decimal>;signature=<0x lowercase hex>`
   - The deadline is in canonical form: no leading zeros.
   - The record is at most 1,024 bytes.
   - The signature is 65 ECDSA bytes from an externally owned account, or any ERC-1271 bytes if
     the proposer is a contract wallet (checked with OpenZeppelin `SignatureChecker`).

## EIP-712 typed data

```ts
domain = { name: 'VertigoEnsOutcome', version: '1', chainId: 11155111,
           verifyingContract: '0x4b76EE3DeA8e937676f28ea0384c1d5f03Cd70B8' }
types = { EnsOutcome: [
  { name: 'engine', type: 'address' },
  { name: 'eventId', type: 'uint8' },
  { name: 'eventNode', type: 'bytes32' },    // namehash(event<id>.<squad>)
  { name: 'criteriaHash', type: 'bytes32' }, // engine.eventInfo(id).criteriaHash
  { name: 'closesAt', type: 'uint64' },      // engine.eventInfo(id).closesAt
  { name: 'payloadHash', type: 'bytes32' },  // keccak256(bytes(exact org.vertigo.outcome string))
  { name: 'deadline', type: 'uint64' },      // >= now at import, <= closesAt + 600
]}
```

The signer must be `voteOf(engine, id).proposer`. The live contract's
`ensOutcomeDigest(engine, id, payloadHash, deadline)` returns the digest for cross-checking.

Parity evidence: [`docs/ens/outcome-signature-digest-sepolia.json`](ens/outcome-signature-digest-sepolia.json)
shows the viem `hashTypedData` result equal to the live contract digest. Rerun it with
`node packages/protocol-client/scripts/check-ens-digest.mjs`.

## What `proposeFromEns(engine, eventId)` checks

Anyone may call it.

1. The vote must be `Open`, and the time must be within `[closesAt, closesAt + 10 min]`.
2. The engine's DNS name must be registered, and its namehash must equal the factory `ensNode`.
   The event name is then `event<id>.` plus that name.
3. `UniversalResolver.findResolver(eventName)` must return a resolver that has code, and a node
   equal to the computed event node. Otherwise the call reverts with `EnsRouting`. The records are
   read only from that canonical resolver.
4. Both records are read through ENSIP-10 `resolve(name, text(node,key))`. Any revert, including
   `OffchainLookup`, fails closed with `EnsLookupFailed`.
5. Both records must parse strictly. An empty or malformed record reverts with `MalformedRecord`.
   A record for another engine or event reverts with `WrongTarget`.
6. The deadline must be valid (otherwise `SignatureExpired`), and the signature must come from the
   proposer (otherwise `BadSignature`).
7. The contract snapshots `{eventNode, payloadHash, resolver, deadline}` in `ensProposalOf`, and
   the outcome and evidence in `voteOf`. It emits `Proposed` and `ProposedFromEns`. After this,
   record edits have no effect, and the normal challenge, vote and finalize steps apply.

## Client helpers (`@vertigo/protocol-client/engine`)

- `readEnsOutcomeContext(client, resolver, engine, id)` returns:
  - `dnsName` and `eventNode`
  - `criteriaHash` and `closesAt`
  - `proposer`, `phase` and `maxDeadline`
- `ensOutcomeTypedData(context, payload, deadline)` returns the argument for wallet
  `signTypedData`. It rejects a deadline later than `maxDeadline`.
- `encodeEnsSignatureRecord(deadline, signature)` returns the canonical value for the second
  record.
- `previewEnsProposal(client, resolver, engine, id)` returns
  `{ ok, outcome, evidence, snapshot }`, or `{ ok: false, reason }` with the contract's error
  name. Use it to read back and check before importing.
- `voteTransactions.proposeFromEns(resolver, engine, id)` and
  `voteTransactions.registerEnsName(resolver, engine, dnsName)` build the two transactions.
- `ENS_OUTCOME_KEY`, `ENS_OUTCOME_SIGNATURE_KEY` and `dnsNamehash`.

Publishing flow for the UI:
1. Read the context.
2. Encode the payload with `encodeOutcomeRecord`.
3. The proposer signs the typed data.
4. Run `setText` for both records on the canonical resolver.
5. Run `previewEnsProposal` (it must return `ok`).
6. Send `proposeFromEns`.

## Operational notes

- Only the Mumbai squad has an ENS node. The hackathon squads were created without one, so they
  cannot be bound to a name, by design.
- Keep `vertigo-mumbai-2026.eth` registered and its resolver routing unchanged until every
  ENS-imported vote is finalized, plus 1 hour.
- The resolver's upgrade key is still the deployer, which is the hackathon trust caveat already
  documented.

## Tests

- `test/integration/SquadVotingEns.t.sol` has 13 tests, including:
  - the namehash matching the live factory node and the Universal Resolver
  - forged and wrong-payload signatures
  - deadlines and windows
  - wrong target and empty records
  - nine non-canonical payloads and four non-canonical signature records
  - routing changes, a broken Universal Resolver and `OffchainLookup`
  - snapshots that cannot change
  - a challenge overriding the import
  - the direct-propose fallback
- `test/integration/SquadVotingEnsFork.t.sol` ran on a Sepolia fork: the live proxy was upgraded in
  place, records were written to B's real resolver (impersonating the name owner, on the fork
  only), and the vote was imported and finalized through the real Universal Resolver.
- The full Foundry suite has 210 tests passing, plus 5 fork tests that are skipped without an RPC.
  The protocol-client has 27 tests passing.
