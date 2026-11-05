# LOPMM math

Pure Solidity pricing, with no Aqua/SwapVM imports or token custody.
`WadMath.sol`, `EventMasks.sol` and `LopmmPricing.sol` implement the bounded
TypeScript arithmetic and target policy. `LopmmQuoter.sol` exposes stateless calls.

See [design and validation](../../../../docs/protocol/SOLIDITY_PRICING.md).
Run `pnpm contracts:test` from the root to regenerate the 10,000 parity vectors
before Foundry runs. These contracts are not the production prediction engine.
