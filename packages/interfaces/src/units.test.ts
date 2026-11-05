import { describe, it, expect } from "vitest";
import { parseUnits, formatUnits, validateLegs } from "./index";
describe("money boundary", () => {
  it("preserves amounts larger than JS safe integers", () => {
    const text = "9007199254740993.000001";
    expect(formatUnits(parseUnits(text))).toBe(text);
  });
  it("rejects precision loss and exponent forms", () => {
    for (const x of ["1.0000001", "1e6", "-1", "NaN", "01", ""])
      expect(() => parseUnits(x)).toThrow();
  });
  it("keeps zero and negative payout net exact", () => {
    expect(formatUnits(0n)).toBe("0");
    expect(formatUnits(-405465n)).toBe("-0.405465");
  });
  it("sorts noncontiguous masks and rejects duplicates/null legs", () => {
    expect(
      validateLegs([
        { eventId: 5, yes: true },
        { eventId: 0, yes: false },
      ]).map((l) => l.eventId),
    ).toEqual([0, 5]);
    expect(() =>
      validateLegs([
        { eventId: 0, yes: true },
        { eventId: 0, yes: false },
      ]),
    ).toThrow();
    expect(() => validateLegs([null] as never)).toThrow();
  });
});
