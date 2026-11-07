import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  LopmmMarket,
  WAD,
  TOKEN_SCALE,
  parseUnits as p,
  settlePayoutUsdc,
  findAffordableTarget,
} from "../dist/index.js";
const model = (events = 3, feeBps = 0n) =>
  new LopmmMarket({
    engineId: "fixture-engine",
    eventCount: events,
    liquidityWad: WAD,
    feeBps,
  });
const near = (actual, expected) =>
  assert.ok(
    Math.abs(Number(actual) / 1e18 - expected) < 1e-12,
    `${actual} vs ${expected}`,
  );
const target = (values) => values.map((x) => p(x));
test("V1 Appendix B: own-block costs, connected quotes and purchased payouts", () => {
  const m = model();
  const initial = m.snapshot();
  const t = m.previewDistribution(3, target(["0.1", "0.2", "0.2", "0.5"]));
  assert.deepEqual(m.snapshot(), initial);
  near(t.costWad, 1.0704414117014134);
  assert.deepEqual(
    t.subtrades.map((s) => s.mask),
    [1, 2, 3],
  );
  near(t.subtrades[0].costWad, 0.5108256237659901);
  assert.equal(t.premiumUsdc, 1070442n);
  m.tradeDistribution(3, t.targetWad);
  assert.deepEqual(m.quote(3), t.targetWad);
  for (const [actual, expected] of m
    .quote(5)
    .map((x, i) => [x, [0.15, 0.15, 0.35, 0.35][i]]))
    near(actual, expected);
  near(t.payoutTable[0].payoutWad, 0.15415067982725836);
  near(t.payoutTable[3].payoutWad, 1.7635885922613586);
  const snapshot = m.snapshot();
  assert.equal(m.tradeDistribution(3, t.targetWad).costWad, 0n);
  assert.deepEqual(m.snapshot(), snapshot);
});
test("V2 fixed-truth sequence and repeat", () => {
  const m = model();
  const one = m.tradeDistribution(3, target(["0.25", "0.25", "0.15", "0.35"]));
  const truth = target([
    "0.2",
    "0.05",
    "0.1",
    "0.15",
    "0.05",
    "0.1",
    "0.05",
    "0.3",
  ]);
  const two = m.tradeDistribution(7, truth);
  near(one.costWad, 0.5108256237659901);
  near(two.costWad, 1.5786662537673464);
  assert.equal(two.deltasWad.length, 26);
  const before = m.snapshot();
  assert.equal(m.tradeDistribution(7, truth).costWad, 0n);
  assert.deepEqual(m.snapshot(), before);
  const losses = two.payoutTable.map((row) => {
    const firstPattern = row.pattern >> 1;
    return (
      row.payoutWad +
      one.payoutTable[firstPattern].payoutWad -
      one.costWad -
      two.costWad
    );
  });
  near(
    losses.reduce((a, b) => (a > b ? a : b)),
    0.906240396020654,
  );
});
test("V3 consumer order, fee-inclusive total and partial-match payouts", () => {
  const m = model(3, 30n);
  const t = m.tradeOrder(3, 3, WAD / 2n);
  near(t.costWad, Math.log(3));
  assert.equal(t.premiumUsdc, 1098613n);
  assert.equal(t.feeUsdc, 3296n);
  assert.equal(t.totalPaymentUsdc, 1101909n);
  for (const row of t.payoutTable) {
    near(
      row.payoutWad,
      row.pattern === 3 ? 1.791759469228055 : 0.6931471805599453,
    );
    assert.equal(row.netUsdc, row.payoutUsdc - t.totalPaymentUsdc);
  }
  assert.equal(m.tradeOrder(3, 3, WAD / 2n).costWad, 0n);
  const unchanged = m.previewOrder(3, 3, m.quote(3)[3] + 1n);
  assert.equal(unchanged.status, "no-op");
  assert.equal(unchanged.effectiveProbabilityWad, m.quote(3)[3]);
  const stored = t.payoutTable.map((r) => r.payoutWad);
  m.tradeOrder(1, 0, p("0.6"));
  assert.deepEqual(
    t.payoutTable.map((r) => r.payoutWad),
    stored,
  );
});
test("current-price consumer order is a true no-op after inconsistent connected repricing", () => {
  const m = model();
  m.tradeDistribution(3, target(["0.4", "0.1", "0.1", "0.4"]));
  m.tradeDistribution(1, target(["0.2", "0.8"]));
  const quote = m.quote(3);
  const before = m.snapshot();
  const reroute = m.previewDistribution(3, quote);
  near(reroute.costWad, 0.6319082146195388);
  const unchanged = m.tradeOrder(3, 3, quote[3]);
  assert.equal(unchanged.costWad, 0n);
  assert.ok(unchanged.noOp);
  assert.deepEqual(m.snapshot(), before);
});
test("a known nonmonotonic cost sequence is preserved, not hidden by binary search", () => {
  const fixture = JSON.parse(
    readFileSync(
      new URL("./fixtures/nonmonotonic.json", import.meta.url),
      "utf8",
    ),
  );
  const m = model(fixture.eventCount);
  for (const step of fixture.sequence)
    m.tradeDistribution(step.mask, step.targetWad.map(BigInt));
  const a = m.previewOrder(
    fixture.mask,
    fixture.side,
    BigInt(fixture.targetBeforeWad),
  );
  const b = m.previewOrder(
    fixture.mask,
    fixture.side,
    BigInt(fixture.targetAfterWad),
  );
  assert.ok(b.costWad < a.costWad);
  near(a.costWad, Number(fixture.referenceCostBefore));
  near(b.costWad, Number(fixture.referenceCostAfter));
  const budget = b.totalPaymentUsdc;
  const before = m.snapshot();
  const found = findAffordableTarget(m, fixture.mask, fixture.side, budget, 32);
  assert.equal(found.method, "bounded-grid-v1");
  assert.equal(found.continuousOptimum, false);
  assert.deepEqual(m.snapshot(), before);
  if (found.preview) assert.ok(found.preview.totalPaymentUsdc <= budget);
});
test("bounded budget search includes fees and chooses the highest affordable grid candidate", () => {
  const m = model(3, 300n);
  const before = m.snapshot();
  const count = 24;
  const budget = 1000000n;
  const result = findAffordableTarget(m, 7, 5, budget, count);
  assert.ok(result.preview);
  const bounds = m.bounds(7, 5);
  const affordable = [];
  for (let i = 0; i < count; i++) {
    const t =
      bounds.minimumPaidTargetWad +
      ((bounds.maximumTargetWad - bounds.minimumPaidTargetWad) * BigInt(i)) /
        BigInt(count - 1);
    const q = m.previewOrder(7, 5, t);
    if (q.totalPaymentUsdc > 0n && q.totalPaymentUsdc <= budget)
      affordable.push(t);
  }
  assert.equal(result.preview.targetWad[5], affordable.at(-1));
  assert.deepEqual(m.snapshot(), before);
  assert.equal(findAffordableTarget(m, 7, 5, 0n).preview, null);
});
test("Void settlement averages stored payouts and rounds once, without refunding premium", () => {
  const t = model().tradeOrder(3, 3, WAD / 2n);
  assert.equal(settlePayoutUsdc(t, [0, 0]), t.payoutTable[0].payoutUsdc);
  assert.equal(
    settlePayoutUsdc(t, [1, 2]),
    (t.payoutTable[2].payoutWad + t.payoutTable[3].payoutWad) /
      (2n * TOKEN_SCALE),
  );
  assert.equal(
    settlePayoutUsdc(t, [2, 2]),
    t.payoutTable.reduce((a, r) => a + r.payoutWad, 0n) / (4n * TOKEN_SCALE),
  );
  assert.notEqual(settlePayoutUsdc(t, [2, 2]), t.premiumUsdc);
  assert.throws(() => settlePayoutUsdc(t, [1]));
});
test("preview failures and detached snapshots cannot mutate the market", () => {
  const m = model();
  const before = m.snapshot();
  assert.throws(() =>
    m.tradeDistribution(3, target(["0.1", "0.2", "0.2", "0.4"])),
  );
  assert.throws(() => m.tradeOrder(7, 7, p("0.98")));
  assert.deepEqual(m.snapshot(), before);
  m.tradeOrder(1, 1, p("0.7"));
  const snapshot = m.snapshot();
  snapshot.blocks[0].valuesWad[0] = 999n;
  assert.notDeepEqual(m.snapshot(), snapshot);
  assert.throws(() => LopmmMarket.fromSnapshot(snapshot));
});

