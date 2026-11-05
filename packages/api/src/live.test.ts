import { it, expect, vi, afterEach } from "vitest";
import { privateKeyToAccount } from "viem/accounts";
import { keccak256, stringToHex, namehash } from "viem";
import { LiveService } from "./live";
import { Store } from "./store";
import { WorldService } from "./world";
const mocks = vi.hoisted(() => ({
  client: {
    call: vi.fn(),
    getTransaction: vi.fn(),
    getTransactionReceipt: vi.fn(),
    getChainId: vi.fn(),
    readContract: vi.fn(),
    getEnsText: vi.fn(),
  },
  readEngine: vi.fn(),
  prepareTrade: vi.fn(),
}));
vi.mock("@vertigo/protocol-client/engine", async (original) => ({
  ...(await original<typeof import("@vertigo/protocol-client/engine")>()),
  createEngineReadClient: () => mocks.client,
  readEngine: mocks.readEngine,
  prepareTrade: mocks.prepareTrade,
}));
const a = "0x0000000000000000000000000000000000000001",
  b = "0x0000000000000000000000000000000000000002",
  key = ("0x" + "11".repeat(32)) as `0x${string}`;
const stores: Store[] = [];
afterEach(() => {
  stores.splice(0).forEach((s) => s.close());
  vi.resetAllMocks();
});
function setup() {
  const store = new Store();
  stores.push(store);
  const config = {
    appId: "app_test",
    rpId: "rp_test",
    signingKey: key,
    humanSalt: "public-test-only-123456789012345678901",
    action: "test",
    environment: "staging" as const,
    capacityKey: key,
    gate: a as `0x${string}`,
  };
  const world = new WorldService(store, config);
  const manifest = {
    chainId: 11155111,
    engine: a,
    squadEngine: b,
    gate: a,
    router: a,
    collateral: a,
    positions: a,
    squadPositions: a,
    capacitySigner: privateKeyToAccount(key).address,
    aquaRegistry: a,
    squadName: "squad.example.eth",
    squadEnsNode: namehash("squad.example.eth"),
  };
  const live = new LiveService(manifest, "https://rpc.invalid", store, world);
  mocks.client.getChainId.mockResolvedValue(11155111);
  mocks.client.readContract.mockImplementation(
    async ({ functionName, args }: any) =>
      functionName === "AQUA"
        ? a
        : functionName === "decimals"
          ? 6
          : functionName === "signer"
            ? manifest.capacitySigner
            : [
                keccak256(stringToHex(args[0].toLowerCase())),
                20000000n,
                false,
                true,
              ],
  );
  mocks.readEngine.mockImplementation(async (_c, engine) => ({
    engine,
    gate: a,
    router: a,
    collateral: a,
    positions: a,
  }));
  mocks.client.getEnsText.mockResolvedValue(b);
  return { live, store, world };
}
it("rejects unlisted engines, signer mismatch, chain mismatch and ENS mismatch", async () => {
  const { live } = setup();
  expect(() => live.engine("attacker")).toThrow(/manifest/);
  mocks.client.getChainId.mockResolvedValue(1);
  await expect(live.ready("public")).rejects.toThrow(/Sepolia/);
  mocks.client.getChainId.mockResolvedValue(11155111);
  mocks.client.getEnsText.mockResolvedValue(a);
  await expect(live.ready("mumbai")).rejects.toThrow(/ENS engine/);
  mocks.client.readContract.mockImplementation(async ({ functionName }: any) =>
    functionName === "AQUA" ? a : functionName === "decimals" ? 6 : a,
  );
  await expect(live.ready("public")).rejects.toThrow(/signer rotation/);
});
it("requires a real World binding before preparing a wallet transaction", async () => {
  const { live } = setup();
  await expect(
    live.quote(
      { id: "s", wallet: a, expiresAt: 9999999999 },
      {
        engineId: "public",
        legs: [{ eventId: 0, yes: true }],
        requestedWad: "501000000000000000",
        maxPayment: "2000000",
      },
    ),
  ).rejects.toThrow(/World ID again/);
  expect(mocks.prepareTrade).not.toHaveBeenCalled();
});
it("rejects cross-wallet quote access but retains successful receipt lookup after quote expiry", () => {
  const { live, store } = setup();
  store.set("live-quote", "q", { owner: a, expiresAt: 1 });
  expect(() =>
    live.saved({ id: "s", wallet: b, expiresAt: 9999999999 }, "q"),
  ).toThrow(/belong/);
  expect(
    live.saved({ id: "s", wallet: a, expiresAt: 9999999999 }, "q").owner,
  ).toBe(a);
});

it("enforces the displayed payment cap before persisting a live quote", async () => {
  const { live, store } = setup();
  const wallet = a;
  store.set("wallet", wallet, {
    humanId: "0x" + "01".repeat(32),
    environment: "staging",
    rpId: "rp_test",
    action: "test",
    verifiedAt: Math.floor(Date.now() / 1000),
  });
  mocks.prepareTrade.mockResolvedValue({
    preview: { totalPaymentUsdc: 3000000n },
  });
  await expect(
    live.quote(
      { id: "s", wallet, expiresAt: 9999999999 },
      {
        engineId: "public",
        legs: [{ eventId: 0, yes: true }],
        requestedWad: "501000000000000000",
        maxPayment: "2000000",
      },
    ),
  ).rejects.toThrow(/maximum payment/);
  expect(store.list("live-quote")).toHaveLength(0);
});

it("does not persist a purchase when a receipt targets different calldata", async () => {
  const { live, store } = setup();
  store.set("live-quote", "q", {
    owner: a,
    engine: a,
    positionId: "1",
    transaction: { to: a, data: "0x1234" },
  });
  mocks.client.getTransaction.mockResolvedValue({
    from: a,
    to: a,
    input: "0x5678",
  });
  mocks.client.getTransactionReceipt.mockResolvedValue({
    status: "success",
    blockNumber: 1n,
  });
  await expect(
    live.confirm(
      { id: "s", wallet: a, expiresAt: 9999999999 },
      "q",
      ("0x" + "12".repeat(32)) as `0x${string}`,
    ),
  ).rejects.toThrow(/does not match/);
  expect(store.list("live-trade")).toHaveLength(0);
});
