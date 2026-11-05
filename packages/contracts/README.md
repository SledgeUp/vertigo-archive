# Vertigo contracts

Owner: Engineer A. Foundry project with pinned Aqua/SwapVM sources and a working
plumbing spike. This is not the production prediction engine.

```sh
git submodule update --init --recursive
pnpm install --frozen-lockfile
pnpm contracts:build
pnpm contracts:test
```

Run pnpm commands above from the repository root. Source pins are recorded in
`dependency-pins.json`; `remappings.txt` selects only those sources. Compiler:
0.8.30, Cancun, optimizer 700, viaIR and the pinned SwapVM Yul optimizer sequence.

## Implemented

- `src/lopmm/`: pure pricing libraries and stateless quoter, with 10,000 exact
  TypeScript/Solidity parity cases. See `docs/protocol/SOLIDITY_PRICING.md` at
  the repository root. No engine state or custody is implemented here.

- `src/spike/VertigoTestCollateral.sol`: permissionlessly minted six-decimal test asset.
- `src/spike/AquaSmokeVault.sol`: one maker/strategy, registry approval, no withdrawal path.
- `src/spike/AquaSmokeApp.sol`: fixed test premium, conservative reserve, controlled
  test resolution and stored once-only payout; no real event/LOPMM/World integration.
- `test/integration/AquaSmoke.t.sol`: local upstream registry and an opt-in official
  Sepolia registry fork at block 12,070,394.
- `test/integration/SwapVMCompatibility.t.sol`: actual router token settlement,
  static quote, failure rollback, runtime size and published-SDK calldata parity.
- `test/fixtures/sdk-v1.0.2.json`: deterministic SDK-generated cross-language fixture.
- `script/DeployAquaSmoke.s.sol`: Sepolia-only preparation script, not broadcast yet.

The fork test is skipped without SEPOLIA_RPC. To run it explicitly:

```sh
SEPOLIA_RPC=https://ethereum-sepolia-rpc.publicnode.com forge test --root packages/contracts --match-contract AquaSepoliaForkTest -vv
```

This command uses the actual registry's historical code/storage in a local fork;
it deploys test helpers locally and sends no public transactions. Public deployment
must use the official registry, not a newly deployed registry. The smoke operator
is trusted to resolve a synthetic round; this path is not ready for users.

Upstream licenses/notices remain in submodules. See root THIRD_PARTY_NOTICES.md.
