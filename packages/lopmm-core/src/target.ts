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

// ------------------------------------------------------------------ graded (linear) targets
//
// Proportional targets raise only the chosen pattern and scale every other pattern equally, so
// every non-chosen outcome pays the same. The graded rule tilts the whole distribution by how
// many legs each pattern gets right: t_j ∝ q_j · w^{m_j} with t_s = p, where w >= 1 solves
// q_s·w^k = p·Σ_j q_j·w^{m_j}. LMSR payouts are ≈ b·ln(t_j/q_j), so they rise in equal steps
// with the number of correct legs. Single-event orders (k = 1) are identical to proportional.
// The integer steps below are mirrored exactly in LopmmPricing.sol (gradedTarget / gradedBounds).

export type TargetRule = "proportional" | "graded";
/** Upper bracket for the tilt factor w (WAD); a root beyond it is treated as infeasible. */
export const GRADED_MAX_TILT_WAD = 1_000_000n * WAD;
export const GRADED_TILT_ITERATIONS = 96;
export const GRADED_BOUND_ITERATIONS = 64;

const popcount = (x: number) => {
  let n = 0;
  for (let v = x; v !== 0; v &= v - 1) n++;
  return n;
};
/** Legs on which pattern j agrees with pattern s, for a k-leg selection. */
export const matchingLegs = (j: number, s: number, legs: number) =>
  legs - popcount((j ^ s) & ((1 << legs) - 1));

function powWad(w: bigint, m: number): bigint {
  let r = WAD;
  for (let i = 0; i < m; i++) r = (r * w) / WAD;
  return r;
}

/**
 * Graded target for requested probability p, or null when it is infeasible (no tilt root below
 * GRADED_MAX_TILT_WAD, a zero weight, or an entry below the floor). Never clamps.
 */
export function gradedTargetOrNull(
  reference: readonly bigint[],
  side: number,
  target: bigint,
  floor: bigint,
): bigint[] | null {
  const n = reference.length;
  const legs = Math.log2(n);
  if (!Number.isInteger(legs) || legs < 1 || side < 0 || side >= n || target <= 0n || target >= WAD) return null;
  const groups = Array<bigint>(legs + 1).fill(0n);
  reference.forEach((q, j) => {
    groups[matchingLegs(j, side, legs)]! += q;
  });
  const qs = reference[side]!;
  const high = (w: bigint) => {
    let sum = 0n;
    let power = WAD;
    for (let m = 0; m <= legs; m++) {
      sum += groups[m]! * power;
      if (m < legs) power = (power * w) / WAD;
    }
    return qs * power * WAD >= target * sum;
  };
  if (!high(GRADED_MAX_TILT_WAD)) return null;
  let lo = WAD;
  let hi = GRADED_MAX_TILT_WAD;
  for (let i = 0; i < GRADED_TILT_ITERATIONS; i++) {
    const mid = (lo + hi) / 2n;
    if (high(mid)) hi = mid;
    else lo = mid;
  }
  const raw: bigint[] = [];
  reference.forEach((q, j) => {
    if (j !== side) raw.push((q * powWad(hi, matchingLegs(j, side, legs))) / WAD);
  });
  const largest = raw.reduce((a, b) => (a > b ? a : b), 0n);
  const scale = largest / WAD + 1n;
  const weights = raw.map((x) => x / scale);
  if (weights.some((x) => x === 0n)) return null;
  const others = apportion(weights, WAD - target);
  let offset = 0;
  const result = reference.map((_, i) => (i === side ? target : others[offset++]!));
  return result.every((x) => x >= floor) ? result : null;
}

/** Graded target or a RangeError; mirrors buildTarget's no-change and minimum rules. */
export function buildGradedTarget(
  reference: readonly bigint[],
  side: number,
  target: bigint,
  floor: bigint,
): bigint[] {
  if (reference.length === 2) return buildTarget(reference, side, target, floor);
  const bounds = targetBounds(reference, side, floor);
  if (isNoChange(bounds.currentProbabilityWad, target)) return [...reference];
  if (target < bounds.minimumPaidTargetWad) throw new RangeError("Requested target is outside the feasible paid interval");
  const result = gradedTargetOrNull(reference, side, target, floor);
  if (!result) throw new RangeError("Requested target is outside the feasible paid interval");
  assertDistribution(result, floor);
  return result;
}

/**
 * Feasible paid interval under the graded rule. The minimum is the proportional minimum; the
 * maximum is the largest p whose graded target keeps every entry at or above the floor, found by
 * a fixed bisection (feasibility is an interval starting at the current probability).
 */
export function gradedTargetBounds(
  reference: readonly bigint[],
  side: number,
  floor: bigint,
): TargetBounds {
  const base = targetBounds(reference, side, floor);
  if (reference.length === 2) return base;
  const minimum = base.minimumPaidTargetWad;
  if (minimum >= WAD || !gradedTargetOrNull(reference, side, minimum, floor)) {
    return { ...base, maximumTargetWad: minimum - 1n, available: false };
  }
  let lo = minimum;
  let hi = WAD - floor * BigInt(reference.length - 1) + 1n;
  for (let i = 0; i < GRADED_BOUND_ITERATIONS && hi - lo > 1n; i++) {
    const mid = (lo + hi) / 2n;
    if (gradedTargetOrNull(reference, side, mid, floor)) lo = mid;
    else hi = mid;
  }
  return { ...base, maximumTargetWad: lo, available: true };
}
