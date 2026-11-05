# @vertigo/protocol-client

Owner: Engineer A. Provides the typed `buildAquaSwapTransaction` helper for the
pinned five-argument SwapVM v1.0.2 token-pair flow. It enforces positive input/min
output, distinct tokens, an Aqua-mode order and a nonzero uint40 deadline.

This is plumbing only: a LOPMM engine trade request, identity authorization and
state-version protection are not frozen or implemented. UI components must not
build opcode bytes themselves. Caller supplies the custom router address; no
production-network default is silently applied to Sepolia.

Dependencies: Aqua SDK 0.3.0, SwapVM SDK 0.4.0 and viem 2.48.4. pnpm applies the
reviewed ESM import extension patch from root patches/. SDK output is checked
against Solidity MakerTraits/TakerTraits and the real router interface.

```sh
pnpm --filter @vertigo/protocol-client build
pnpm --filter @vertigo/protocol-client test
```

Run `pnpm --filter @vertigo/protocol-client fixtures:write` only for a deliberate,
reviewed fixture update, then run the Foundry compatibility tests. Ordinary test
runs compare the fixture; they never silently regenerate it.
