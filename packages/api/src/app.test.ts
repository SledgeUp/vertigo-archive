import { it, expect, afterEach } from "vitest";
import { createApp } from "./app";
import { Store } from "./store";
import { tokenHash } from "./auth";
const stores: Store[] = [];
afterEach(() => stores.splice(0).forEach((s) => s.close()));
const json = (value: unknown) => ({
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify(value),
});
it("exposes only the current authenticated wallet and expiry for reload recovery", async () => {
  const store = new Store();
  stores.push(store);
  const { app } = createApp({ store });
  expect((await app.request("/api/auth/session")).status).toBe(401);
  const token = "test-reload-session",
    wallet = "0x0000000000000000000000000000000000000001";
  const expiresAt = Math.floor(Date.now() / 1000) + 100;
  store.set("session", tokenHash(token), {
    id: tokenHash(token),
    wallet,
    expiresAt,
  });
  const headers = { cookie: `vertigo_session=${token}` };
  const r = await app.request("/api/auth/session", { headers });
  expect(await r.json()).toEqual({ wallet, expiresAt });
  await app.request("/api/auth/logout", { method: "POST", headers });
  expect((await app.request("/api/auth/session", { headers })).status).toBe(
    401,
  );
  store.set("session", tokenHash(token), {
    id: tokenHash(token),
    wallet,
    expiresAt: 1,
  });
  expect((await app.request("/api/auth/session", { headers })).status).toBe(
    401,
  );
});
it("completes a labeled HTTP fixture trade and claim with no fabricated chain receipt", async () => {
  const store = new Store();
  stores.push(store);
  const { app } = createApp({ store });
  const q = await (
    await app.request(
      "/api/quote",
      json({
        engineId: "mumbai",
        legs: [{ eventId: 0, yes: true }],
        budget: "2",
      }),
    )
  ).json();
  expect(q.mode).toBe("fixture");
  expect(
    (await app.request("/api/demo/trade", json({ quoteId: q.id }))).status,
  ).toBe(403);
  await app.request("/api/demo/identity", json({}));
  const trade = await (
    await app.request("/api/demo/trade", json({ quoteId: q.id }))
  ).json();
  expect(trade.transactionHash).toBeNull();
  expect(
    (await app.request("/api/demo/claim", json({ positionId: trade.id })))
      .status,
  ).toBe(400);
  await app.request("/api/demo/resolve", json({}));
  expect(
    (await app.request("/api/demo/claim", json({ positionId: trade.id })))
      .status,
  ).toBe(200);
  expect(
    (await app.request("/api/demo/claim", json({ positionId: trade.id })))
      .status,
  ).toBe(400);
});
it("disables every demo mutation in live mode and never falls back", async () => {
  const store = new Store();
  stores.push(store);
  const { app } = createApp({ store, mode: "live" });
  for (const path of [
    "/api/demo/identity",
    "/api/demo/trade",
    "/api/demo/resolve",
    "/api/demo/new-round",
    "/api/demo/claim",
  ])
    expect((await app.request(path, json({}))).status).toBe(403);
  expect((await app.request("/api/markets")).status).toBe(503);
});
it("rejects foreign-origin mutations and missing integration configuration", async () => {
  const store = new Store();
  stores.push(store);
  const { app } = createApp({ store });
  expect(
    (
      await app.request("/api/demo/identity", {
        ...json({}),
        headers: {
          "content-type": "application/json",
          origin: "https://attacker.invalid",
        },
      })
    ).status,
  ).toBe(403);
  expect((await app.request("/api/idkit/rp-signature", json({}))).status).toBe(
    503,
  );
  // ENS and venue trading routes are removed from the API.
  for (const path of ["/api/ens/records?name=x.eth", "/api/live/ens-vote?event=0"])
    expect((await app.request(path)).status).toBe(404);
  for (const path of ["/api/live/quote", "/api/live/sell", "/api/live/mint", "/api/live/selection"])
    expect((await app.request(path, json({}))).status).toBe(404);
});

it("requires authentication before returning World verification status", async () => {
  const store = new Store();
  stores.push(store);
  const { app } = createApp({ store });
  expect((await app.request("/api/idkit/status")).status).toBe(401);
});

it("exposes the active verification policy without changing proof status", async () => {
  const store = new Store();
  stores.push(store);
  const { app } = createApp({
    store,
    world: {
      appId: "",
      rpId: "",
      signingKey: "",
      action: "test",
      environment: "sandbox",
      humanSalt: "test-only-salt-with-at-least-32-characters",
      verificationRequired: false,
    },
  });
  const config = await (await app.request("/api/config")).json();
  expect(config.world.verificationRequired).toBe(false);
  expect((await app.request("/api/idkit/status")).status).toBe(401);
});
