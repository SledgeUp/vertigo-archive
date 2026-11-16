# Execution evidence

Updated 6 November 2026. Public Sepolia deployment and first live LOPMM trade recorded below.

## Source and documentation reference

[docs/1inch](1inch/README.md) contains the 67-page source catalog, pinned-source
findings, opcode table and read-only Sepolia code/AQUA() evidence. The official
current registry has code; the current standard production router address is absent
on Sepolia. The older router binds to the older registry. Custom deployment must
bind to the current official registry; do not deploy our own public registry.

## Compatibility fixes implemented

- Pinned source submodules and explicit Foundry remappings. Default upstream branches
  and HEAD-only dispatcher examples are excluded from implementation.
- solidity-utils uses its exact 6.9.7 source revision rather than its npm Hardhat
  toolchain, eliminating unrelated peer-version conflicts.
- SDKs 0.3.0/0.4.0 and viem 2.48.4 are exactly installed/locked. The SDK's published
  ESM bundle imported byte-utils/constants without an extension; our committed pnpm
  patch adds `.js`. Tests pass with Node 22.13.1. No SDK pricing/encoding logic changed.
- Compiler 0.8.30/Cancun/viaIR, optimizer 700 with pinned upstream Yul settings.
- SDK-generated fixture and Solidity builders agree on encoded Order, strategy hash,
  packed TakerTraits, quote selector 0x44aa5f14 and swap selector 0xf4d2d412.

## Local execution (real pinned upstream code)

`forge test --root packages/contracts -vv`: 16 passing tests; one opt-in fork test
skips without RPC. Tests cover:

- Six-decimal collateral, maker ship/approval and real/virtual balance reconciliation.
- Premium 1 test token; reserved maximum payout 2. Starting vault 100; after purchase
  vault/virtual balance 101; after a winning claim 99. Registry/app retain zero tokens.
- Wrong owner, unresolved/repeated claim, bad funding and failed token transfer.
- Claim state/reserve restored after a reverted payout; two isolated vaults/positions.
- Actual v1.0.2 XYC swap, quote parity and rolled-back input when output transfer fails.
- Threshold/expiry enforcement and positive-output rejection through the real router.

`pnpm --filter @vertigo/protocol-client test`: three passing tests for the fixture,
ready standard-swap transaction builder and invalid-input rejection.

These use local instances of upstream Aqua for deterministic unit tests. They are
not evidence of public deployment or the final LOPMM instruction.

## Official Sepolia registry fork

```sh
SEPOLIA_RPC=https://ethereum-sepolia-rpc.publicnode.com forge test --root packages/contracts --match-contract AquaSepoliaForkTest -vv
```

Passed at fixed Sepolia block 12,070,394. Verified registry
0x1111113ccf1426a8e30e2bff5e005d929bf6a90a code hash
0x720bc02d220db318164dc3bade86eec1f3655bdc00fc1174de7d816a95c341f8.
Locally deployed collateral/app/vault interact with that forked registry; push
premium and pull payout produce the expected final real/virtual 99-token balance.
No public transaction hash exists because no broadcast was sent.

## Runtime sizes

With the committed compiler settings: AquaSmokeApp 4,797 bytes; AquaSmokeVault
2,057; VertigoTestCollateral 1,963; stock AquaSwapVMRouter 20,541. The router passes
an explicit <=24,576-byte test. Custom LOPMM instruction size/three-leg gas remain
unmeasured. Test-function gas includes harness activity, not a three-leg benchmark.

## Remaining execution gates

| Gate | Status |
| --- | --- |
| Aqua fund movement | Local and official-registry fork passed; public broadcast pending |
| Stock SwapVM/SDK compatibility | Passed local real-token and cross-language fixtures |
| S1/S2 custom LOPMM state/position execution | Pending; quote and swap must agree; payment/position must be atomic |
| S3 meaningful position representation | Pending; zero token output is rejected by stock v1.0.2 |
| S4 public custom router and three-leg gas | Pending |
| Mentor qualification of delayed claims/representation | Pending; no automatic external messages sent |

See [retained compatibility results](1inch/COMPATIBILITY_RESULTS.json), [dependency-pins.json](../dependency-pins.json)
and [third-party notices](../THIRD_PARTY_NOTICES.md). Do not promote the controlled
smoke resolver, permissionless test mint or fixed payout terms into the production engine.

## Public Sepolia deployment (6 November 2026)

Deployer and upgrade owner `0xcF320dF356A9EA972Acb29DC5c6C5B032c5a6a5E`; source commit
`759c0f4`; all addresses and the 17 receipts are in
[deployments/11155111.json](../deployments/11155111.json).

- Stock SwapVM v1.0.2 router `0xf24f3ddF08e8B7aE13cC58f1210065eCa95179b0`, `AQUA()` = official
  registry `0x1111113CCf1426A8E30e2bfF5E005d929bF6a90a`.
- Public engine `0x46bB1420e621A58a24Cc43E7af770a62b0725bd6` (10,000 test tokens, promotional) and
  squad engine `0xe527Fe4c9c0A3967f613AA80B7861A366DA54338` for
  `mumbai.vertigo-mumbai-2026.eth` (2,000, private pool, ensNode recorded), both beacon proxies.
- Gate `0xE6BECBC57c16412cE9458507A9b2C1a104391446` and factory
  `0xc3595CEaEBa470A637B836bb7d27bA0E3852AF8F` (UUPS proxies); the capacity signer is the
  deployer until rotated to the API signer.
- Probe: the 22,517-byte engine implementation deployed in one 35.1M-gas transaction
  (block 12,071,510); Sepolia (Amsterdam schedule) accepted it, so no 2^24 per-transaction cap
  applied. Deployment total 100.2M gas across 16 further transactions, all successful.

First live trade: `0xbb7f5fe0d9340ee825088967410dadffe1efdb501fec1154d4de7a4c81ebd26a`
(block 12,071,538). The deployer paid 8.061579 test tokens (fee 0.024113) through the router;
the engine minted position token #1 (YY on events 0 and 1) and reserved 15.73357. Its
onchain `tokenURI` lists payouts NN/NY/YN 5.334598 and YY 15.733569. Events close at
1794079212; resolution and claim are not yet recorded.

All 14 deployed contracts (router, collateral, gate/factory implementations and UUPS proxies,
engine/positions implementations, both beacons and the four beacon proxies) are source-verified
on Sepolia Etherscan, e.g.
[public engine](https://sepolia.etherscan.io/address/0x46bB1420e621A58a24Cc43E7af770a62b0725bd6).

## Admin rollout on Sepolia (6 November 2026)

Ten transactions (blocks 12,071,796 to 12,071,805, all successful; hashes in
`deployments/11155111.json` under `adminUpgrade`): new engine implementation
`0x41b1C082f6A2Ece560acf61037095211a970b3bF` with owner `closeAndResolve`, engine beacon
upgraded (every live engine at once; state, positions and reserves preserved, rehearsed first on
an anvil Sepolia fork), `VertigoRegistry` proxy `0x3E49b0d52283148C9B6Eb0E9189B52312c653007`, and
readable criteria for the six initial events. The admin portal (`packages/admin`) reads this state
live; its invite EIP-712 digest matches the deployed registry's `inviteDigest`.
