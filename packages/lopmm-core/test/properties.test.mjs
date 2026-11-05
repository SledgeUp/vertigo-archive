import { test } from "node:test";
import assert from "node:assert/strict";
import {
  LopmmMarket,
  WAD,
  parseUnits as p,
  apportion,
  settlePayoutUsdc,
} from "../dist/index.js";
test("canonical blocks prevent uniform-offset growth and preserve purchased historical payouts", () => {
  const m = new LopmmMarket({
    engineId: "gauge",
    eventCount: 3,
    liquidityWad: WAD,
  });
  const a = apportion([1n, 2n, 2n, 5n], WAD),
    b = apportion([5n, 2n, 2n, 1n], WAD);
  const first = m.tradeDistribution(3, a);
  const payouts = first.payoutTable.map((r) => r.payoutWad);
  for (let i = 0; i < 100; i++) m.tradeDistribution(3, i % 2 === 0 ? b : a);
  assert.ok(m.snapshot().blocks.every((block) => block.valuesWad.includes(0n)));
  assert.deepEqual(
    first.payoutTable.map((r) => r.payoutWad),
    payouts,
  );
  assert.deepEqual(m.quote(3), a);
});
test("every three-leg Yes/No/Void settlement stays within the reserved maximum", () => {
  const m = new LopmmMarket({
    engineId: "settle",
    eventCount: 8,
    liquidityWad: 10n * WAD,
  });
  const t = m.tradeOrder(0b100101, 0b101, p("0.6"));
  for (let a = 0; a < 3; a++)
    for (let b = 0; b < 3; b++)
      for (let c = 0; c < 3; c++) {
        const payout = settlePayoutUsdc(t, [a, b, c]);
        assert.ok(payout >= 0n && payout <= t.maximumPayoutUsdc);
      }
});
test("paid target infeasibility after ripple is explicit; an unchanged order still does nothing", () => {
  const m = new LopmmMarket({
    engineId: "floor",
    eventCount: 3,
    liquidityWad: WAD,
  });
  m.tradeOrder(7, 7, p("0.86"));
  m.tradeOrder(1, 1, p("0.98"));
  const quote = m.quote(7);
  assert.ok(quote.some((x) => x < p("0.02")));
  const before = m.snapshot();
  const q = m.tradeOrder(7, 7, quote[7]);
  assert.equal(q.status, "no-op");
  assert.equal(q.totalPaymentUsdc, 0n);
  assert.deepEqual(m.snapshot(), before);
  const bounds = m.bounds(7, 7);
  assert.equal(bounds.available, false);
});