test("token boundary rounding is exact and independent of display formatting", () => {
  const m = new LopmmMarket({
    engineId: "rounding",
    eventCount: 1,
    liquidityWad: TOKEN_SCALE,
    feeBps: 30n,
  });
  const t = m.previewOrder(1, 1, p("0.7"));
  assert.equal(t.status, "dust");
  assert.equal(t.premiumUsdc, 1n);
  assert.equal(t.feeUsdc, 1n);
  assert.equal(t.totalPaymentUsdc, 2n);
  assert.ok(t.payoutTable.every((row) => row.payoutUsdc === 0n));
  assert.throws(
    () =>
      new LopmmMarket({
        engineId: "too-small",
        eventCount: 1,
        liquidityWad: 1n,
      }),
  );
});

test("single-event sale is the exact inverse of its purchase and never refunds more than cost", () => {
  const m = model(3);
  const before = m.quote(1);
  const bought = m.tradeOrder(1, 1, p("0.62"));
  const payouts = bought.payoutTable.map((row) => row.payoutWad);
  const drop = m.applySale(1, payouts);
  assert.deepEqual(m.quote(1), before);
  assert.equal(m.version, 2n);
  assert.ok(drop <= bought.costWad + 1n);
  assert.ok(bought.costWad - drop < 1000n);
  // After another trader moves the price up, the same shares are worth more.
  const again = m.tradeOrder(1, 1, p("0.55"));
  m.tradeOrder(1, 1, p("0.70"));
  assert.ok(
    m.applySale(
      1,
      again.payoutTable.map((row) => row.payoutWad),
    ) > again.costWad,
  );
  assert.throws(() => m.applySale(3, [0n, 0n, 0n, 0n]), RangeError);
});

