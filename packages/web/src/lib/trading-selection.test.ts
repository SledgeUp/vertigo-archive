import { it, expect } from "vitest";
import { addMarketLeg } from "./trading-selection";
it("adds sides idempotently and keeps event ordering", () => {
  const legs = addMarketLeg([{ eventId: 2, yes: false }], 0, true);
  expect(legs).toEqual([
    { eventId: 0, yes: true },
    { eventId: 2, yes: false },
  ]);
  expect(addMarketLeg(legs, 0, true)).toEqual(legs);
  expect(addMarketLeg(legs, 0, false)[0]?.yes).toBe(false);
});
it("rejects a fourth event while permitting a side change", () => {
  const legs = [0, 1, 2].map((eventId) => ({ eventId, yes: true }));
  expect(() => addMarketLeg(legs, 3, true)).toThrow("three");
  expect(addMarketLeg(legs, 2, false)).toHaveLength(3);
  expect(() => addMarketLeg([], 8, true)).toThrow("Invalid");
});
