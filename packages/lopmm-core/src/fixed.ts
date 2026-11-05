/** Internal fixed-point arithmetic. No JavaScript floating-point money. */
export const WAD = 10n ** 18n;
export const TOKEN_SCALE = 10n ** 12n;
export const UINT128_MAX = (1n << 128n) - 1n;
const PRECISION = 10n ** 36n;
const EXTRA = PRECISION / WAD;
const LN2 = 693147180559945309417232121458176568n;
export const MAX_LOG_SPREAD_WAD = 36n * WAD;

export function floorDiv(a: bigint, b: bigint): bigint {
  if (b <= 0n) throw new RangeError("Positive divisor required");
  const q = a / b;
  return a < 0n && a % b !== 0n ? q - 1n : q;
}
export function ceilDiv(a: bigint, b: bigint): bigint {
  if (a < 0n || b <= 0n)
    throw new RangeError("Nonnegative numerator and positive divisor required");
  return (a + b - 1n) / b;
}
export function parseUnits(value: string, decimals = 18): bigint {
  if (!Number.isInteger(decimals) || decimals < 0 || decimals > 36)
    throw new RangeError("Invalid precision");
  if (!/^-?(?:0|[1-9]\d*)(?:\.\d+)?$/.test(value))
    throw new RangeError("Canonical decimal string required");
  const negative = value.startsWith("-");
  const [whole = "0", fraction = ""] = (
    negative ? value.slice(1) : value
  ).split(".");
  if (fraction.length > decimals)
    throw new RangeError("Amount has excess decimals");
  const magnitude =
    BigInt(whole) * 10n ** BigInt(decimals) +
    BigInt(fraction.padEnd(decimals, "0") || "0");
  return negative ? -magnitude : magnitude;
}
export function formatUnits(value: bigint, decimals = 18): string {
  if (!Number.isInteger(decimals) || decimals < 0 || decimals > 36)
    throw new RangeError("Invalid precision");
  const sign = value < 0n ? "-" : "";
  const magnitude = value < 0n ? -value : value;
  const scale = 10n ** BigInt(decimals);
  const fraction = (magnitude % scale)
    .toString()
    .padStart(decimals, "0")
    .replace(/0+$/, "");
  return `${sign}${magnitude / scale}${fraction ? `.${fraction}` : ""}`;
}
export function lnWad(value: bigint): bigint {
  if (value <= 0n) throw new RangeError("Logarithm requires a positive value");
  let x = value * EXTRA;
  let power = 0n;
  while (x < PRECISION) {
    x *= 2n;
    power--;
  }
  while (x >= 2n * PRECISION) {
    x /= 2n;
    power++;
  }
  const z = ((x - PRECISION) * PRECISION) / (x + PRECISION);
  const zSquared = (z * z) / PRECISION;
  let term = z;
  let sum = z;
  for (let denominator = 3n; term !== 0n; denominator += 2n) {
    term = (term * zSquared) / PRECISION;
    sum += term / denominator;
  }
  return floorDiv(2n * sum + power * LN2, EXTRA);
}
export function expWad(value: bigint): bigint {
  if (value < -MAX_LOG_SPREAD_WAD || value > MAX_LOG_SPREAD_WAD)
    throw new RangeError("Exponential outside supported spread");
  const input = value * EXTRA;
  const power = floorDiv(input, LN2);
  const remainder = input - power * LN2;
  let term = PRECISION;
  let sum = term;
  for (let n = 1n; term !== 0n; n++) {
    term = (term * remainder) / (PRECISION * n);
    sum += term;
  }
  const scaled = power >= 0n ? sum * (1n << power) : sum / (1n << -power);
  return scaled / EXTRA;
}

/** Largest-remainder allocation, deterministic ties by original pattern index. */
export function apportion(weights: readonly bigint[], total: bigint): bigint[] {
  if (weights.length === 0 || weights.some((x) => x <= 0n) || total < 0n)
    throw new RangeError("Positive weights required");
  const sum = weights.reduce((a, b) => a + b, 0n);
  const parts = weights.map((x) => (x * total) / sum);
  const remainders = weights.map((x, i) => ({ i, r: (x * total) % sum }));
  remainders.sort((a, b) => (a.r === b.r ? a.i - b.i : a.r > b.r ? -1 : 1));
  const remaining = total - parts.reduce((a, b) => a + b, 0n);
  for (let i = 0; BigInt(i) < remaining; i++) {
    const index = remainders[i]!.i;
    parts[index] = parts[index]! + 1n;
  }
  return parts;
}
export function assertDistribution(
  values: readonly bigint[],
  floor = 1n,
): void {
  if (
    values.some((x) => x < floor) ||
    values.reduce((a, b) => a + b, 0n) !== WAD
  )
    throw new RangeError(
      "Target must be positive, normalized exactly and meet its floor",
    );
}
function weightsFor(q: readonly bigint[], liquidity: bigint): bigint[] {
  if (liquidity <= 0n || q.length === 0)
    throw new RangeError("Invalid LMSR input");
  const maximum = q.reduce((a, b) => (a > b ? a : b));
  const minimum = q.reduce((a, b) => (a < b ? a : b));
  if ((maximum - minimum) * WAD > MAX_LOG_SPREAD_WAD * liquidity)
    throw new RangeError("Aggregate price spread exceeds numeric domain");
  return q.map((x) => expWad(floorDiv((x - maximum) * WAD, liquidity)));
}
export function softmaxWad(q: readonly bigint[], liquidity: bigint): bigint[] {
  const result = apportion(weightsFor(q, liquidity), WAD);
  assertDistribution(result);
  return result;
}
export function costWad(q: readonly bigint[], liquidity: bigint): bigint {
  const weights = weightsFor(q, liquidity);
  const maximum = q.reduce((a, b) => (a > b ? a : b));
  return (
    maximum +
    floorDiv(liquidity * lnWad(weights.reduce((a, b) => a + b, 0n)), WAD)
  );
}
