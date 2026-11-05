# ENS integration evidence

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
