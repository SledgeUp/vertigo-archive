import { it, expect, vi, afterEach } from "vitest";
import { privateKeyToAccount } from "viem/accounts";
import { keccak256, stringToHex } from "viem";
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
  },
  readEngine: vi.fn(),
  readPositionsOf: vi.fn(),
  readSquadMeta: vi.fn(),
  readSquads: vi.fn(),
}));
vi.mock("@vertigo/protocol-client/core", async (original) => ({
  ...(await original<typeof import("@vertigo/protocol-client/core")>()),
  createEngineReadClient: () => mocks.client,
  readEngine: mocks.readEngine,
  readPositionsOf: mocks.readPositionsOf,
  readSquadMeta: mocks.readSquadMeta,
  readSquads: mocks.readSquads,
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
    factory: a,
    registry: a,
    deployedAtBlock: 1,
    chainId: 11155111,
    engine: a,
    squadEngine: b,
    gate: a,
    collateral: a,
    positions: a,
    squadPositions: a,
    capacitySigner: privateKeyToAccount(key).address,
  };
  const live = new LiveService(manifest, "https://rpc.invalid", store, world);
  mocks.client.getChainId.mockResolvedValue(11155111);
  mocks.client.readContract.mockImplementation(
    async ({ functionName, args }: any) =>
      functionName === "decimals"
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
  return { live, store, world };
}
it("rejects unlisted engines, signer mismatch and chain mismatch", async () => {
  const { live } = setup();
  expect(() => live.engine("attacker")).toThrow(/manifest/);
  mocks.client.getChainId.mockResolvedValue(1);
  await expect(live.ready("public")).rejects.toThrow(/Sepolia/);
  mocks.client.getChainId.mockResolvedValue(11155111);
  mocks.client.readContract.mockImplementation(async ({ functionName }: any) =>
    functionName === "decimals" ? 6 : a,
  );
  await expect(live.ready("public")).rejects.toThrow(/signer rotation/);
});
it("checks engines without a venue router or ENS record", async () => {
  const { live } = setup();
  await expect(live.ready("mumbai")).resolves.toMatchObject({ engine: b });
  await expect(live.ready(b)).resolves.toMatchObject({ engine: b });
  const called = mocks.client.readContract.mock.calls.map(([r]: any) => r.functionName);
  expect(called).not.toContain("AQUA");
  expect(called).toEqual(expect.arrayContaining(["decimals", "signer", "pools"]));
});
it("reads current NFT holdings and enables settlement for payable and zero-payout positions", async () => {
  const { live } = setup();
  const read = mocks.client.readContract.getMockImplementation()!;
  mocks.client.readContract.mockImplementation((args: any) =>
    args.functionName === "eventText"
      ? Promise.resolve("Example event")
      : read(args),
  );
  mocks.readPositionsOf.mockResolvedValue([
    {
      positionId: 1n,
      status: "open",
      payoutUsdc: null,
      legs: [{ eventId: 0, closesAt: 4_000_000_000 }],
    },
    {
      positionId: 2n,
      legs: [{ eventId: 0, closesAt: 0 }],
      status: "claimable",
      payoutUsdc: 123456n,
    },
    {
      positionId: 3n,
      legs: [{ eventId: 0, closesAt: 0 }],
      status: "claimed",
      payoutUsdc: 123456n,
    },
    {
      positionId: 4n,
      legs: [{ eventId: 0, closesAt: 0 }],
      status: "lost",
      payoutUsdc: 0n,
    },
    {
      positionId: 5n,
      status: "open",
      payoutUsdc: null,
      legs: [
        { eventId: 0, closesAt: 4_000_000_000 },
        { eventId: 1, closesAt: 4_000_000_000 },
      ],
    },
  ]);
  const result = await live.positions("public", b);
  expect(mocks.readPositionsOf).toHaveBeenCalledWith(mocks.client, a, a, b, {
    fromBlock: 1n,
  });
  expect(result.positions[0].positionContract).toBe(a);
  expect(result.positions[0].legs[0].question).toBe("Example event");
  expect(result.positions.map((p: any) => p.canClaim)).toEqual([
    false,
    true,
    false,
    true,
    false,
  ]);
  expect(result.positions.every((p: any) => p.canSell === undefined)).toBe(true);
  expect(result.positions[1].payoutUsdc).toBe("123456");
  expect(result.positions[0].claim).toBeNull();
  expect(result.nextCursor).toBeNull();
});

it("discovers factory squads without duplicating the two named markets", async () => {
  const { live } = setup();
  const c = "0x0000000000000000000000000000000000000003";
  mocks.readSquads.mockResolvedValue([
    { engine: a, positions: a, name: "Public" },
    { engine: b, positions: a, name: "Mumbai" },
    { engine: c, positions: a, name: "Friends" },
  ]);
  const result = await live.squads();
  expect(result.engines.map((e: any) => e.id)).toEqual(["public", "mumbai", c]);
  await expect(live.ready(c)).resolves.toMatchObject({ engine: c });
});
it("recovers a factory squad after API restart and checks its position contract", async () => {
  const { live } = setup();
  const c = "0x0000000000000000000000000000000000000003";
  const original = mocks.client.readContract.getMockImplementation()!;
  mocks.client.readContract.mockImplementation(async (r: any) =>
    r.functionName === "indexOf"
      ? 1n
      : r.functionName === "squadAt"
        ? { engine: c, positions: b, name: "Friends" }
        : original(r),
  );
  await expect(live.ready(c)).rejects.toThrow(/Position token/);
  mocks.readEngine.mockResolvedValue({
    engine: c,
    gate: a,
    collateral: a,
    positions: b,
  });
  await expect(live.ready(c)).resolves.toMatchObject({ positions: b });
});
it("does not accept an arbitrary engine that was not created by the factory", async () => {
  const { live } = setup();
  mocks.client.readContract.mockResolvedValue(0n);
  await expect(
    live.ready("0x0000000000000000000000000000000000000003"),
  ).rejects.toMatchObject({ code: "INVALID_ENGINE" });
  expect(mocks.readEngine).not.toHaveBeenCalled();
});
