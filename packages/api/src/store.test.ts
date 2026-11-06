import { it, expect } from "vitest";
import type { Redis } from "@upstash/redis";
import { RedisStore, Store, type DocumentStore } from "./store";

/** In-memory stand-in for the Upstash hash commands RedisStore uses. */
function fakeRedis() {
  const hashes = new Map<string, Map<string, string>>();
  const h = (k: string) => hashes.get(k) ?? hashes.set(k, new Map()).get(k)!;
  return {
    hget: async (k: string, f: string) => h(k).get(f) ?? null,
    hset: async (k: string, v: Record<string, string>) => {
      for (const [f, x] of Object.entries(v)) h(k).set(f, x);
      return 1;
    },
    hsetnx: async (k: string, f: string, v: string) => (h(k).has(f) ? 0 : (h(k).set(f, v), 1)),
    hdel: async (k: string, f: string) => (h(k).delete(f) ? 1 : 0),
    hgetall: async (k: string) => (h(k).size ? Object.fromEntries(h(k)) : null),
  } as unknown as Redis;
}

for (const [name, make] of [
  ["SQLite", () => new Store()],
  ["Redis", () => new RedisStore(fakeRedis())],
] as const) {
  it(`${name} store keeps JSON documents with atomic claim and delete`, async () => {
    const store: DocumentStore = make();
    expect(await store.get("session", "a")).toBeUndefined();
    await store.set("session", "b", { wallet: "0x2" });
    await store.set("session", "a", { wallet: "0x1" });
    expect(await store.get("session", "a")).toEqual({ wallet: "0x1" });
    expect(await store.list("session")).toEqual([{ wallet: "0x1" }, { wallet: "0x2" }]);
    expect(await store.setIfAbsent("human", "h", { wallet: "0x1" })).toBe(true);
    expect(await store.setIfAbsent("human", "h", { wallet: "0x9" })).toBe(false);
    expect(await store.get("human", "h")).toEqual({ wallet: "0x1" });
    expect(await store.delete("session", "a")).toBe(true);
    expect(await store.delete("session", "a")).toBe(false);
    expect(await store.list("missing")).toEqual([]);
    expect(await store.transaction(async () => 7)).toBe(7);
    store.close();
  });
}

it("reads Upstash credentials from either Vercel or Upstash variable names", () => {
  expect(RedisStore.fromEnv({})).toBeNull();
  expect(RedisStore.fromEnv({ KV_REST_API_URL: "https://x.upstash.io", KV_REST_API_TOKEN: "t" })).toBeInstanceOf(RedisStore);
  expect(
    RedisStore.fromEnv({ UPSTASH_REDIS_REST_URL: "https://x.upstash.io", UPSTASH_REDIS_REST_TOKEN: "t" }),
  ).toBeInstanceOf(RedisStore);
});
