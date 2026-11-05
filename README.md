# Vertigo

Social prediction markets with connected LOPMM pricing. Users select platform
questions or create squad events, combine one to three Yes/No predictions, share
slips and buy positions using valueless test tokens. Final positions can pay on
partial matches; the UI must show every scenario payout before signing.

**Current stage: working Aqua/SwapVM compatibility and fund-movement spike.**
Pricing, the production engine, identity/ENS settlement and application runtimes
are still upcoming. No public contract deployment is claimed.

- [Codebase plan](CODEBASE_PLAN.md) and [compatibility plan](COMPATIBILITY_PLAN.md)
- [Separate frontend/backend/contracts structure](REPO_STRUCTURE.md)
- [Current status](docs/STATUS.md) and [execution evidence](docs/SPIKE.md)
- [1inch documentation/source reference](docs/1inch/README.md)
- [Adopted product policies, section 20](Vertigo%20ETHGlobal%20Mumbai%20Team%20Build%20Plan.md)

## Setup and checks

Use Node 22.13.1 (`.nvmrc`), pnpm 10.33.2 and Foundry 1.9.0.

```sh
git submodule update --init --recursive
pnpm install --frozen-lockfile
cp .env.example .env
pnpm check
```

`pnpm check` verifies structure, exact source/package pins, TypeScript compilation,
Foundry format/build and contract/client tests. With no SEPOLIA_RPC, the explicit
fork test skips; local tests still run. See packages/contracts/README.md to run
it. No tests send public transactions. solc 0.8.30 may be downloaded on first build.

Implemented: six-decimal test collateral, isolated Aqua maker vault, fixed-term
premium/payout app, actual v1.0.2 swap settlement and SDK/Solidity encoding parity.
The app's controlled resolver and fixed payouts are test controls, not LOPMM.
Stock SwapVM requires positive token output; the final meaningful position
representation and custom pricing instruction remain the next execution gate.

## Team workflow

`packages/web`, `packages/api` and `packages/contracts` are independently configured
codebases. B owns frontend/API/ENS; A owns protocol packages and the root lockfile.
The pricing library stays independent of execution partners. Shared slips produce
independent wallet purchases; treasury pooling is later under the adopted policy.

Run `pnpm sync:check` during work and before sharing a commit to fetch/report Team
B's upstream changes. It does not merge, reset or overwrite local work. Monitoring
is performed during active sessions; there is no unattended watcher installed.
Use a new reviewed dependency pin rather than following upstream default branches.

## Attribution

Powered by SwapVM — © Degensoft Ltd 2025

Based on [LOPMM v3](https://arxiv.org/abs/2607.18299v3) by Niusha Moshrefi, Ranvir Rana
and Pramod Viswanath. See [third-party notices](THIRD_PARTY_NOTICES.md) for pinned
upstream licenses and the SDK import patch. Planning and standalone research
predate the implementation; disclose reused work and confirm organizer eligibility.
AI assistance was used for research and code; human review remains part of delivery.
