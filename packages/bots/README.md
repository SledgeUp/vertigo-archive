# @vertigo/bots

Experimental/reference automation boundary. It does not establish autonomous production resolution. Consumer durable jobs are owned by A, with notification delivery owned by B, under the new handoff.

Status: scaffold only. No runtime service, signing, trading or deployment is implemented.
See [the consumer delivery plan](../../docs/consumer/TEAM_BUILD_PLAN.md) for delivery gates.

Commands: `pnpm --filter @vertigo/bots typecheck` and `pnpm --filter @vertigo/bots build`.
Package-specific tests will be added with behavior; these commands are compilation checks only.
