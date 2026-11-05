# @vertigo/lopmm-core

Engineer A's pure TypeScript WAD pricing model. No Aqua, SwapVM, chain client or
application dependencies. Supports engine-scoped sparse state, 1–3-leg routing,
preview/commit simulation, actual scenario payouts, Void and bounded budget search.

```ts
import { LopmmMarket, WAD, parseUnits, findAffordableTarget } from '@vertigo/lopmm-core';

const market = new LopmmMarket({
  engineId: 'fixture-squad', eventCount: 3, liquidityWad: WAD, feeBps: 30n,
});
const preview = market.previewOrder(0b011, 0b11, parseUnits('0.5'));
// premiumUsdc, feeUsdc, totalPaymentUsdc and payoutUsdc are raw 6-decimal bigint units.
// stateVersion, effectiveProbabilityWad and the complete payout table travel with the quote.
const affordable = findAffordableTarget(market, 0b011, 0b11, 1_000_000n);
// Highest affordable grid candidate, not a claimed continuous optimum.
```

Use preview methods for read-only requests. tradeOrder/tradeDistribution mutate
only this in-memory simulation. Reconstruct a model from a consistent engine
snapshot when production reads exist; do not treat client-supplied state as truth.
JSON boundaries must serialize bigints as strings. No token payment is executed.

```sh
pnpm --filter @vertigo/lopmm-core build
pnpm --filter @vertigo/lopmm-core test
```

Tests require Python >=3.11 for the independent 70-digit Decimal oracle (standard
library only). The suite includes 10,000 deterministic parity trades with seed
20261105; no paid network/API access is needed.

Read [the target/rounding/search policy](../../docs/protocol/PRICING.md) before
integration. There is a reproduced nonmonotonic cost case: do not use binary
search. Priced targets reject infeasibility rather than clamp. No-op and dust
previews must not be submitted as executable trades. Solidity parity and the
custom SwapVM LOPMM instruction remain pending.
