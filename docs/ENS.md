# ENS integration evidence

## Main-app voting integration — 6 November 2026

The Squad tab now includes opening/frozen electorate, direct fallback, challenge,
one-time Yes/No/Void votes and finalization, alongside signed ENS publication and
import. Both outcome record keys are available for explicit grant/revoke with
the existing resolver-wide scope acknowledgement. ENS-linked factory pools bind
their matching DNS name for vote imports. See `MAIN_APP_VOTING.md` for the full
wallet walkthrough.

The HTTP API completed signed ENS import, challenged majority finalization and
exact winning/zero settlement against the real deployed contracts on a local
Sepolia fork. Unchallenged and both timeout branches also passed. Evidence:
`ens/main-app-voting-fork.json`. This test used local impersonation and proof
fixtures; the public ENS voting cycle still awaits a corrected event and wallet
signatures. Event 3's contradictory wording is preserved, not treated as Yes.

## Current booth snapshot — 6 November 2026, 17:34 IST

See [Vertigo ENSv2 Booth Brief](../Vertigo%20ENSv2%20Booth%20Brief.md) for the current pitch, demo route and evidence. Parent/Mumbai resolution and the engine record are live. Public grant 0x5c3121e80206fdad6bfb3f465f7a2506ea7cc5c9bc229074e510a7a15ef902d7 and delegated write 0x9ecf8577abf44057ddf2439567482744c8ce5a39ceec7bacc908d1b2f4b2e5d9 were independently reverified; the delegate currently has no scoped/root write right and its write simulation reverts. A separate public revocation receipt is not saved. Signed ENS import is deployed with proposer-signature authorization, and import/finalization have passed a real-contract fork. Public publication/import/finalization remain pending a corrected event: event 3 has contradictory before-close import criteria, while requested event 4 is not yet defined at the read snapshot. Current evidence is in ens/booth-status-sepolia.json and ens/booth-permissions-sepolia.json.

The milestone notes below are historical and may describe work as pending that was completed later.


Status: parent registration/ownership and resolver verified on Sepolia. Parent and squad wildcard reads work. Owner write simulation passes and an unrelated wallet reverts. The user published the first squad chain record, verified by receipt and read-back. Delegated permission transactions remain pending.

Implemented: name normalization, Universal Resolver text reads checked against the configured resolver, DNS-encoded setText(bytes,string,string) calldata preparation, Sepolia chain/code and actual resolver checks for reads, wallet eth_call simulation and confirmed write receipt in UI.

Remaining: additional squad/member/event metadata, resolver-instance provenance beyond its registered pointer, delegated rights, nontransferability, expiry/locking, proposed outcome bytes and finalizer.

A configured contract serving text does not prove ENSv2 eligibility. Before submission, record actual names, network, upstream addresses/versions, registration and read/write/grant/revoke transaction hashes, rejected wrong-role call, and finalization/claim evidence. Default role assumptions must be checked against current official contracts.

References: https://docs.ens.domains/ensv2/permissioned-resolver/ and https://docs.ens.domains/learn/deployments/

## Live setup in progress — 5 November 2026

Verified owner: 0x034501cA001DcD286D9705AdaFbA21416c7734A0. Parent: vertigo-mumbai-2026.eth. Registry status is REGISTERED. Resolver: 0xFb1dbd6d6a93cB1724909D4C8A2370FfbfA91ed6. The registry currently has no subregistry; mumbai.vertigo-mumbai-2026.eth is served through wildcard resolution, not an independently owned token. Public read and simulation evidence: docs/ens/namespace-sepolia.json. The earlier zero-balance wallets are superseded.

The ignored root .env now has the verified parent/resolver and squad inspection name. The API has been reloaded. Completed wallet action: org.vertigo.chain = 11155111 on mumbai.vertigo-mumbai-2026.eth. No engine address or event outcome is being invented.

