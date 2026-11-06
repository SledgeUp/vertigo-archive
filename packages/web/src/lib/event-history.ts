import { createPublicClient, http, type Address } from "viem";
import { sepolia } from "viem/chains";
import {
  readEngineHistory,
  type EventHistory,
} from "@vertigo/protocol-client/history";
import community from "../../../../deployments/community-events.json";
import manifest from "../../../../deployments/11155111.json";

const client = createPublicClient({
  chain: sepolia,
  transport: http("https://ethereum-sepolia-rpc.publicnode.com", {
    batch: { wait: 16 },
    retryCount: 3,
  }),
  batch: { multicall: { wait: 16 } },
});

const TTL_MS = 30_000;
const cache = new Map<string, { at: number; value: Promise<EventHistory[]> }>();

/** Every defined event's price history on one engine, read in one pass and cached for 30 s. */
export function loadEngineHistory(
  engine: Address,
  fresh = false,
): Promise<EventHistory[]> {
  const key = engine.toLowerCase();
  const hit = cache.get(key);
  if (!fresh && hit && Date.now() - hit.at < TTL_MS) return hit.value;
  const value = readEngineHistory(client as never, engine, {
    registry: manifest.registry as Address,
  });
  value.catch(() => cache.delete(key));
  cache.set(key, { at: Date.now(), value });
  return value;
}

/** One event's history, served from the engine cache. */
export async function loadEventHistory(
  engine: Address,
  eventId: number,
  fresh = false,
): Promise<EventHistory> {
  const all = await loadEngineHistory(engine, fresh);
  const found = all.find((h) => h.eventId === eventId);
  if (!found) throw new Error("Event is not defined");
  return found;
}

/** Live engines shown in the app: public pool, Mumbai and the deployed demo squads. */
export const LIVE_ENGINES: { name: string; engine: Address }[] = (() => {
  const m = manifest as typeof manifest & {
    citySquads?: { squads: { name: string; engine: string }[] };
  };
  return [
    { name: "Public market", engine: m.engine as Address },
    { name: "Mumbai", engine: m.squadEngine as Address },
    ...community.pools
      .filter((p) => p.engine)
      .map((p) => ({ name: p.name, engine: p.engine as Address })),
    ...[...m.hackathonSquads.squads, ...(m.citySquads?.squads ?? [])].map(
      (s) => ({
        name: s.name.replace(/ Squad$/, ""),
        engine: s.engine as Address,
      }),
    ),
  ];
})();

export type { EventHistory };
