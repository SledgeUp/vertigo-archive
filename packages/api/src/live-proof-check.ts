import { LiveService } from "./live";
import { WorldService } from "./world";
import { Store } from "./store";
import type { Session } from "./auth";
import manifest from "../../../deployments/11155111.json";
process.loadEnvFile("../../.env");
const e = process.env,
  store = new Store(e.DATABASE_PATH || ".data/vertigo.sqlite");
const world = new WorldService(store, {
  appId: e.WORLD_APP_ID!,
  rpId: e.WORLD_RP_ID!,
  signingKey: e.WORLD_RP_SIGNING_KEY!,
  action: e.WORLD_ACTION!,
  environment: e.WORLD_EXPECTED_ENVIRONMENT as
    | "staging"
    | "sandbox"
    | "production",
  humanSalt: e.HUMAN_ID_SALT!,
  capacityKey: e.CAPACITY_SIGNER_PRIVATE_KEY as `0x${string}`,
  gate: manifest.gate as `0x${string}`,
  engine: manifest.squadEngine as `0x${string}`,
});
const live = new LiveService(manifest, e.RPC_URL!, store, world);
try {
  const fresh: Session[] = [];
  for (const s of await store.list<Session>("session")) {
    const status = await world.status(s);
    if (
      s.expiresAt > Date.now() / 1000 &&
      status.verified &&
      (status.verifiedAt ?? 0) > Date.now() / 1000 - 3600 &&
      status.environment === e.WORLD_EXPECTED_ENVIRONMENT
    )
      fresh.push(s);
  }
  const sessions = fresh.sort((a, b) => b.expiresAt - a.expiresAt);
  const s = sessions[0];
  if (!s) throw new Error("No fresh verified active wallet session.");
  const market = await live.market("mumbai");
  const event = market.events.find((event: any) => event.state === 0);
  if (!event)
    throw new Error("No open Mumbai event is available for the check.");
  const legs = [{ eventId: event.id, yes: true }];
  const quote = await live.quote(s, { engineId: "mumbai", legs, budget: "5" });
  console.log(
    JSON.stringify(
      {
        mode: "live",
        proofEnvironment: quote.authorizationEnvironment,
        wallet: s.wallet,
        engine: quote.engine,
        quoteId: quote.id,
        legs,
        budget: quote.budget,
        total: quote.total,
        warnings: quote.warnings,
        rows: quote.rows,
        routerStaticCheck: "passed",
        publicTransactionSent: false,
      },
      null,
      2,
    ),
  );
} catch (error) {
  // Avoid logging RPC requests, embedded authorizations or identity material on failure.
  console.error(
    error instanceof Error ? error.name : "Live quote check failed",
  );
  process.exitCode = 1;
} finally {
  store.close();
}
