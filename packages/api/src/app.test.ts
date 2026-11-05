import { it, expect, afterEach } from "vitest";
import { createApp } from "./app";
import { Store } from "./store";
const stores: Store[] = [];
afterEach(() => stores.splice(0).forEach((s) => s.close()));
const json = (value: unknown) => ({
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify(value),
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
  expect((await app.request("/api/ens/records?name=x.eth")).status).toBe(503);
});

it("requires authentication before returning World verification status", async () => {
  const store = new Store();
  stores.push(store);
  const { app } = createApp({ store });
  expect((await app.request("/api/idkit/status")).status).toBe(401);
});
