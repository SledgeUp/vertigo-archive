# Deployment (Vercel)

Live on Ethereum Sepolia:

| Project | URL | Root directory |
| --- | --- | --- |
| App | https://vertigo-markets.vercel.app | `packages/web` |
| Admin portal | https://vertigo-markets-admin.vercel.app | `packages/admin` |
| API | https://vertigo-markets-api.vercel.app | `packages/api-host` |

## How it fits together

- **App** (`packages/web`) serves the UI and rewrites `/api/*` to the API project (`API_ORIGIN`),
  so the browser stays same-origin: the wallet session cookie and origin checks work unchanged.
- **API** (`packages/api-host`) is a minimal Next.js app with one route that runs the Hono API
  from `packages/api` (`createConfiguredApp`). Functions run in Mumbai (`bom1`).
- **Storage** is Upstash Redis (`vertigo-redis`, Mumbai), attached to the API project through the
  Vercel Marketplace (`KV_REST_API_*`). Logins, World ID bindings, quotes and vote receipts live
  there. Local runs keep using SQLite.
- **Chain reads from browsers** go through the API's read-only `/api/rpc` proxy, which uses the
  server's keyed RPC with a public fallback. It refuses any method that sends a transaction.
  The admin portal calls it cross-origin (`RPC_PROXY_ORIGINS`).
- **Live push** (WebSocket) is only available next to the local API server; the hosted app
  refreshes by polling.

## Environment

| Project | Variables |
| --- | --- |
| API | `VERTIGO_MODE=live`, `WEB_ORIGIN`, `RPC_URL` (comma-separated, keyed first), `RPC_PROXY_ORIGINS`, `WORLD_*`, `HUMAN_ID_SALT`, `CAPACITY_SIGNER_PRIVATE_KEY`, `ENGINE_ADDRESS`, `CAPACITY_GATE_ADDRESS`, `ENS_*`, `KV_REST_API_*` (from the Upstash integration). Secrets are stored as Vercel "sensitive" values. |
| App | `API_ORIGIN` |
| Admin | `NEXT_PUBLIC_SEPOLIA_RPC` (the app's `/api/rpc`) |

All three set `ENABLE_EXPERIMENTAL_COREPACK=1` (pnpm 11 from `packageManager`), Node 24, and the
build command `pnpm --filter @vertigo/lopmm-core build && pnpm run build` (`lopmm-core` is consumed
from its compiled `dist/`). `.vercelignore` keeps `.env`, build output and the contracts toolchain
out of uploads.

## Redeploying

**Automatic:** every merge to `main` that touches `packages/`, `deployments/` or the lockfile runs
`.github/workflows/deploy.yml`, which deploys the API, then the app, then admin. It uses the
`VERCEL_TOKEN` repository secret, so contributors need no Vercel access. Run it by hand from the
Actions tab ("Deploy to Vercel" → Run workflow).

**Manual** (fallback):

From the repository root, with `VERCEL_TOKEN` in the gitignored `.env`:

```sh
set -a; . ./.env; set +a
VERCEL_ORG_ID=team_kCMSt2ulBrHlny3dChP8aw3J VERCEL_PROJECT_ID=<project id> \
  npx vercel@65.2.0 deploy --prod --yes --token "$VERCEL_TOKEN"
```

Project IDs: app `prj_VE7MQQ0MruXyX37qyA4x9ekkX916`, API `prj_epycvc6rfc0UAVi6LooGtcMyaeOo`,
admin `prj_rrf0iOhOi10i4NSTjTNU3mq6dlvs`. Deploy the API first when the API changes.

## Temporarily making World verification optional

`WORLD_VERIFICATION_REQUIRED=false` disables the API's World proof/freshness requirement for capacity authorization. The default is `true`. Restart the local API after changing it; hosted environments need their own setting and deployment.

Wallet authentication is still required. The API reads `CapacityGate.humanOf` and preserves existing bindings. For an unbound wallet it derives a stable, salted wallet identity without creating a World verification record. RPC lookup failures fail closed. These wallet-based bindings are not proof of unique humans; a first trade records the binding onchain, which may constrain a later return to World-based identities. Do not rotate the identity salt.

World UI and real verification remain available. Only accepted World proofs produce a verified status. This setting does not bypass onchain daily allowances, frozen voting electorates, membership rules, ENS permissions or wallet signatures. Restore `true` to require fresh World proofs again.

The deployment workflow now persists `WORLD_VERIFICATION_REQUIRED=false` on the production API project before deploying it. To restore enforcement, set the GitHub repository variable `WORLD_VERIFICATION_REQUIRED` to `true` and rerun deployment. `/api/config` reports the active policy as `world.verificationRequired`; this does not change the UI or fabricate verification status.
