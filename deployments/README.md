# Deployment records

`11155111.json` is the Sepolia deployment of 6 November 2026, written by
`packages/contracts/script/DeployEngine.s.sol` from the broadcast and extended with every
receipt. Engine, positions, gate and factory addresses are proxies and stay stable across
upgrades. Do not use zero addresses as working deployments.

Manifests include chain ID,
source commit, compiler/settings, upstream revisions, deployment blocks, collateral
address/decimals, public and squad engines, vaults, event registries, factory,
allowance gate, custom router, official Aqua registry, ENS names/pinned resolvers/
finalizer, and CRE forwarder/report identity/mode. Record deployment receipts in the chain manifest.

The router must be bound to the same registry used by the vault. Local/fork evidence
must be separately labeled. No wallet keys or authenticated RPC endpoints.
