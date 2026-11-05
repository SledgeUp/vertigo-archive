import { WAD, apportion, assertDistribution, ceilDiv } from "./fixed.js";

/** At most one allocation quantum per pattern; below any six-decimal token boundary. */
export const NO_CHANGE_TOLERANCE_WAD = 8n;
export function isNoChange(current: bigint, requested: bigint): boolean {
  return (
    requested > 0n &&
    requested < WAD &&
    (current > requested ? current - requested : requested - current) <=
      NO_CHANGE_TOLERANCE_WAD
  );
}
export interface TargetBounds {
  currentProbabilityWad: bigint;
  minimumPaidTargetWad: bigint;
  maximumTargetWad: bigint;
  available: boolean;
}
export function targetBounds(
  reference: readonly bigint[],
  side: number,
  floor: bigint,
): TargetBounds {
  assertDistribution(reference);
  if (
    !Number.isInteger(side) ||
    side < 0 ||
    side >= reference.length ||
    reference.length < 2 ||
    floor <= 0n ||
    floor * BigInt(reference.length) >= WAD
  )
    throw new RangeError("Invalid target configuration");
  const current = reference[side]!;
  const rest = WAD - current;
  const leastOther = reference
    .filter((_, i) => i !== side)
    .reduce((a, b) => (a < b ? a : b));
  const maximum = WAD - ceilDiv(floor * rest, leastOther);
  const minimum =
    current + NO_CHANGE_TOLERANCE_WAD + 1n > floor
      ? current + NO_CHANGE_TOLERANCE_WAD + 1n
      : floor;
  return {
    currentProbabilityWad: current,
    minimumPaidTargetWad: minimum,
    maximumTargetWad: maximum,
    available: maximum >= minimum,
  };
}
/** Reject infeasible orders; never clamp or silently change the selected probability. */
export function buildTarget(
  reference: readonly bigint[],
  side: number,
  target: bigint,
  floor: bigint,
): bigint[] {
  const bounds = targetBounds(reference, side, floor);
  if (isNoChange(bounds.currentProbabilityWad, target)) return [...reference];
  if (
    !bounds.available ||
    target < bounds.minimumPaidTargetWad ||
    target > bounds.maximumTargetWad
  )
    throw new RangeError(
      "Requested target is outside the feasible paid interval",
    );
  const others = apportion(
    reference.filter((_, i) => i !== side),
    WAD - target,
  );
  let offset = 0;
  const result = reference.map((_, i) =>
    i === side ? target : others[offset++]!,
  );
  assertDistribution(result, floor);
  return result;
}