1. Completed: owner wallet has Sepolia test ETH for gas.
2. Completed by user: parent registered through the Sepolia ENS app.
3. Completed: registry ownership, registered resolver pointer and Universal Resolver reads checked; local configuration updated. Registration transaction hash has not been supplied.
4. Use a dedicated resolver for the squad's subtree. Initial owner-managed record names: mumbai.<parent>, members.alice.mumbai.<parent>, members.bob.mumbai.<parent>, events.demo.mumbai.<parent>. These are wildcard-served records initially, not separately owned subname tokens. Full registry-based ownership and nontransferability remain subsequent work.
5. Write/read a harmless metadata record first, then test another wallet's rejected write. Delegate only the intended text key, verify allowed and denied calls, revoke it and verify rejection. Resolver permissions apply across its record bundles, so per-squad isolation needs separate resolver instances. Do not publish a fabricated engine address or finalized outcome.

Official sources checked: https://docs.ens.domains/learn/deployments/, https://docs.ens.domains/ensv2/subnames/, https://docs.ens.domains/ensv2/permissioned-resolver/, https://docs.ens.domains/ensv2/tutorial-app-developers/.

Repeat the public preflight with pnpm --filter @vertigo/ens preflight <owner> <parent.eth>. It performs reads only. Registration, permission grants and records require wallet signatures.

## Confirmed first record

Transaction 0x5d15cb0ed0eb082648fd14fc6a8721bfa18c266ced079fd3a79b3a6a022496ac succeeded on Sepolia in block 12071003, from the verified owner to the configured resolver. Decoded setText targets mumbai.vertigo-mumbai-2026.eth, key org.vertigo.chain, value 11155111. Universal Resolver read-back returns 11155111. This was a broadcast transaction following the UI simulation, not merely an eth_call. Public evidence: docs/ens/record-chain-sepolia.json. Member/event records, delegated grant/revoke, independently owned subname tokens and settlement remain pending.

## Permission delegation implementation — 6 November 2026

The Squad screen now contains a complete owner/delegate workflow. It defaults to mumbai.vertigo-mumbai-2026.eth, delegate 0x860eA021187e82547C84D71EA8a02Fd21B0e03d2, and org.vertigo.evidence. The grant uses grantSetterRoles with encoded setText; revoke uses keccak256(key), ROLE_SET_TEXT (16) and the delegate. Neither operation grants admin/root permissions. The owner is determined by actual onchain admin authority, not merely a configured wallet string.

The scope checkbox explicitly covers this key across ALL names served by the resolver. Onchain status shows key-level and root-level write access, current wallet administration rights and delegate administration rights. Revoking a scoped grant does not revoke root roles or existing admin rights; the app warns if either survives. It does not silently remove broader powers. Separate resolver instances are necessary for squad isolation.

Public wallet steps (three transactions, each signed by the user):
1. Connect/authenticate the owner on Sepolia. Check onchain access, simulate delegate write (expected rejection), acknowledge scope, then Grant selected key.
2. Connect/authenticate the delegate. Check access, simulate (expected allowed), then Publish as delegate. The app checks receipt success and reads the value back through ENS. Test a different ungranted key with simulation if desired; no rejected public transaction needs to be sent.
3. Reconnect/authenticate the owner, acknowledge scope, and Revoke selected key. Simulate delegate write again (expected rejection) and confirm Can write: no. Existing metadata remains saved.

Transaction evidence is server-verified against chain, sender, destination, exact calldata and successful receipt before SQLite persistence; permission snapshots are recorded with it. Simulations are separately saved, with no fake transaction hash. Check onchain access reloads saved transaction evidence; Verify receipt again retries recording without resending a transaction. GET /api/ens/permission-evidence and /api/ens/permission-checks require wallet authentication. The backend never signs permission or record transactions.

Validation: 41 application/helper tests pass, workspace type checks and production frontend build pass. Two Foundry tests pass against the actual deployed resolver on a local Sepolia fork at block 12071003: grant, allowed write/read-back, rejected wrong-key and unauthorized grant, revoke, rejected subsequent write, retained record, and surviving broader root permission. Test impersonation changes only isolated fork state; no public permission changes were broadcast. Live read-only preflight confirms the owner can manage this key and the selected delegate currently has no write grant. Public grant/write/revoke receipts remain pending user signatures.
