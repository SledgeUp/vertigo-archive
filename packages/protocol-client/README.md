# @vertigo/protocol-client

Legacy contract client: ABIs, chain reads, onchain pricing cross-checks, transaction builders, positions, ENS voting and historical replay. Consumer points commands will use a separate application contract, not these wallet transaction builders.

See [current status](../../docs/STATUS.md), [interface proposal](../../docs/INTERFACES.md) and [consumer delivery plan](../../docs/consumer/TEAM_BUILD_PLAN.md).

Commands: `pnpm --filter @vertigo/protocol-client typecheck`. The Next.js build validates its browser consumer.

## Aqua/SwapVM helper

Import buildAquaSwapTransaction from @vertigo/protocol-client/aqua. The root entry exports the HTTP client without loading protocol SDKs. The helper preserves A's five-argument v1.0.2 token-pair encoder, positive input/output checks and nonzero uint40 deadline. It is not a LOPMM authorization builder.

Aqua SDK 0.3.0, SwapVM SDK 0.4.0 and viem 2.48.4 stay pinned with the reviewed ESM import patch. Run `pnpm --filter @vertigo/protocol-client build` and `pnpm --filter @vertigo/protocol-client test` (the test command also builds the helper). Only run fixtures:write for a deliberate reviewed fixture change, followed by Foundry compatibility tests.

## LOPMM engine client

Import from `@vertigo/protocol-client/engine`; the root entry stays the HTTP client.

- `lopmmEngineAbi`, `vertigoPositionsAbi`, `capacityGateAbi`: generated from Foundry output
  (`pnpm --filter @vertigo/protocol-client abi:write` after `forge build`; tests fail if stale).
- `selectionFromLegs`: sorted legs to engine `mask`/`side` (lowest event ID most significant).
- Reads (viem `PublicClient`): `readEngine`, `readQuote` (probabilities and feasible bounds),
  `previewOrder`, `readPosition`.
- Builders: `buildApproveTransaction`, `buildTradeTransaction`, `buildQuoteCall`,
  `buildClaimTransaction`, `encodeCapacityAuth`, `encodeTradeArgs`.
- Squads: `buildCreateSquadTransaction` (creator approves funding to the factory first) and
  `readSquads`; `vertigoFactoryAbi`.
- **Amount-based trading** (what members type): `quoteByAmount(client, engine, { legs, amountUsdc,
  humanId?, deadline })` reads the engine's live books at one block, runs the contract-identical
  `lopmm-core` bounded-grid search for the largest position the amount buys (capped by the
  member's remaining daily allowance when `humanId` is given), cross-checks the result against the
  engine's own `previewOrder` at that block, and returns a `Quote` in the `@vertigo/interfaces`
  shape plus the data to trade. `buildAmountTrade(result, { voucher, signature })` returns
  `approve` (exact payment) and `trade` (router `maxIn` = the typed amount, bound to the quote's
  `stateVersion`). Typed failures: `AMOUNT_TOO_SMALL`, `NO_FEASIBLE_TARGET`, `ALLOWANCE_EXHAUSTED`.
- `readPositionsOf(client, engine, positions, owner, { fromBlock })`: holdings rebuilt from
  ERC-721 Transfer logs since the deployment block, with status `open | claimable | claimed |
  lost` and the payout the engine pays now (contract-identical Void averaging).
- `readSquadMeta(client, registry, engine)`: members, published event text, active parlays.
- `prepareTrade` reads authoritative state and returns the wallet transaction bound to the
  exact state version, expected position ID and fee-inclusive payment cap, plus the matching
  router quote call (send it from the trader).

The UI never builds SwapVM bytes: it passes legs, target and the API's voucher to
`prepareTrade` and asks the wallet to send `approve` then `transaction`.
`test/engine-fixture.mjs` and `EngineClientParity.t.sol` keep the encoding byte-identical to
the Solidity encoders that the executing engine tests use.

### Fork demo

```sh
anvil --fork-url $SEPOLIA_RPC --chain-id 11155111
DEPLOYER_PRIVATE_KEY=... CAPACITY_SIGNER_ADDRESS=... \
  forge script script/DeployEngine.s.sol --root packages/contracts --rpc-url http://127.0.0.1:8545 --broadcast
TRADER_PRIVATE_KEY=... CAPACITY_SIGNER_PRIVATE_KEY=... RESOLVER_PRIVATE_KEY=... \
  pnpm --filter @vertigo/protocol-client exec tsx scripts/demo-trade.mjs 0:Y,1:Y,2:N 20000000000000000 --settle
```

The demo signs a voucher like the API issuer, approves, trades through the router, prints the
position token and its onchain `tokenURI`, then (anvil only) warps past close, resolves and
claims. `--squad` first creates and funds a squad engine through the factory and trades there.
Recorded on a Sepolia fork (block 12,071,016, official registry): a three-leg YYN
position paid 16.075885 test tokens (fee 0.048084) and claimed 30.870917 after Yes/Yes/No.
Fork runs are not public broadcasts.
