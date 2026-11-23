# Vertigo

**Consumer development:** [overall product plan](docs/VERTIGO_CONSUMER_PRODUCT_BUILD_PLAN.md) · [two-engineer checkpoints](docs/consumer/TEAM_BUILD_PLAN.md) · [A briefing](docs/consumer/ENGINEER_A.md) · [B briefing](docs/consumer/ENGINEER_B.md). The 22 November direction is a community prediction marketplace with participant-funded custom pools, collaborative venue-backed parlays and prediction competitions. Funding and supported execution/ownership remain open in the [decision log](docs/consumer/DECISION_LOG.md). These are planned capabilities; the application below is the existing hackathon implementation.

Prediction markets for friend groups. Each squad has its own funded engine; users combine up to three events, review every possible payout and buy a position NFT. Single-event positions can be sold before close. Held positions settle against their stored payout table. Upgraded engines use graded multi-event payouts: each correct prediction adds the same increment, with a possible base payout on previously traded books. Older positions keep their purchased terms.

**[Read the complete plain-language technical guide](docs/HOW_VERTIGO_WORKS.md)** — maths, pricing, liquidity, 1inch, Uniswap hooks, identity and resolution.

**[Research paper: an onchain LOPMM with graded payouts, sell-back and Uniswap v4 execution](docs/VERTIGO_RESEARCH.md)** — formal results and proofs.

## Application

- [Web app](https://vertigo-markets.vercel.app)
- [Admin portal](https://vertigo-markets-admin.vercel.app)
- [Deployment configuration and release steps](docs/DEPLOYMENT.md)

Contracts run on Ethereum Sepolia with freely minted vTEST collateral. Both 1inch Aqua/SwapVM and Uniswap v4 use the same LOPMM books and reserves. An operator chooses each engine's enabled venue. The World demo uses Sandbox; synthetic seed identities and sample fixtures are separate from World verification.

ENS connects squad names to engines and carries signed outcome proposals. Squad voting supports challenges and finalization. Publishing an ENS record does not itself resolve an event. Contracts retain owner upgrade and administrative powers for the hackathon.

## Run locally

Requirements: Node 24+, pnpm 11.18.0, and Foundry for contract checks.

```sh
git submodule update --init --recursive
pnpm install --frozen-lockfile
pnpm --filter @vertigo/lopmm-core --filter @vertigo/protocol-client build
VERTIGO_MODE=live pnpm dev
```

Open http://127.0.0.1:3000; the API runs on :4000. Start the admin portal with `pnpm --filter @vertigo/admin dev` on :3100.

Configure the root `.env` using `.env.example` and the existing deployment manifest. Live mode needs RPC, World, capacity signer and ENS settings appropriate to that deployment. Keep keys and identity salts private and stable. Do not overwrite an existing configuration with new identity salts or signers. `RPC_URL` accepts comma-separated providers, primary first. The app rewrites `/api` to `API_ORIGIN`, defaulting to the local API; browser chain reads use the API's read-only proxy.

For an isolated sample preview use `VERTIGO_MODE=fixture pnpm dev`. Fixture trades and sample identity are demonstrations, not real World verification or live purchases. Live mode does not silently fall back to fixture execution.

Local persistence uses SQLite; hosted API persistence uses Upstash Redis. The storage interface is asynchronous. Follow [deployment instructions](docs/DEPLOYMENT.md) when releasing API changes before the web app.

## Validation and documentation

`pnpm check` runs structure/pin checks, types, builds, application/SDK tests and Foundry tests. Contract tests generate the pricing parity cases. Numerical reference checks require Python 3.11+. Fork rehearsals need their documented RPC configuration and are separate from public wallet transactions.

- [Documentation directory](docs/README.md)
- [Current status and validation history](docs/STATUS.md)
- [Contract addresses and receipts](deployments/11155111.json)
- [ENS booth one-pager](Vertigo%20ENS%20One%20Pager.md)
- [1inch public integration evidence](docs/1inch/LIVE_INTEGRATION.md)
- [Uniswap public integration evidence](docs/uniswap/LIVE_INTEGRATION.md)
- [Repository structure](REPO_STRUCTURE.md)
- [AI usage](docs/AI_USAGE.md), [reuse](docs/REUSED_COMPONENTS.md), [licenses](THIRD_PARTY_NOTICES.md), [Uniswap v4 developer feedback](FEEDBACK.md)
