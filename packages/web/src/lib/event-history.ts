import { createPublicClient, http, type Address } from "viem";
import { sepolia } from "viem/chains";
import { readEventHistory, type EventHistory } from "@vertigo/protocol-client/history";
import manifest from "../../../../deployments/11155111.json";

const client = createPublicClient({
  chain: sepolia,
  transport: http("https://ethereum-sepolia-rpc.publicnode.com", { batch: { wait: 16 }, retryCount: 3 }),
  batch: { multicall: { wait: 16 } },
});

const TTL_MS = 30_000;
const cache = new Map<string, { at: number; value: Promise<EventHistory> }>();

/** Price history and activity of one live event, cached for 30 seconds per engine and event. */
export function loadEventHistory(engine: Address, eventId: number, fresh = false): Promise<EventHistory> {
  const key = `${engine.toLowerCase()}:${eventId}`;
  const hit = cache.get(key);
  if (!fresh && hit && Date.now() - hit.at < TTL_MS) return hit.value;
  const value = readEventHistory(client as never, engine, eventId, { registry: manifest.registry as Address });
  value.catch(() => cache.delete(key));
  cache.set(key, { at: Date.now(), value });
  return value;
}

export type { EventHistory };
