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
  it("reproduces the V3 sample table and fee-inclusive net", () => {
    const { p } = setup(),
      q = p.quote(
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
  it("protects payout version and duplicate execution", () => {
    const { p } = setup(),
      q = p.quote("mumbai", [{ eventId: 0, yes: true }], "2"),
      other = p.quote("mumbai", [{ eventId: 1, yes: false }], "2");
    p.trade(DEMO_WALLET, q.id);
    expect(() => p.trade(DEMO_WALLET, other.id)).toThrow(/changed/);
    expect(() => p.trade(DEMO_WALLET, q.id)).toThrow(/changed/);
    expect(p.positions(DEMO_WALLET)).toHaveLength(1);
  });
  it("rejects expired quotes and insufficient budgets", () => {
    const { p, tick } = setup();
    expect(() =>
      p.quote("mumbai", [{ eventId: 0, yes: true }], "0.01"),
    ).toThrow(/costs/);
    const q = p.quote("mumbai", [{ eventId: 0, yes: true }], "2");
    tick(90);
    expect(() => p.trade(DEMO_WALLET, q.id)).toThrow(/expired/);
  });
  it("isolates pool versions", () => {
    const { p } = setup(),
      a = p.quote("mumbai", [{ eventId: 0, yes: true }], "2"),
      b = p.quote("public", [{ eventId: 0, yes: true }], "2");
    p.trade(DEMO_WALLET, a.id);
    expect(p.trade(DEMO_WALLET, b.id).engineId).toBe("public");
  });
  it("requires resolved events and owner, averages Void, and pays once", () => {
    const { p } = setup(),
      q = p.quote(
        "mumbai",
        [
          { eventId: 0, yes: true },
          { eventId: 1, yes: false },
        ],
        "2",
      ),
      position = p.trade(DEMO_WALLET, q.id);
    expect(() => p.claim(DEMO_WALLET, position.id)).toThrow(/final/);
    p.resolve("mumbai", { 0: 1, 1: 2 });
    expect(() =>
      p.claim("0x0000000000000000000000000000000000000001", position.id),
    ).toThrow(/not your/);
    const rows = q.payoutTable.filter((r) => r.pattern >> 1 === 1);
    const expected =
      (parseUnits(rows[0]!.payout) + parseUnits(rows[1]!.payout)) / 2n;
    expect(parseUnits(p.claim(DEMO_WALLET, position.id).payout!)).toBe(
      expected,
    );
    expect(() => p.claim(DEMO_WALLET, position.id)).toThrow(/already/);
  });
  it("forbids trading and rewriting finalized events", () => {
    const { p } = setup();
    p.resolve("mumbai", { 0: 1 });
    expect(() => p.resolve("mumbai", { 0: 0 })).toThrow(/cannot change/);
    expect(() => p.quote("mumbai", [{ eventId: 0, yes: true }], "2")).toThrow(
      /not open/,
    );
  });
  it("keeps the capacity counter across repeat quotes", () => {
    const { p } = setup();
    for (let i = 0; i < 39; i++) {
      const q = p.quote("mumbai", [{ eventId: 0, yes: true }], "2");
      p.trade(DEMO_WALLET, q.id);
    }
    expect(p.positions(DEMO_WALLET)).toHaveLength(39);
    const next = p.quote("mumbai", [{ eventId: 0, yes: true }], "2");
    expect(() => p.trade(DEMO_WALLET, next.id)).toThrow(/exhausted/);
  });
});

it("rolls a new round without resetting earlier quotes, claims, or outcomes", () => {
  const { p } = setup(),
    q = p.quote("mumbai", [{ eventId: 0, yes: true }], "2"),
    pos = p.trade(DEMO_WALLET, q.id);
  expect(() => p.newRound()).toThrow(/Resolve/);
  p.resolve("mumbai", { 0: 1, 1: 1, 2: 2, 3: 1, 4: 1, 5: 1, 6: 1, 7: 1 });
  const next = p.newRound();
  expect(next.engineId).not.toBe("mumbai");
  expect(p.markets(next.engineId)[0]!.state).toBe(0);
  expect(p.markets("mumbai")[0]!.outcome).toBe(1);
  expect(p.claim(DEMO_WALLET, pos.id).claimed).toBe(true);
  expect(() => p.trade(DEMO_WALLET, q.id)).toThrow(/changed/);
});
