# @vertigo/api-host

Serverless host for `@vertigo/api` (Vercel). One Next.js route, `src/app/api/[...path]/route.ts`,
runs the Hono app built by `createConfiguredApp` from environment variables. The web project
proxies `/api/*` here (`API_ORIGIN`), so the browser stays same-origin.

Storage is Upstash Redis (`KV_REST_API_URL` / `KV_REST_API_TOKEN`), since functions have no
persistent disk. Local development keeps using `packages/api` (`pnpm dev`, port 4000).
