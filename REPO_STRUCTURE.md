# Vertigo repository map

| Path | Responsibility |
|---|---|
| `packages/web` | Next.js member app: market discovery, wallet/World UI, trading, portfolio, squads, ENS and history |
| `packages/admin` | Operator portal: events, resolution and venue settings |
| `packages/api` | Hono API: authentication, World verification, quote/capacity authorization, transaction preparation, SQLite/Redis store |
| `packages/api-host` | Serverless Next.js host for the same API |
| `packages/protocol-client` | Contract ABIs, reads, pricing cross-checks and builders for both trading venues |
| `packages/lopmm-core` | Integer TypeScript pricing reference, targets, budget grid and settlement arithmetic |
| `packages/contracts/src/engine` | Engine, stateless pricing lens, position NFTs and funding/settlement |
| `packages/contracts/src/lopmm` | Solidity pricing and fixed-point maths |
| `packages/contracts/src/adapters` | Uniswap hook and integration smoke contracts; SwapVM production behaviour uses the stock router |
| `packages/contracts/src/identity` | Capacity gate and wallet/human allocation enforcement |
| `packages/contracts/src/settlement` | Voting, signed ENS import and settlement components |
| `packages/contracts/src/squads` | Squad creation and engine registration |
| `packages/contracts/src/registry` | Members, matching event descriptions, shared slips and invitation controls |
| `packages/contracts/lib` | Pinned third-party source submodules |
| `packages/contracts/test` | Pricing parity, lifecycle, reserve, integration and fork tests |
| `packages/ens` | ENS records, name handling, delegation and permission checks |
| `packages/interfaces` | Shared application types, units and schemas |
| `packages/design` | Shared visual system and globe |
| `packages/cre`, `packages/bots` | Experimental/reference automation boundaries; not a claim of autonomous production resolution |
| `deployments` | Chain addresses, configuration and public deployment/upgrade receipts |
| `docs` | Current guides and retained evidence; start at [docs/README.md](docs/README.md) |
| `scripts` | Workspace checks and development tooling |

The web app uses the protocol client rather than importing the API implementation. API-host wraps the API without importing the member/admin applications. Pricing is independent of chain and presentation code. Backend storage can change between SQLite and Redis without changing the onchain engine.

## Consumer boundaries

| Path | Purpose |
| --- | --- |
| `packages/consumer-web` | Independent Next.js social app and managed authentication; local port 3200 |
| `packages/consumer-api` | Hono composition, social SQL migrations, access and wallet ownership proof ports |
| `packages/consumer-contracts` | Provisional B1 runtime schemas, social read models and browser client; joint financial schema not frozen |
| `packages/prediction-core`, `packages/consumer-chain` | Planned A-owned allocation/scoring and chain adapter packages; not implemented in B1 |

The [two-engineer plan](docs/consumer/TEAM_BUILD_PLAN.md) and [B1 setup guide](docs/consumer/engineer-b/B1_IMPLEMENTATION.md) describe current boundaries. A owns native pools, competitions, external catalog/execution, funding/ledger/settlement and 1inch/Uniswap isolation; B owns app/auth/groups, collaborative drafts/consent UX, World/ENS isolation and shared composition. Existing packages above remain the legacy source map. B1 has no economic execution or legacy integrations.