test("graded rule pays partial matches in equal steps; singles and bounds behave", async () => {
  const { matchingLegs, gradedTargetBounds, buildGradedTarget } = await import(
    "../dist/index.js"
  );
  const graded = new LopmmMarket({
    engineId: "g",
    eventCount: 8,
    liquidityWad: 100n * WAD,
    feeBps: 30n,
    targetRule: "graded",
  });
  const b = graded.bounds(7, 7);
  assert.ok(b.available);
  const preview = graded.previewOrder(
    7,
    7,
    (b.minimumPaidTargetWad + b.maximumTargetWad) / 2n,
  );
  const byMatches = new Map();
  for (const row of preview.payoutTable) {
    const m = matchingLegs(row.pattern, 7, 3);
    const seen = byMatches.get(m);
    if (seen === undefined) byMatches.set(m, row.payoutWad);
    else
      assert.ok(
        (seen > row.payoutWad ? seen - row.payoutWad : row.payoutWad - seen) <
          1_000_000n,
      );
  }
  // All wrong pays nothing once rounded to collateral units (only WAD rounding dust).
  assert.ok(byMatches.get(0) < 1_000_000n);
  const step = byMatches.get(1) - byMatches.get(0);
  for (const m of [2, 3]) {
    const d = byMatches.get(m) - byMatches.get(m - 1);
    assert.ok(
      (d > step ? d - step : step - d) * 1_000_000n < step,
      `step ${m}`,
    );
  }
  // The maximum is exactly feasible; one quantum more is rejected.
  assert.equal(graded.previewOrder(7, 7, b.maximumTargetWad).status, "priced");
  assert.throws(
    () => graded.previewOrder(7, 7, b.maximumTargetWad + 1n),
    RangeError,
  );
  // Single-event orders are identical to the proportional rule.
  const plain = new LopmmMarket({
    engineId: "g",
    eventCount: 8,
    liquidityWad: 100n * WAD,
    feeBps: 30n,
  });
  assert.deepEqual(
    graded.previewOrder(1, 1, p("0.6")).payoutTable,
    plain.previewOrder(1, 1, p("0.6")).payoutTable,
  );
  // Never clamps: below the floor is rejected, not adjusted.
  const q = plain.quote(7);
  assert.throws(
    () =>
      buildGradedTarget(
        q,
        7,
        gradedTargetBounds(q, 7, WAD / 50n).maximumTargetWad + 1n,
        WAD / 50n,
      ),
    RangeError,
  );
  // The rule travels with snapshots.
  assert.equal(
    LopmmMarket.fromSnapshot(graded.snapshot()).targetRule,
    "graded",
  );
});

test("graded orders after correlated legacy trades retain a base payout and equal increments", async () => {
  const { matchingLegs } = await import("../dist/index.js");
  const m = new LopmmMarket({
    engineId: "mixed-history",
    eventCount: 3,
    liquidityWad: 100n * WAD,
    feeBps: 30n,
    targetRule: "proportional",
  });
  const legacy = m.tradeOrder(3, 3, WAD / 2n);
  const purchased = legacy.payoutTable.map((r) => r.payoutWad);
  m.targetRule = "graded";
  const b = m.bounds(7, 7);
  const t = m.tradeOrder(
    7,
    7,
    (b.minimumPaidTargetWad + b.maximumTargetWad) / 2n,
  );
  const levels = [0, 1, 2, 3].map((count) =>
    t.payoutTable.filter((r) => matchingLegs(r.pattern, 7, 3) === count),
  );
  // Subset-book offsets can leave a common base; zero all-wrong is not universal.
  assert.ok(levels[0][0].payoutWad > WAD);
  const base = levels[0][0].payoutWad;
  const step = levels[1][0].payoutWad - base;
  for (const [count, rows] of levels.entries()) {
    for (const row of rows) {
      const error = row.payoutWad - (base + BigInt(count) * step);
      assert.ok((error < 0n ? -error : error) < 1_000_000n);
    }
  }
  assert.deepEqual(
    legacy.payoutTable.map((r) => r.payoutWad),
    purchased,
  );
});
