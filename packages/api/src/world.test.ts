import { it, expect, vi, afterEach } from "vitest";
import { hashSignal } from "@worldcoin/idkit-core";
import { Store } from "./store";
import { WorldService, type WorldConfig } from "./world";
import type { Session } from "./auth";
const key =
  "0x1111111111111111111111111111111111111111111111111111111111111111";
const config: WorldConfig = {
  appId: "app_unit_test",
  rpId: "rp_unit_test",
  signingKey: key,
  action: "vertigo-capacity-v1",
  environment: "staging",
  humanSalt: "public-unit-test-salt-32-characters-only",
};
const stores: Store[] = [];
afterEach(() => stores.splice(0).forEach((s) => s.close()));
function setup() {
  const store = new Store();
  stores.push(store);
  const fetcher = vi.fn(
    async () =>
      new Response(JSON.stringify({ success: true, environment: "staging" }), {
        status: 200,
      }),
  );
  return {
    store,
    fetcher,
    world: new WorldService(store, config, fetcher as typeof fetch),
  };
}
function session(
  id = "one",
  wallet: Session["wallet"] = "0x0000000000000000000000000000000000000001",
): Session {
  return { id, wallet, expiresAt: 9999999999 };
}
function proof(world: WorldService, s: Session) {
  const r = world.request(s);
  return {
    protocol_version: "4.0",
    environment: "staging",
    action: config.action,
    nonce: r.rp_context.nonce,
    responses: [
      {
        identifier: "proof_of_human",
        issuer_schema_id: 1,
        signal_hash: hashSignal(r.signal),
        nullifier: "0x01",
      },
    ],
  };
}
it("does not forward wrong environment, signal, or credential", async () => {
  const { world, fetcher } = setup(),
    s = session();
  const p = proof(world, s);
  await expect(
    world.verify(s, { ...p, environment: "production" }),
  ).rejects.toThrow(/environment/);
  p.responses[0]!.signal_hash = hashSignal("wrong");
  await expect(world.verify(s, p)).rejects.toThrow(/signal/);
  expect(fetcher).not.toHaveBeenCalled();
});
it("forwards the original payload, consumes the nonce and binds one wallet", async () => {
  const { world, fetcher } = setup(),
    s = session(),
    p = proof(world, s);
  const result = await world.verify(s, p);
  expect(result.verified).toBe(true);
  expect(result.voucher).toBeNull();
  expect(
    JSON.parse(
      (fetcher.mock.calls[0] as unknown as [string, RequestInit])[1]
        .body as string,
    ),
  ).toEqual(p);
  await expect(world.verify(s, p)).rejects.toThrow(/expired/);
  const second = session("two", "0x0000000000000000000000000000000000000002");
  await expect(world.verify(second, proof(world, second))).rejects.toThrow(
    /another wallet/,
  );
});
it("fails closed if upstream success has the wrong environment", async () => {
  const { world, fetcher } = setup(),
    s = session();
  fetcher.mockImplementation(
    async () =>
      new Response(
        JSON.stringify({ success: true, environment: "production" }),
      ),
  );
  await expect(world.verify(s, proof(world, s))).rejects.toThrow(
    /expected environment/,
  );
});

it("reports only actual World bindings, not the sample demo identity", async () => {
  const { world, store } = setup();
  const s = session();
  store.set("demo-identity", s.wallet, { verified: true });
  expect(world.status(s).verified).toBe(false);
  await world.verify(s, proof(world, s));
  expect(world.status(s)).toMatchObject({
    verified: true,
    environment: "staging",
  });
  expect(
    world.status(session("other", "0x0000000000000000000000000000000000000002"))
      .verified,
  ).toBe(false);
  expect(
    new WorldService(store, { ...config, action: "different-action" }).status(s)
      .verified,
  ).toBe(false);
});
it("does not invent an environment for earlier verified bindings", () => {
  const { world, store } = setup();
  const s = session();
  store.set("wallet", s.wallet.toLowerCase(), { humanId: "legacy-binding" });
  expect(world.status(s)).toEqual({
    verified: true,
    environment: null,
    verifiedAt: null,
  });
});
it("requires a fresh environment-bound World proof for capacity and binds each engine pool", async () => {
  const { world, store } = setup(),
    s = session();
  const signed = new WorldService(store, {
    ...config,
    capacityKey: key,
    gate: "0x0000000000000000000000000000000000000003",
  });
  store.set("wallet", s.wallet, { humanId: "0x" + "01".repeat(32) });
  await expect(
    signed.issueCapacity(s, "0x0000000000000000000000000000000000000004"),
  ).rejects.toThrow(/World ID again/);
  store.delete("wallet", s.wallet.toLowerCase());
  await world.verify(s, proof(world, s));
  const first = await signed.issueCapacity(
    s,
    "0x0000000000000000000000000000000000000004",
  );
  const second = await signed.issueCapacity(
    s,
    "0x0000000000000000000000000000000000000005",
  );
  expect(first.voucher.wallet).toBe(s.wallet);
  expect(first.voucher.poolId).not.toBe(second.voucher.poolId);
  expect(first.voucher.nonce).not.toBe(second.voucher.nonce);
  const expired = new WorldService(
    store,
    signed.config,
    fetch,
    () => Math.floor(Date.now() / 1000) + 3601,
  );
  await expect(
    expired.issueCapacity(s, "0x0000000000000000000000000000000000000004"),
  ).rejects.toThrow(/World ID again/);
});
