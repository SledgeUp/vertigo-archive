# @vertigo/protocol-client

Owner: A; application draft contributed by B.

Typed HTTP client and labeled fresh-book fixtures. LOPMM contract reads, prediction trade/claim builders and custom execution encoding remain pending. TypeScript source exports are consumed by workspace tooling.

See [current status](../../docs/STATUS.md), [interface proposal](../../docs/INTERFACES.md) and [implementation plan](../../CODEBASE_PLAN.md).

Commands: `pnpm --filter @vertigo/protocol-client typecheck`. The Next.js build validates its browser consumer.

## Aqua/SwapVM helper

Import buildAquaSwapTransaction from @vertigo/protocol-client/aqua. The root entry exports the HTTP client without loading protocol SDKs. The helper preserves A's five-argument v1.0.2 token-pair encoder, positive input/output checks and nonzero uint40 deadline. It is not a LOPMM authorization builder.

Aqua SDK 0.3.0, SwapVM SDK 0.4.0 and viem 2.48.4 stay pinned with the reviewed ESM import patch. Run `pnpm --filter @vertigo/protocol-client build` and `pnpm --filter @vertigo/protocol-client test` (the test command also builds the helper). Only run fixtures:write for a deliberate reviewed fixture change, followed by Foundry compatibility tests.
