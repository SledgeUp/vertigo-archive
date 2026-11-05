# ENS integration evidence

Status: implementation helpers and unit tests only. No owned namespace, real onchain permission grant or transaction is recorded yet.

Implemented: name normalization, direct text(bytes32,string) reads through an explicitly configured resolver, DNS-encoded setText(bytes,string,string) calldata preparation, Sepolia chain/code checks for reads, wallet eth_call simulation and confirmed write receipt in UI.

Not implemented/verified: v2 registration and parent ownership, official deployment provenance, delegated rights, nontransferability, expiry/locking, proposed outcome bytes and finalizer.

A configured contract serving text does not prove ENSv2 eligibility. Before submission, record actual names, network, upstream addresses/versions, registration and read/write/grant/revoke transaction hashes, rejected wrong-role call, and finalization/claim evidence. Default role assumptions must be checked against current official contracts.

References: https://docs.ens.domains/ensv2/permissioned-resolver/ and https://docs.ens.domains/learn/deployments/
