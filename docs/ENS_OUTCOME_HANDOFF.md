# ENS outcome proposal validation — 6 November 2026

Historical validation of the original unsigned design. The corrected signed implementation is now live; see [ENS_OUTCOME_SIGNATURE.md](ENS_OUTCOME_SIGNATURE.md). The main-app signing/publication/import flow has since been integrated locally and is awaiting its three-member public wallet test.

Original status: the design is NOT validated as written. The deployed resolver has no per-name role isolation. Do not deploy an outcome reader which treats a shared-resolver write as the designated proposer's authorization. No live resolver permissions, records or proxy implementation were changed in this validation. Existing squad work remains intact.

## Reply to Engineer A's six points

1. **Names: accept `event<id>.<squad>`**, with canonical decimal event IDs 0–7, no leading zeros. Check the factory entry exists and its ensNode is nonzero. You cannot recover a DNS name from a namehash. Register the normalized DNS-encoded squad name against the engine and verify its computed namehash equals the factory ensNode, then prefix the DNS label `event<id>`. Recompute and check the full event namehash too. Anyone may register the matching name bytes; equality with the immutable factory node is the authority, not the caller. Do not accept an arbitrary DNS name paired with the right inner node: this resolver ignores that inner node.

2. **Read using ENSIP-10**:

```solidity
interface IExtendedTextResolver {
    function resolve(bytes calldata dnsName, bytes calldata data)
        external view returns (bytes memory);
}
bytes memory result = IExtendedTextResolver(
    0xFb1dbd6d6a93cB1724909D4C8A2370FfbfA91ed6
).resolve(
    hex"066d756d626169137665727469676f2d6d756d6261692d323032360365746800",
    abi.encodeWithSignature("text(bytes32,string)", bytes32(0), "org.vertigo.engine")
);
string memory value = abi.decode(result, (string));
// Verified on Sepolia: 0xe527Fe4c9c0A3967f613AA80B7861A366DA54338
```

The zero inner node works because records are selected from dnsName. A correct namehash is also accepted. For event2 prefix the above DNS bytes with `hex"066576656e7432"`; read key `org.vertigo.outcome`. It succeeds and returns an empty string today. **Empty is not a proposal.** `resolve` returns bytes containing ABI(string); Solidity decodes the returned bytes once. Raw eth_call returndata requires decoding outer bytes then inner string. The standard text selector is an inner dispatch profile, not a callable getter on this deployed resolver. Writes remain `setText(bytes dnsName,string key,string value)`.

Public live evidence, including exact calldata and raw results: docs/ens/outcome-read-validation-sepolia.json. Parent getSubregistry is zero. Live checked block 12074825.

3. **Payload: accept the proposed v1 layout as a data encoding, not authorization**:

`v1;engine=<lowercase 0x address>;event=<canonical decimal id>;outcome=YES|NO;evidence=<uri>`

Strict ASCII, maximum 256 bytes total, exact field order/spelling, nonzero matching engine, matching event ID, no Void. Reject malformed/extra fields and delimiter ambiguity. The implemented codec accepts https://, ipfs:// and ar:// evidence URIs; semicolons must be percent-encoded. Evidence content is evidence for the squad to review, not automatically established truth. Parsing helpers are in packages/ens/src/outcomes.ts; mirror their constraints in Solidity. There is deliberately no unsupported live proposal submission builder.

4. **Permissions: CORRECTION REQUIRED**. `grantSetterRoles(setText(eventName,key,value), proposer)` grants the text key over ALL names in this resolver. Name and value are ignored in resource computation. Resource = keccak256(bytes(key)); role = 1 << 4. A grant on event1 permits editing event2 and the squad/parent under the same resolver. Existing tests prove other keys and unrelated wallets are rejected; they never proved per-name isolation. New real-Sepolia fork test `testOutcomeGrantIsNotIsolatedToOneEventName` proves the cross-event write succeeds. Root/admin roles remain broader trust powers.

Recommended correction while keeping the shared resolver: require a signature by vote.proposer over the exact payload and event context. To preserve the two-argument proposeFromEns API, publish a second record, `org.vertigo.outcome.signature`, carrying a canonical deadline and signature. Suggested value: `v1;deadline=<canonical uint64>;signature=<0x ECDSA signature>`. A must freeze and document the typed-data format before the UI signs it. Suggested EIP-712 domain: name=VertigoEnsOutcome, version=1, chainId=11155111, verifyingContract=the existing SquadVoteResolver proxy. Suggested primary struct EnsOutcome fields, in this order: engine address, eventId uint8, eventNode bytes32, criteriaHash bytes32, closesAt uint64, payloadHash bytes32, deadline uint64. Require recovered signer == vote.proposer (or SignatureChecker for contract proposers), deadline current and no later than closesAt + PROPOSAL_WINDOW, and all context matches the open vote. Snapshot the exact payload hash and evidence when accepting it. An authorized text-key writer could still overwrite another record and deny service, but could not forge the other proposer's signed outcome. Direct propose remains an available proposer-only fallback.

If strict per-event **write isolation** is required, a new event/subtree resolver and registry routing are necessary; a shared-resolver role grant cannot provide it. A separate resolver per squad still gives each proposer access to other events in that squad. Do not silently describe signed authorization as write isolation.

5. **Snapshot: accept, with checks at import**. Preserve existing proposal window, proposer/event binding and phase checks, and the existing challenge/vote/finalize state machine. Reject unset, stale, malformed and wrong-engine/event records. At import, check the name's current canonical routing using the appropriate onchain Universal Resolver interface; a direct call to an old resolver can return stale data even after expiry or reassignment. A fixed ENS resolver call alone does not establish that the name remains live. Fail closed on offchain lookup requirements in this onchain-only path. Keep routing and the registered ancestor alive until finalization + one hour. These wildcard event names currently have no individually registered expiry; ancestor expiry/routing controls their availability. After snapshot, edits must not change the in-progress proposal. Upgrades/admin overrides remain the hackathon's existing trust caveats.

6. **UI: publication → read-back → import**, after A implements the corrected signature contract and exposes its exact typed-data schema and capability. Publishing must use the designated proposer and check current canonical resolver, event name and payload context. Read back and compare before calling proposeFromEns. Anyone may import an already authenticated record; this must not let them select or alter the outcome. Disable submission while the deployed proxy lacks the method. Never silently send an unsupported call or claim the proxy was upgraded.

## Implemented and verified here

- ENSIP-10 call builder and nested-return decoder.
- Factory-node-bound event name builder and strict payload codec.
- 14 ENS package tests passing, including the new codec/name/read tests.
- Three real-resolver fork tests passing, including a cross-event grant counterexample. Local fork only, no public permission grants.
- Read-only live call evidence for populated squad records and an empty event record.

Next dependency: Engineer A confirms the signed authorization schema (or commits to per-event resolver isolation), implements and tests the upgrade, and supplies its deployed capability/receipt. The complete Publish + Submit UI is intentionally not claimed implemented against the current proxy: point 4 is false and the required authenticated contract entrypoint does not exist yet.

Primary reference: https://docs.ens.domains/ensv2/permissioned-resolver/ (argument-scoped roles ignore names; reads go through resolve). Live fork results and committed code take precedence over assumptions about a standard Public Resolver.
