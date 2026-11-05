import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { LopmmMarket, WAD, apportion } from "../dist/index.js";
const seed = 20261105;
function randomGenerator(seed) {
  let value = seed >>> 0;
  return () => {
    value = (Math.imul(1664525, value) + 1013904223) >>> 0;
    return value;
  };
}
test("10,000 seeded trades agree with an independent 70-digit reference, including rounded money", () => {
  const random = randomGenerator(seed);
  let market;
  let previous;
  const cases = [];
  for (let i = 0; i < 10000; i++) {
    const reset = i % 32 === 0;
    if (reset) {
      market = new LopmmMarket({
        engineId: "parity-fixture",
        eventCount: 1 + (random() % 8),
        liquidityWad: BigInt(1 + (random() % 100)) * WAD,
        feeBps: BigInt(random() % 301),
      });
      previous = undefined;
    }
    const ids = Array.from({ length: market.eventCount }, (_, i) => i);
    for (let j = ids.length - 1; j > 0; j--) {
      const k = random() % (j + 1);
      [ids[j], ids[k]] = [ids[k], ids[j]];
    }
    const count = 1 + (random() % Math.min(3, ids.length));
    let mask = ids.slice(0, count).reduce((m, id) => m | (1 << id), 0);
    let target = apportion(
      Array.from({ length: 2 ** count }, () => BigInt(500 + (random() % 501))),
      WAD,
    );
    if (i % 11 === 0 && previous) {
      mask = previous.mask;
      target = previous.target;
    }
    if (i % 17 === 0) {
      mask = 1 << ids[0];
      target = [WAD / 50n, (49n * WAD) / 50n];
    }
    const actual = market.tradeDistribution(mask, target);
    assert.ok(
      actual.subtrades.every(
        (s) => s.deltasWad.every((v) => v >= 0n) && s.deltasWad.includes(0n),
      ),
    );
    assert.ok(market.snapshot().blocks.every((b) => b.valuesWad.includes(0n)));
    cases.push({
      reset,
      eventCount: market.eventCount,
      liquidityWad: market.liquidityWad,
      feeBps: market.feeBps,
      mask,
      targetWad: target,
      actual: {
        costWad: actual.costWad,
        premiumUsdc: actual.premiumUsdc,
        feeUsdc: actual.feeUsdc,
        subtrades: actual.subtrades,
        payoutTable: actual.payoutTable,
        quoteAfter: market.quote(mask),
      },
    });
    previous = { mask, target };
  }
  assert.deepEqual(
    [...new Set(cases.map((c) => c.eventCount))].sort((a, b) => a - b),
    [1, 2, 3, 4, 5, 6, 7, 8],
  );
  assert.deepEqual(
    [
      ...new Set(cases.map((c) => c.mask.toString(2).replace(/0/g, "").length)),
    ].sort(),
    [1, 2, 3],
  );
  const result = spawnSync(
    "python3",
    [fileURLToPath(new URL("../reference/verify.py", import.meta.url))],
    {
      input: JSON.stringify({ seed, cases }, (_, v) =>
        typeof v === "bigint" ? String(v) : v,
      ),
      encoding: "utf8",
      maxBuffer: 16 * 1024 * 1024,
      timeout: 180000,
    },
  );
  assert.equal(result.status, 0, result.stderr || String(result.error));
  const report = JSON.parse(result.stdout);
  assert.equal(report.cases, 10000);
  assert.equal(report.roundedPaymentsAndPayouts, "identical");
  console.log("Reference parity:", JSON.stringify(report));
});
