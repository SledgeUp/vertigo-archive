# Uniswap developer feedback

Feedback from building Vertigo's Uniswap v4 venue at ETHGlobal Mumbai 2026. Vertigo uses a
custom-accounting `beforeSwap` hook that turns a v4 swap into a prediction-market trade (zero
output, NFT minted by our engine). Integration notes: [docs/uniswap/INTEGRATION.md](docs/uniswap/INTEGRATION.md).

## What worked well

- **The `BeforeSwapDelta` custom-accounting model is exactly what a non-AMM venue needs.** We
  consume the whole exact-input amount in `beforeSwap`. `Pool.swap` returns early for a zero
  amount, so there's no liquidity, no price move and no special casing.
- **`msgSender()` on the Universal Router** solved trader identity cleanly. Our sybil-resistance
  allowance (World ID) is charged to the wallet that actually paid, not the router.
- **Hook permissions encoded in the address,** plus `Hooks.validateHookPermissions`, made
  misconfiguration fail at deploy time rather than at swap time.
- **The official Sepolia deployments** (PoolManager, Universal Router, Permit2) were live and
  behaved exactly like mainnet in fork tests.

## Friction we hit

1. **The `IV4Router.ExactInputSingleParams` layout changed on v4-periphery `main`** (a
   `minHopPriceX36` field was added in March 2026). The Universal Router deployed on Sepolia still
   uses the original layout, and the docs don't say which periphery commit each deployed router
   matches. We only caught it by checking the git history. A version-to-commit table on the
   deployments page would save hours.
2. **v4-periphery has no release tags,** so pinning a dependency means picking an arbitrary commit.
   Combined with `PoolManager.sol` pinned to `pragma 0.8.26`, a project on solc 0.8.30 has to
   import interfaces and libraries selectively. Tagged releases with floating-pragma interface
   packages would help.
3. **The order of SETTLE versus SWAP isn't documented for custom-accounting hooks.** Our hook
   `take`s the input inside `beforeSwap`, which only works if the router settled first. The
   typical `SWAP → SETTLE_ALL → TAKE_ALL` examples leave the PoolManager without the input at hook
   time. A short note in the custom-accounting guide would prevent this trap.
4. **`HookMiner` lives in `test/shared`** in v4-periphery, not in `src`. It's easy to miss, and you
   can't import it as a library without pulling in test paths.
5. **There are no examples of zero-output swaps** or hooks that mint an NFT instead of returning a
   currency. A non-fungible-output example would help prediction-market and options builders.

## Suggestions

- Publish a "which periphery commit is this router" mapping for every deployed Universal Router.
- Add a custom-accounting example that settles before swapping and passes the trader through
  `msgSender()`.
- Tag v4-periphery releases.
