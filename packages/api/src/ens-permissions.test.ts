import { it, expect, vi, afterEach } from "vitest";
import { createApp } from "./app";
import { Store } from "./store";
import { tokenHash } from "./auth";
const mocks = vi.hoisted(() => ({
  readPermission: vi.fn(),
  checkWrite: vi.fn(),
  verifyPermissionReceipt: vi.fn(),
}));
vi.mock("@vertigo/ens", async (original) => ({
  ...(await original<typeof import("@vertigo/ens")>()),
  ...mocks,
}));
const stores: Store[] = [];
afterEach(() => {
  stores.splice(0).forEach((s) => s.close());
  vi.resetAllMocks();
});
function setup() {
  const store = new Store();
  stores.push(store);
  const token = "permission-test-session";
  const id = tokenHash(token);
  store.set("session", id, {
    id,
    wallet: "0x0000000000000000000000000000000000000001",
    expiresAt: 9999999999,
  });
  const { app } = createApp({
    store,
    rpcUrl: "https://rpc.invalid",
    parent: "example.eth",
    resolver: "0x0000000000000000000000000000000000000003",
  });
  return {
    store,
    app,
    headers: {
      cookie: `vertigo_session=${token}`,
      "content-type": "application/json",
    },
  };
}
const payload = {
  name: "mumbai.example.eth",
  delegate: "0x0000000000000000000000000000000000000002",
  key: "org.vertigo.evidence",
  action: "grant",
  scopeAccepted: true,
};
it("requires wallet authentication for every permission operation", async () => {
  const { app } = setup();
  expect((await app.request("/api/ens/permissions")).status).toBe(401);
  for (const op of ["prepare", "simulate", "receipt"])
    expect(
      (
        await app.request(`/api/ens/permissions/${op}`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(payload),
        })
      ).status,
    ).toBe(401);
});
it("requires scope acknowledgement and onchain admin rights to prepare a grant", async () => {
  const { app, headers } = setup();
  mocks.readPermission.mockResolvedValue({ canManage: true });
  const request = (b: unknown) =>
    app.request("/api/ens/permissions/prepare", {
      method: "POST",
      headers,
      body: JSON.stringify(b),
    });
  expect((await request({ ...payload, scopeAccepted: false })).status).toBe(
    400,
  );
  mocks.readPermission.mockResolvedValue({ canManage: false });
  expect((await request(payload)).status).toBe(403);
  mocks.readPermission.mockResolvedValue({ canManage: true });
  const response = await request(payload);
  expect(response.status).toBe(200);
  expect((await response.json()).action).toBe("grant");
});
it("stores no evidence when a submitted receipt fails validation", async () => {
  const { app, store, headers } = setup();
  mocks.readPermission.mockResolvedValue({ name: payload.name });
  mocks.verifyPermissionReceipt.mockRejectedValue(
    new Error("receipt mismatch"),
  );
  expect(
    (
      await app.request("/api/ens/permissions/receipt", {
        method: "POST",
        headers,
        body: JSON.stringify({ ...payload, hash: "0x" + "11".repeat(32) }),
      })
    ).status,
  ).toBe(500);
  expect(await store.list("ens-permission-evidence")).toEqual([]);
});
