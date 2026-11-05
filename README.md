# Vertigo

Social prediction markets with connected LOPMM pricing. Choose platform events or
create squad events, combine one to three Yes/No predictions, share slips, buy
positions with valueless test tokens and claim after settlement. Positions can
pay on partial matches; every purchase must show all scenario payouts.

**Status: boilerplate only.** No app server, working market, deployed contract or
partner integration is delivered by this scaffold.

Start with [CODEBASE_PLAN.md](CODEBASE_PLAN.md), [REPO_STRUCTURE.md](REPO_STRUCTURE.md)
and [docs/STATUS.md](docs/STATUS.md). Product policies live in section 20 of the
[team plan](Vertigo%20ETHGlobal%20Mumbai%20Team%20Build%20Plan.md).

## Setup

Use Node 22+ (Node 22 is pinned in `.nvmrc`), pnpm 10.33.2 and Foundry.

```sh
pnpm install --frozen-lockfile
cp .env.example .env
pnpm check
```

`pnpm check` validates structure, compiles TypeScript and runs Foundry checks.
There are no behavioral tests or Solidity contracts yet; passing this scaffold
check does not validate pricing, custody or settlement. Foundry will need solc
0.8.30 when contracts are added. Do not run deploy commands until the relevant
script, chain configuration and funded test account are ready.

The selected execution integration is custom SwapVM on Ethereum Sepolia. A minimal
AquaApp smoke test comes first to verify fund movement; it is not the final SwapVM
adapter. ENS and World remain core integrations; CRE supports objective outcomes.
No runtime framework dependencies or upstream contract submodules are installed yet.

Engineer A owns protocol packages, root config and lockfile; Engineer B owns app,
API and ENS. Shared slips mean independent wallet purchases; pooled treasury orders
are a later feature. Never commit keys or put signing secrets in frontend variables.

## Attribution

Based on [LOPMM v3](https://arxiv.org/abs/2607.18299v3) by Niusha Moshrefi, Ranvir Rana
and Pramod Viswanath. Preserve attribution for reused research and components.
Planning documents predate this scaffold. AI assistance was used for planning and
boilerplate; disclose reused work and obtain human review for submission.
Aqua/SwapVM dependencies retain their upstream licenses; no upstream source has
been copied or relicensed by this scaffold.
