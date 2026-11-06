import { describe, it, expect, afterEach } from "vitest";
import { FixtureProvider, DEMO_WALLET } from "./fixture-provider";
import { Store } from "./store";
import { parseUnits } from "@vertigo/interfaces";
const stores: Store[] = [];
afterEach(() => {
  stores.splice(0).forEach((s) => s.close());
});
function setup() {
  let now = 1000;
  const store = new Store();
  stores.push(store);
  return {
    p: new FixtureProvider(store, () => now),
    store,
    tick: (n: number) => {
      now += n;
    },
  };
}
describe("fixture flow (not onchain economic verification)", () => {
  it("reproduces the V3 sample table and fee-inclusive net", async () => {
    const { p } = setup(),
      q = await p.quote(
        "mumbai",
        [
          { eventId: 0, yes: true },
          { eventId: 1, yes: true },
        ],
        "2",
      );
    expect(q.premium).toBe("1.098613");
    expect(q.payoutTable.map((r) => r.payout)).toEqual([
      "0.693147",
      "0.693147",
      "0.693147",
      "1.791759",
    ]);
    expect(parseUnits(q.payoutTable[3]!.net.replace("-", ""))).toBe(
      parseUnits(q.payoutTable[3]!.payout) - parseUnits(q.total),
    );
    expect(q.mode).toBe("fixture");
    expect(q.engineAddress).toBeNull();
  });
  it("protects payout version and duplicate execution", async () => {
    const { p } = setup(),
      q = await p.quote("mumbai", [{ eventId: 0, yes: true }], "2"),
      other = await p.quote("mumbai", [{ eventId: 1, yes: false }], "2");
    await p.trade(DEMO_WALLET, q.id);
    await expect(p.trade(DEMO_WALLET, other.id)).rejects.toThrow(/changed/);
    await expect(p.trade(DEMO_WALLET, q.id)).rejects.toThrow(/changed/);
    expect(await p.positions(DEMO_WALLET)).toHaveLength(1);
  });
  it("rejects expired quotes and insufficient budgets", async () => {
    const { p, tick } = setup();
    await expect(p.quote("mumbai", [{ eventId: 0, yes: true }], "0.01")).rejects.toThrow(/costs/);
    const q = await p.quote("mumbai", [{ eventId: 0, yes: true }], "2");
    tick(90);
    await expect(p.trade(DEMO_WALLET, q.id)).rejects.toThrow(/expired/);
  });
  it("isolates pool versions", async () => {
    const { p } = setup(),
      a = await p.quote("mumbai", [{ eventId: 0, yes: true }], "2"),
      b = await p.quote("public", [{ eventId: 0, yes: true }], "2");
    await p.trade(DEMO_WALLET, a.id);
    expect((await p.trade(DEMO_WALLET, b.id)).engineId).toBe("public");
  });
  it("requires resolved events and owner, averages Void, and pays once", async () => {
    const { p } = setup(),
      q = await p.quote(
        "mumbai",
        [
          { eventId: 0, yes: true },
          { eventId: 1, yes: false },
        ],
        "2",
      ),
      position = await p.trade(DEMO_WALLET, q.id);
    await expect(p.claim(DEMO_WALLET, position.id)).rejects.toThrow(/final/);
    await p.resolve("mumbai", { 0: 1, 1: 2 });
    await expect(p.claim("0x0000000000000000000000000000000000000001", position.id)).rejects.toThrow(/not your/);
    const rows = q.payoutTable.filter((r) => r.pattern >> 1 === 1);
    const expected =
      (parseUnits(rows[0]!.payout) + parseUnits(rows[1]!.payout)) / 2n;
    expect(parseUnits((await p.claim(DEMO_WALLET, position.id)).payout!)).toBe(
      expected,
    );
    await expect(p.claim(DEMO_WALLET, position.id)).rejects.toThrow(/already/);
  });
  it("forbids trading and rewriting finalized events", async () => {
    const { p } = setup();
    await p.resolve("mumbai", { 0: 1 });
    await expect(p.resolve("mumbai", { 0: 0 })).rejects.toThrow(/cannot change/);
    await expect(p.quote("mumbai", [{ eventId: 0, yes: true }], "2")).rejects.toThrow(
      /not open/,
    );
  });
  it("keeps the capacity counter across repeat quotes", async () => {
    const { p } = setup();
    for (let i = 0; i < 39; i++) {
      const q = await p.quote("mumbai", [{ eventId: 0, yes: true }], "2");
      await p.trade(DEMO_WALLET, q.id);
    }
    expect(await p.positions(DEMO_WALLET)).toHaveLength(39);
    const next = await p.quote("mumbai", [{ eventId: 0, yes: true }], "2");
    await expect(p.trade(DEMO_WALLET, next.id)).rejects.toThrow(/exhausted/);
  });
});

it("rolls a new round without resetting earlier quotes, claims, or outcomes", async () => {
  const { p } = setup(),
    q = await p.quote("mumbai", [{ eventId: 0, yes: true }], "2"),
    pos = await p.trade(DEMO_WALLET, q.id);
  await expect(p.newRound()).rejects.toThrow(/Resolve/);
  await p.resolve("mumbai", { 0: 1, 1: 1, 2: 2, 3: 1, 4: 1, 5: 1, 6: 1, 7: 1 });
  const next = await p.newRound();
  expect(next.engineId).not.toBe("mumbai");
  expect((await p.markets(next.engineId))[0]!.state).toBe(0);
  expect((await p.markets("mumbai"))[0]!.outcome).toBe(1);
  expect((await p.claim(DEMO_WALLET, pos.id)).claimed).toBe(true);
  await expect(p.trade(DEMO_WALLET, q.id)).rejects.toThrow(/changed/);
});
