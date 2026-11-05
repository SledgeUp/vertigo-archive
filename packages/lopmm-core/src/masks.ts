export function eventIds(mask: number, eventCount: number): number[] {
  if (!Number.isInteger(eventCount) || eventCount < 1 || eventCount > 8)
    throw new RangeError("Support 1–8 events");
  if (!Number.isInteger(mask) || mask <= 0 || mask >= 1 << eventCount)
    throw new RangeError("Invalid engine-local event mask");
  const ids = Array.from({ length: eventCount }, (_, i) => i).filter(
    (i) => (mask & (1 << i)) !== 0,
  );
  if (ids.length > 3) throw new RangeError("Select at most three events");
  return ids;
}
export function subsets(mask: number, eventCount: number): number[] {
  eventIds(mask, eventCount);
  const result: number[] = [];
  for (let subset = mask; subset > 0; subset = (subset - 1) & mask)
    result.push(subset);
  return result.sort(
    (a, b) =>
      eventIds(a, eventCount).length - eventIds(b, eventCount).length || a - b,
  );
}
/** Lowest event ID is the most significant outcome bit. */
export function restrictPattern(
  mask: number,
  pattern: number,
  subset: number,
  eventCount: number,
): number {
  const ids = eventIds(mask, eventCount);
  if (
    !Number.isInteger(pattern) ||
    pattern < 0 ||
    pattern >= 2 ** ids.length ||
    (subset & mask) !== subset ||
    subset === 0
  )
    throw new RangeError("Invalid pattern/subset");
  let result = 0;
  for (let i = 0; i < ids.length; i++)
    if ((subset & (1 << ids[i]!)) !== 0)
      result = result * 2 + ((pattern >> (ids.length - 1 - i)) & 1);
  return result;
}
export function marginal(
  mask: number,
  target: readonly bigint[],
  subset: number,
  eventCount: number,
): bigint[] {
  if (target.length !== 2 ** eventIds(mask, eventCount).length)
    throw new RangeError("Wrong target size");
  const out = Array<bigint>(2 ** eventIds(subset, eventCount).length).fill(0n);
  for (let p = 0; p < target.length; p++) {
    const index = restrictPattern(mask, p, subset, eventCount);
    out[index] = out[index]! + target[p]!;
  }
  return out;
}
