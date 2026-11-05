import { test } from "node:test";
import assert from "node:assert/strict";
import {
  WAD,
  lnWad,
  expWad,
  parseUnits,
  formatUnits,
  apportion,
  softmaxWad,
  costWad,
  eventIds,
  subsets,
  restrictPattern,
  buildTarget,
  targetBounds,
} from "../dist/index.js";
const p = parseUnits;
test("exact decimal conversion and token quantum boundaries", () => {
  assert.equal(p("1.000001", 6), 1000001n);
  assert.equal(formatUnits(-1000001n, 6), "-1.000001");
  assert.equal(formatUnits(0n, 0), "0");
  assert.equal(p("0.000000000000000001"), 1n);
  for (const invalid of ["1e3", "NaN", "1.0000001", "01", " 1"])
    assert.throws(() => p(invalid, 6));
});
test("log/exp use stable integer math and reject unsafe domains", () => {
  assert.equal(lnWad(WAD), 0n);
  assert.equal(expWad(0n), WAD);
  for (const input of ["0.02", "0.1", "0.5", "1", "2", "8"]) {
    const x = p(input);
    assert.ok(
      Math.abs(Number(lnWad(x)) / 1e18 - Math.log(Number(x) / 1e18)) < 1e-15,
    );
    assert.ok(Math.abs(Number(expWad(lnWad(x))) - Number(x)) < 32);
  }
  assert.throws(() => lnWad(0n));
  assert.throws(() => expWad(37n * WAD));
  assert.deepEqual(softmaxWad([1000n * WAD, 1000n * WAD], WAD), [
    WAD / 2n,
    WAD / 2n,
  ]);
  assert.equal(
    costWad([1000n * WAD, 1000n * WAD], WAD) - costWad([0n, 0n], WAD),
    1000n * WAD,
  );
  assert.throws(() => softmaxWad([0n, 37n * WAD], WAD));
});
test("noncontiguous mask ordering and MSB pattern convention", () => {
  assert.deepEqual(eventIds(0b100101, 8), [0, 2, 5]);
  assert.deepEqual(subsets(0b100101, 8), [1, 4, 32, 5, 33, 36, 37]);
  assert.equal(restrictPattern(37, 0b101, 33, 8), 0b11);
  assert.equal(restrictPattern(37, 0b101, 4, 8), 0);
  for (const mask of [0, 256, 15, -1, 1.5])
    assert.throws(() => eventIds(mask, 8));
});
test("exact normalization with a pinned feasible target replaces clamping", () => {
  const current = apportion(Array(8).fill(1n), WAD);
  const bounds = targetBounds(current, 7, p("0.02"));
  assert.equal(bounds.maximumTargetWad, p("0.86"));
  assert.throws(
    () => buildTarget(current, 7, p("0.98"), p("0.02")),
    /feasible/,
  );
  const target = buildTarget(current, 7, p("0.86"), p("0.02"));
  assert.equal(target[7], p("0.86"));
  assert.equal(
    target.reduce((a, b) => a + b, 0n),
    WAD,
  );
  assert.ok(target.every((x) => x >= p("0.02")));
  assert.deepEqual(buildTarget(current, 7, current[7], p("0.02")), current);
  const uneven = [p("0.1"), p("0.2"), p("0.3"), p("0.4")];
  const t = buildTarget(uneven, 3, p("0.7"), p("0.02"));
  assert.deepEqual(t, [p("0.05"), p("0.1"), p("0.15"), p("0.7")]);
});
