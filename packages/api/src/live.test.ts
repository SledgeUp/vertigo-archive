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
  quoteByAmount: vi.fn(),
  buildAmountTrade: vi.fn(),
  buildQuoteCall: vi.fn(),
  readPositionsOf: vi.fn(),
  readSquadMeta: vi.fn(),
  readSquads: vi.fn(),
  readVenue: vi.fn(),
  buildUniswapTrade: vi.fn(),
}));
vi.mock("@vertigo/protocol-client/engine", async (original) => ({
  ...(await original<typeof import("@vertigo/protocol-client/engine")>()),
  createEngineReadClient: () => mocks.client,
  readEngine: mocks.readEngine,
  quoteByAmount: mocks.quoteByAmount,
  buildAmountTrade: mocks.buildAmountTrade,
  buildQuoteCall: mocks.buildQuoteCall,
  readPositionsOf: mocks.readPositionsOf,
  readSquadMeta: mocks.readSquadMeta,
  readSquads: mocks.readSquads,
  readVenue: mocks.readVenue,
  buildUniswapTrade: mocks.buildUniswapTrade,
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
  mocks.readVenue.mockResolvedValue({
    mode: 0,
    venues: ["oneinch"],
    hook: null,
    poolKey: null,
  });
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
        budget: "2",
      },
    ),
  ).rejects.toThrow(/World ID again/);
  expect(mocks.quoteByAmount).not.toHaveBeenCalled();
});
it("rejects cross-wallet quote access but retains successful receipt lookup after quote expiry", async () => {
  const { live, store } = setup();
  store.set("live-quote", "q", { owner: a, expiresAt: 1 });
  await expect(
    live.saved({ id: "s", wallet: b, expiresAt: 9999999999 }, "q"),
  ).rejects.toThrow(/belong/);
  expect(
    (await live.saved({ id: "s", wallet: a, expiresAt: 9999999999 }, "q"))
      .owner,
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
  mocks.quoteByAmount.mockResolvedValue({
    ok: true,
    totalPaymentUsdc: 3000000n,
    maxPaymentUsdc: 2000000n,
  });
  await expect(
    live.quote(
      { id: "s", wallet, expiresAt: 9999999999 },
      {
        engineId: "public",
        legs: [{ eventId: 0, yes: true }],
        budget: "2",
      },
    ),
  ).rejects.toThrow(/maximum payment/);
  expect(await store.list("live-quote")).toHaveLength(0);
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
  expect(await store.list("live-trade")).toHaveLength(0);
});

function bind(store: Store) {
  store.set("wallet", a, {
    humanId: "0x" + "01".repeat(32),
    environment: "staging",
    rpId: "rp_test",
    action: "test",
    verifiedAt: Math.floor(Date.now() / 1000),
  });
}
const session = { id: "s", wallet: a, expiresAt: 9999999999 } as const;
const request = {
  engineId: "public",
  legs: [{ eventId: 0, yes: true }],
  budget: "5",
};
it("quotes the typed amount for the verified human and preserves router/receipt bindings", async () => {
  const { live, store } = setup();
  bind(store);
  const snapshot = {
    engine: a,
    gate: a,
    router: a,
    collateral: a,
    positions: a,
    encodedOrder: "0x",
    stateVersion: 7n,
  };
  mocks.quoteByAmount.mockResolvedValue({
    ok: true,
    snapshot,
    selection: { mask: 1, side: 1, eventIds: [0] },
    positionId: 2n,
    stateVersion: 7n,
    requestedWad: 600000000000000000n,
    totalPaymentUsdc: 4990000n,
    maxPaymentUsdc: 5000000n,
    allowance: { remainingUsdc: 10000000n },
    preview: { nextSnapshot: { targetRule: "graded" } },
    quote: {
      schemaVersion: "0.1.0",
      mode: "live",
      total: "4.99",
      budget: "5",
      premium: "4.975",
      fee: "0.015",
      warnings: ["unused amount stays"],
      payoutTable: [{ pattern: 1, label: "Y", payout: "7", net: "2.01" }],
    },
  });
  mocks.buildAmountTrade.mockReturnValue({
    approve: { to: a, data: "0xaaaa", value: 0n },
    trade: { to: b, data: "0xbbbb", value: 0n },
  });
  mocks.buildQuoteCall.mockReturnValue({ to: b, data: "0xcccc" });
  const q = await live.quote(session, request);
  expect(mocks.quoteByAmount).toHaveBeenCalledWith(
    mocks.client,
    a,
    expect.objectContaining({
      amountUsdc: 5000000n,
      humanId: "0x" + "01".repeat(32),
    }),
  );
  const authorization = mocks.buildAmountTrade.mock.calls[0]![1];
  expect(authorization.voucher.wallet).toBe(a);
  expect(authorization.voucher.poolId).toBe(
    keccak256(stringToHex(a.toLowerCase())),
  );
  expect(mocks.buildQuoteCall).toHaveBeenCalledWith(
    expect.objectContaining({
      maxPaymentUsdc: 5000000n,
      stateVersion: 7n,
      positionId: 2n,
    }),
  );
  expect(mocks.client.call).toHaveBeenCalledWith({
    account: a,
    to: b,
    data: "0xcccc",
  });
  expect(q).toMatchObject({
    owner: a,
    targetRule: "graded",
    total: "4.99",
    budget: "5",
    totalPaymentUsdc: "4990000",
    transaction: { to: b, data: "0xbbbb" },
    rows: [{ scenario: "Y", payout: "7", net: "2.01" }],
  });
  expect(await store.list("live-quote")).toHaveLength(1);
  expect(q.humanId).toBeUndefined();
});
it.each(["AMOUNT_TOO_SMALL", "NO_FEASIBLE_TARGET", "ALLOWANCE_EXHAUSTED"])(
  "returns %s without preparing or storing a trade",
  async (reason) => {
    const { live, store } = setup();
    bind(store);
    mocks.quoteByAmount.mockResolvedValue({
      ok: false,
      reason,
      message: "Choose another amount",
      allowance: null,
    });
    await expect(live.quote(session, request)).rejects.toMatchObject({
      code: reason,
    });
    expect(mocks.buildAmountTrade).not.toHaveBeenCalled();
    expect(await store.list("live-quote")).toHaveLength(0);
  },
);
it.each(["0", "-1", "1.0000001", "1e2", "", "NaN"])(
  "rejects invalid amount %s without rounding",
  async (budget) => {
    const { live } = setup();
    await expect(
      live.quote(session, { ...request, budget }),
    ).rejects.toMatchObject({ code: "INVALID_QUOTE" });
    expect(mocks.quoteByAmount).not.toHaveBeenCalled();
  },
);
it("does not persist a quote rejected by the live router", async () => {
  const { live, store } = setup();
  bind(store);
  mocks.quoteByAmount.mockResolvedValue({
    ok: true,
    snapshot: { router: a, collateral: a, positions: a, encodedOrder: "0x" },
    selection: { mask: 1, side: 1 },
    positionId: 2n,
    stateVersion: 7n,
    requestedWad: 600000000000000000n,
    totalPaymentUsdc: 4990000n,
    maxPaymentUsdc: 5000000n,
  });
  mocks.buildAmountTrade.mockReturnValue({ approve: {}, trade: {} });
  mocks.buildQuoteCall.mockReturnValue({ to: b, data: "0xcccc" });
  mocks.client.call.mockRejectedValue(new Error("State changed"));
  await expect(live.quote(session, request)).rejects.toThrow("State changed");
  expect(await store.list("live-quote")).toHaveLength(0);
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
  // Only open single-event positions can be sold back.
  expect(result.positions.map((p: any) => p.canSell)).toEqual([
    true,
    false,
    false,
    false,
    false,
  ]);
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
    router: a,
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
it("keeps Mumbai ENS checks when the engine is selected by address", async () => {
  const { live } = setup();
  mocks.client.getEnsText.mockResolvedValue(a);
  await expect(live.ready(b)).rejects.toThrow(/ENS engine/);
});

function okQuote() {
  return {
    ok: true,
    snapshot: {
      engine: a,
      gate: a,
      router: a,
      collateral: a,
      positions: a,
      encodedOrder: "0x",
      stateVersion: 7n,
    },
    selection: { mask: 1, side: 1, eventIds: [0] },
    positionId: 2n,
    stateVersion: 7n,
    requestedWad: 600000000000000000n,
    totalPaymentUsdc: 4990000n,
    maxPaymentUsdc: 5000000n,
    allowance: { remainingUsdc: 10000000n },
    preview: { nextSnapshot: { targetRule: "graded" } },
    quote: {
      schemaVersion: "0.1.0",
      mode: "live",
      total: "4.99",
      budget: "5",
      premium: "4.975",
      fee: "0.015",
      warnings: [],
      payoutTable: [{ pattern: 1, label: "Y", payout: "7", net: "2.01" }],
    },
  };
}
const poolKey = {
  currency0: a,
  currency1: b,
  fee: 0,
  tickSpacing: 1,
  hooks: b,
};

it("prepares a Uniswap v4 trade when the operator switched the engine to Uniswap", async () => {
  const { live, store } = setup();
  bind(store);
  mocks.quoteByAmount.mockResolvedValue(okQuote());
  mocks.readVenue.mockResolvedValue({
    mode: 1,
    venues: ["uniswap"],
    hook: b,
    poolKey,
  });
  mocks.buildUniswapTrade.mockReturnValue({
    approvals: {
      token: { to: a, data: "0x1111", value: 0n },
      permit2: { to: b, data: "0x2222", value: 0n },
    },
    trade: { to: b, data: "0x3333", value: 0n },
  });
  mocks.buildAmountTrade.mockClear();
  const q = await live.quote(session, request);
  expect(mocks.buildUniswapTrade).toHaveBeenCalledWith(
    expect.anything(),
    expect.anything(),
    { poolKey },
  );
  expect(mocks.buildAmountTrade).not.toHaveBeenCalled();
  expect(mocks.client.readContract).toHaveBeenCalledWith(
    expect.objectContaining({ functionName: "check" }),
  );
  expect(q).toMatchObject({
    venue: "uniswap",
    targetRule: "graded",
    transaction: { to: b, data: "0x3333" },
    approvals: [
      { kind: "erc20", amount: "4990000" },
      { kind: "permit2", amount: "4990000" },
    ],
  });
});

it("ignores any venue the member sends; 1inch and dual-venue engines quote on 1inch", async () => {
  const { live, store } = setup();
  bind(store);
  mocks.quoteByAmount.mockResolvedValue(okQuote());
  mocks.buildAmountTrade.mockReturnValue({
    approve: { to: a, data: "0xaaaa", value: 0n },
    trade: { to: b, data: "0xbbbb", value: 0n },
  });
  mocks.buildQuoteCall.mockReturnValue({ to: b, data: "0xcccc" });
  mocks.buildUniswapTrade.mockClear();
  const forced = { ...request, venue: "uniswap" } as typeof request;
  expect((await live.quote(session, forced)).venue).toBe("oneinch");
  mocks.readVenue.mockResolvedValue({
    mode: 2,
    venues: ["oneinch", "uniswap"],
    hook: b,
    poolKey,
  });
  expect((await live.quote(session, forced)).venue).toBe("oneinch");
  expect(mocks.buildUniswapTrade).not.toHaveBeenCalled();
});

it("labels purchased rules by the switch version without rewriting stored payouts", async () => {
  const { live } = setup();
  const read = mocks.client.readContract.getMockImplementation()!;
  mocks.client.readContract.mockImplementation((args: any) => {
    if (args.functionName === "gradedTargets") return Promise.resolve(true);
    if (args.functionName === "gradedFromVersion") return Promise.resolve(23n);
    if (args.functionName === "eventText")
      return Promise.resolve("Example event");
    return read(args);
  });
  const oldPayouts = [8509895441979934300n, 18078934938943500900n];
  const newPayouts = [800n, 1960073760785579700n];
  mocks.readPositionsOf.mockResolvedValue([
    {
      positionId: 21n,
      stateVersion: 22n,
      status: "open",
      payoutUsdc: null,
      payoutsWad: oldPayouts,
      legs: [{ eventId: 0, closesAt: 4_000_000_000 }],
    },
    {
      positionId: 22n,
      stateVersion: 23n,
      status: "open",
      payoutUsdc: null,
      payoutsWad: newPayouts,
      legs: [{ eventId: 0, closesAt: 4_000_000_000 }],
    },
  ]);
  const result = await live.positions("public", b);
  expect(result.positions.map((p: any) => p.payoutRule)).toEqual([
    "proportional",
    "graded",
  ]);
  expect(result.positions[0].payoutsWad).toEqual(oldPayouts.map(String));
  expect(result.positions[1].payoutsWad).toEqual(newPayouts.map(String));
});
