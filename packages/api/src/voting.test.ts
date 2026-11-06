import { it, expect, vi, afterEach } from "vitest";
import { VotingService, votingActions } from "./voting";
import { Store } from "./store";
const mock = vi.hoisted(() => ({ vote: vi.fn(), eligibility: vi.fn() }));
vi.mock("@vertigo/protocol-client/engine", async (original) => ({
  ...(await original<typeof import("@vertigo/protocol-client/engine")>()),
  readVote: mock.vote,
  canVote: mock.eligibility,
}));
const a = "0x0000000000000000000000000000000000000001",
  b = "0x0000000000000000000000000000000000000002",
  c = "0x0000000000000000000000000000000000000003",
  d = "0x0000000000000000000000000000000000000004";
const session = { id: "s", wallet: a, expiresAt: 9999999999 } as const;
const stores: Store[] = [];
afterEach(() => {
  stores.splice(0).forEach((s) => s.close());
  vi.resetAllMocks();
});
function state() {
  return {
    supported: true,
    engine: a,
    eventId: 3,
    resolver: b,
    info: { resolved: false, closesAt: 1000n },
    now: 900n,
    admin: true,
    eligibleMembers: [a, b, c],
    eligibility: { elector: true, voted: false },
    vote: {
      phase: "none",
      proposer: a,
      closesAt: 1000,
      proposeBy: 1600,
      challengeBy: 1300,
      voteBy: 1600,
      finalizable: false,
      proposal: 1,
      evidence: "ipfs://proof",
      proposedAt: 1180,
    },
  };
}
function setup() {
  const store = new Store();
  stores.push(store);
  const client = {
    call: vi.fn().mockResolvedValue({}),
    getTransaction: vi.fn(),
    getTransactionReceipt: vi.fn(),
    readContract: vi.fn(),
    getBlock: vi.fn().mockResolvedValue({ timestamp: 900n }),
  };
  const live = {
    store,
    client,
    ready: vi.fn(),
    engine: () => a,
    manifest: { voteResolver: b, registry: c, gate: d },
  };
  const service = new VotingService(live as any);
  return { service, client, live, store };
}
function preparedState(service: VotingService, s: any) {
  return vi
    .spyOn(service, "view")
    .mockImplementation(
      async (_e, _i, w) => ({ ...s, actions: votingActions(s, w) }) as any,
    );
}
it("checks admin rights, distinct eligibility and the opening deadline", async () => {
  const s = state();
  expect(votingActions(s, a).open).toBe(true);
  s.admin = false;
  expect(votingActions(s, a).open).toBe(false);
  s.admin = true;
  s.eligibleMembers = [a, b];
  expect(votingActions(s, a).open).toBe(false);
  s.eligibleMembers = [a, b, c];
  s.now = 1000n;
  expect(votingActions(s, a).open).toBe(false);
});
it("only permits the designated proposer within the inclusive proposal window", async () => {
  const s = state();
  s.vote.phase = "open";
  s.now = 1000n;
  expect(votingActions(s, a).propose).toBe(true);
  expect(votingActions(s, b).propose).toBe(false);
  s.now = 1601n;
  expect(votingActions(s, a).propose).toBe(false);
});
it("guards frozen-elector challenges, one vote, deadlines and finalization", async () => {
  const s = state();
  s.now = 1200n;
  s.vote.phase = "proposed";
  expect(votingActions(s, a).challenge).toBe(true);
  s.eligibility.elector = false;
  expect(votingActions(s, a).challenge).toBe(false);
  s.eligibility.elector = true;
  s.vote.phase = "challenged";
  expect(votingActions(s, a).vote).toBe(true);
  s.eligibility.voted = true;
  expect(votingActions(s, a).vote).toBe(false);
  s.now = 1601n;
  s.eligibility.voted = false;
  expect(votingActions(s, a).vote).toBe(false);
  s.vote.finalizable = true;
  expect(votingActions(s, a).finalize).toBe(true);
  s.info.resolved = true;
  expect(Object.values(votingActions(s, a)).some(Boolean)).toBe(false);
});
it("does not grant an anonymous wallet any action", async () => {
  const s = state();
  s.vote.finalizable = true;
  expect(Object.values(votingActions(s)).some(Boolean)).toBe(false);
});
it("deduplicates gate identities without exposing them and does not count unbound members", async () => {
  const { service, client } = setup();
  mock.vote.mockResolvedValue({ ...state().vote, electorate: [] });
  mock.eligibility.mockResolvedValue({ elector: false, voted: false });
  const person = "0x" + "01".repeat(32);
  client.readContract.mockImplementation(async ({ functionName, args }: any) =>
    functionName === "eventInfo"
      ? [
          {
            ...state().info,
            criteriaHash: "0x" + "ab".repeat(32),
            resolver: b,
          },
          0,
        ]
      : functionName === "members"
        ? [a, b, c, d]
        : functionName === "isAdmin"
          ? true
          : args[0] === d
            ? "0x" + "00".repeat(32)
            : args[0] === c
              ? "0x" + "02".repeat(32)
              : person,
  );
  const v: any = await service.view("mumbai", 3, a);
  expect(v.eligibleMembers).toEqual([a, c]);
  expect(v.actions.open).toBe(false);
  expect(JSON.stringify(v)).not.toContain(person);
});
it("rejects stale proposal reviews before constructing or persisting a vote", async () => {
  const { service, client, store } = setup();
  const s = state();
  s.vote.phase = "challenged";
  s.now = 1250n;
  preparedState(service, { ...s, proposalHash: "new" });
  await expect(
    service.prepare(session, {
      engineId: "mumbai",
      eventId: 3,
      action: "vote",
      proposalHash: "old",
      outcome: 1,
    }),
  ).rejects.toMatchObject({ code: "PROPOSAL_CHANGED" });
  expect(client.call).not.toHaveBeenCalled();
  expect(await store.list("vote-action")).toHaveLength(0);
});
it.each(["open", "propose", "challenge", "vote", "finalize"])(
  "prepares %s from the authenticated sender and confirms exact receipt calldata",
  async (action) => {
    const { service, client, store } = setup();
    const s = state();
    s.vote.phase =
      action === "open"
        ? "none"
        : action === "propose"
          ? "open"
          : action === "challenge"
            ? "proposed"
            : "challenged";
    s.now = action === "open" ? 900n : 1200n;
    s.vote.finalizable = action === "finalize";
    preparedState(service, { ...s, proposalHash: "review" });
    const p = await service.prepare(session, {
      engineId: "mumbai",
      eventId: 3,
      action,
      proposer: a,
      outcome: 1,
      evidence: "ipfs://proof",
      reason: "Evidence conflicts",
      proposalHash: "review",
    });
    expect(client.call).toHaveBeenCalledWith(
      expect.objectContaining({ account: a, to: b }),
    );
    client.getTransaction.mockResolvedValue({
      from: a,
      to: b,
      input: p.transaction.data,
    });
    client.getTransactionReceipt.mockResolvedValue({
      status: "success",
      blockNumber: 123n,
    });
    const hash = ("0x" + "ab".repeat(32)) as `0x${string}`;
    await service.confirm(session, p.id, hash);
    expect(await store.list("vote-receipt")).toHaveLength(1);
    await expect(
      service.confirm({ ...session, wallet: b }, p.id, hash),
    ).rejects.toMatchObject({ code: "ACTION_NOT_FOUND" });
    client.getTransaction.mockResolvedValue({ from: a, to: b, input: "0x00" });
    await expect(service.confirm(session, p.id, hash)).rejects.toMatchObject({
      code: "RECEIPT_MISMATCH",
    });
  },
);
it("does not save a prepared action if the real contract simulation rejects it", async () => {
  const { service, client, store } = setup();
  preparedState(service, state());
  client.call.mockRejectedValue(new Error("Contract reverted"));
  await expect(
    service.prepare(session, {
      engineId: "mumbai",
      eventId: 3,
      action: "open",
      proposer: a,
    }),
  ).rejects.toThrow("Contract reverted");
  expect(await store.list("vote-action")).toHaveLength(0);
});
it("rejects replayed votes before preparing another wallet request", async () => {
  const { service } = setup();
  const s = state();
  s.vote.phase = "challenged";
  s.now = 1200n;
  s.eligibility.voted = true;
  preparedState(service, s);
  await expect(
    service.prepare(session, {
      engineId: "mumbai",
      eventId: 3,
      action: "vote",
      outcome: 1,
    }),
  ).rejects.toMatchObject({ code: "VOTE_ACTION_UNAVAILABLE" });
});
it("distinguishes a reverted matching receipt from an unrelated receipt", async () => {
  const { service, client, store } = setup();
  preparedState(service, state());
  const p = await service.prepare(session, {
    engineId: "mumbai",
    eventId: 3,
    action: "open",
    proposer: a,
  });
  const hash = ("0x" + "ab".repeat(32)) as `0x${string}`;
  client.getTransaction.mockResolvedValue({
    from: a,
    to: b,
    input: p.transaction.data,
  });
  client.getTransactionReceipt.mockResolvedValue({
    status: "reverted",
    blockNumber: 123n,
  });
  await expect(service.confirm(session, p.id, hash)).rejects.toMatchObject({
    code: "VOTE_TRANSACTION_REVERTED",
  });
  expect(await store.list("vote-receipt")).toHaveLength(0);
  client.getTransaction.mockResolvedValue({
    from: c,
    to: b,
    input: p.transaction.data,
  });
  await expect(service.confirm(session, p.id, hash)).rejects.toMatchObject({
    code: "RECEIPT_MISMATCH",
  });
});
it("rejects invalid targets and wallet-resolved events without building a voting action", async () => {
  const { service, client } = setup();
  for (const id of [-1, 8, 1.5, "3", null]) {
    await expect(service.view("mumbai", id, a)).rejects.toMatchObject({
      code: "INVALID_EVENT",
    });
  }
  client.readContract.mockResolvedValue([
    { ...state().info, criteriaHash: "0x" + "ab".repeat(32), resolver: c },
    0,
  ]);
  expect(await service.view("mumbai", 3, a)).toMatchObject({
    supported: false,
  });
  await expect(
    service.prepare(session, {
      engineId: "mumbai",
      eventId: 3,
      action: "open",
      proposer: a,
    }),
  ).rejects.toMatchObject({ code: "VOTING_UNAVAILABLE" });
  expect(client.call).not.toHaveBeenCalled();
});
