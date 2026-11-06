import { it, expect, vi } from "vitest";
import { selectedWallet, restoreWallet } from "./wallet-session";
const address = "0x0000000000000000000000000000000000000001";
function wallet(name = "MetaMask", rdns = "io.metamask") {
  return {
    id: Math.random().toString(),
    name,
    rdns,
    provider: { request: vi.fn().mockResolvedValue([address]) },
  } as any;
}
it("restores the selected wallet regardless of announcement order or temporary IDs", () => {
  const a = wallet(),
    b = wallet("Trust", "com.trustwallet");
  expect(
    selectedWallet([b, a], { name: "MetaMask", rdns: "io.metamask" }),
  ).toBe(a);
  expect(
    selectedWallet([b], { name: "MetaMask", rdns: "io.metamask" }),
  ).toBeNull();
});
it("does not guess when no preference exists or names are ambiguous", () => {
  expect(selectedWallet([wallet()], null)).toBeNull();
  expect(selectedWallet([wallet(), wallet()], { name: "MetaMask" })).toBeNull();
});
it("silently restores an authorized account only when the server session matches", async () => {
  const w = wallet();
  const result = await restoreWallet(
    w,
    async () => ({ wallet: address, expiresAt: 200 }),
    100,
  );
  expect(result).toEqual({
    account: address,
    authenticated: true,
    expiresAt: 200,
  });
  expect(w.provider.request).toHaveBeenCalledExactlyOnceWith({
    method: "eth_accounts",
  });
});
it.each([
  null,
  { wallet: address, expiresAt: 99 },
  { wallet: "0x0000000000000000000000000000000000000002", expiresAt: 200 },
])(
  "keeps the wallet connected without granting authentication for %j",
  async (session) => {
    expect(await restoreWallet(wallet(), async () => session, 100)).toEqual({
      account: address,
      authenticated: false,
      expiresAt: null,
    });
  },
);
it("does not request permissions from a locked or unauthorized wallet", async () => {
  const w = wallet();
  w.provider.request.mockResolvedValue([]);
  expect(await restoreWallet(w, async () => null)).toBeNull();
  expect(w.provider.request).toHaveBeenCalledExactlyOnceWith({
    method: "eth_accounts",
  });
});
it("does not turn backend failures into a new signing request", async () => {
  const w = wallet();
  await expect(
    restoreWallet(w, async () => {
      throw Error("offline");
    }),
  ).rejects.toThrow("offline");
  expect(w.provider.request).not.toHaveBeenCalled();
});
