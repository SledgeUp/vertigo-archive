# Vertigo contracts

Owner: Engineer A. Foundry project; run from repository root:

```sh
pnpm contracts:build
pnpm contracts:test
forge fmt --check --root packages/contracts
```

Scaffold only: no deployable contract, test suite or broadcast script exists yet.
The first implementation is the Aqua premium/payout smoke test.

Use solc 0.8.30, Cancun, optimizer and viaIR. Install Aqua and SwapVM as pinned
upstream submodules (SwapVM v1.0.2), with exact commits and remappings recorded
in docs/SPIKE.md before integration. They are not installed by this scaffold.
Do not copy their licensed source into project code. Foundry may download solc on first build.
