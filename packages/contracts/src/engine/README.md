# src/engine

Stateful LOPMM engine and the position token.

- `LopmmEngine.sol`: authoritative subset books and `stateVersion`, event lifecycle,
  conservative reserves, claims and excess-only withdrawal. It is the Aqua maker and
  the SwapVM Extruction target (opcode `0x20`) of its single shipped strategy.
- `VertigoPositions.sol`: one ERC-721 per position storing mask, side, purchase
  version, premium, fee, conservative maximum, requested target and every scenario
  payout. `tokenURI` renders the record and payout table onchain.

## Trade path

One exact-out `swap` on the stock `AquaSwapVMRouter` v1.0.2:

- `tokenIn` = collateral, `tokenOut` = `VertigoPositions`, `amount` = expected position ID.
- Taker `instructionsArgs` = `mask (2) | side (1) | stateVersion (8) | requestedWad (32)
| authLength (2) | auth`, where `auth = abi.encode(CapacityVoucher, signature)`.
- Taker threshold = fee-inclusive maximum payment; taker deadline = quote expiry.

The program runs Extruction into the engine, which checks router, strategy hash,
maker, token direction, state version, position ID, open events, reserves and the
`CapacityGate` voucher for the paying wallet, then sets `amountIn` to the
fee-inclusive payment. In swap mode it writes books, mints
the position to itself, reserves its maximum payout and consumes the gate allowance. Aqua then pulls the
position to the taker via `transferFrom(engine, taker, positionId)`, which ERC-721
shares with ERC-20, and pushes the collateral into the engine. Any failure reverts
the whole trade. `quote` runs the same checks without writing.

Collateral is never approved to Aqua, so the shipped strategy can only release
positions minted during a swap.

## Live-contract evidence (forks, no broadcast)

```sh
MAINNET_RPC_URL=https://ethereum-rpc.publicnode.com \
SEPOLIA_RPC=https://ethereum-sepolia-rpc.publicnode.com \
forge test --match-contract 'LopmmEngine.*ForkTest' -vv
```

- Ethereum mainnet block 26,350,010: live official router
  `0x111111338c5091E8440b67B168bAe16a668AC0De` (runtime 20,541 bytes, EIP-712
  "1inch SwapVM v1.0" / "1.0.2", `AQUA()` = registry) and official registry
  `0x1111113CCf1426A8E30e2bfF5E005d929bF6a90a` (code hash `0x720bc0…41f8`).
  Two wallets buy one- and three-leg position tokens, events resolve, both claim.
- Sepolia block 12,070,842: same registry code hash; the current router has no code
  there, so the test redeploys stock v1.0.2 bound to the official registry and runs
  the same scenario. This is the planned Sepolia deployment path.

## Not yet implemented

- God mode: the engine owner's `closeAndResolve(id, outcome)` ends trading on an event now and
  posts its final outcome in one transaction (used by the admin portal). Final results stay
  immutable; positions, books and funds are untouched.
- Each event has its own resolver fixed at definition (a named member, or the operator for
  objective events); squad voting/finalizer and CRE are later work and can become that resolver.
- Public Sepolia broadcast and committed deployment manifest.

## Upgradeability

Every engine (public and squad) is a `BeaconProxy` of one `LopmmEngine` implementation and every
positions token a `BeaconProxy` of one `VertigoPositions` implementation, created and initialized
atomically by `src/squads/VertigoFactory.sol`. Each proxy has its own storage, collateral,
positions and Aqua strategy; `initialize` runs once and the implementations are locked.
Upgrading the engine or positions `UpgradeableBeacon` upgrades every engine at once; the
beacon owner (the deployer for the hackathon, transferable to a multisig) can therefore change
the code that holds each engine's collateral. Storage is append-only across upgrades.
`CapacityGate` and `VertigoFactory` sit behind UUPS (`ERC1967Proxy`) proxies with owner-only
`upgradeToAndCall`; the gate's EIP-712 domain uses the proxy address, so vouchers survive
upgrades. Covered by `test/integration/Upgrades.t.sol`.

Measured with the committed compiler settings (Cancun schedule): engine implementation runtime
22,517 bytes, positions 10,567, gate 9,670, factory 9,554; a three-leg router swap costs about
3.52M gas on a clone (3.36M before clones). Sepolia now runs the Amsterdam schedule, which prices
new state far higher: on an anvil Sepolia fork the first three-leg trade used 6.66M gas.
