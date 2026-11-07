import {
  WAD,
  TOKEN_SCALE,
  UINT128_MAX,
  ceilDiv,
  costWad,
  floorDiv,
  lnWad,
  softmaxWad,
  assertDistribution,
} from "./fixed.js";
import { eventIds, subsets, restrictPattern, marginal } from "./masks.js";
import {
  buildTarget,
  buildGradedTarget,
  gradedTargetBounds,
  targetBounds,
  isNoChange,
  type TargetRule,
} from "./target.js";

export interface MarketConfig {
  engineId: string;
  eventCount: number;
  liquidityWad: bigint;
  feeBps?: bigint;
  probabilityFloorWad?: bigint;
  /** Consumer order rule; "graded" pays partial matches in equal steps. Default proportional. */
  targetRule?: TargetRule;
}
export interface MarketSnapshot {
  engineId: string;
  eventCount: number;
  liquidityWad: bigint;
  feeBps: bigint;
  probabilityFloorWad: bigint;
  targetRule?: TargetRule;
  version: bigint;
  blocks: { mask: number; valuesWad: bigint[] }[];
}
export interface Subtrade {
  mask: number;
  costWad: bigint;
  deltasWad: bigint[];
}
export interface TradePreview {
  engineId: string;
  stateVersion: bigint;
  nextStateVersion: bigint;
  mask: number;
  targetWad: bigint[];
  quoteAfterWad: bigint[];
  costWad: bigint;
  premiumUsdc: bigint;
  feeUsdc: bigint;
  totalPaymentUsdc: bigint;
  subtrades: Subtrade[];
  deltasWad: bigint[];
  payoutTable: {
    pattern: number;
    payoutWad: bigint;
    payoutUsdc: bigint;
    netUsdc: bigint;
  }[];
  maximumPayoutUsdc: bigint;
  noOp: boolean;
  status: "no-op" | "dust" | "priced";
  nextSnapshot: MarketSnapshot;
}

export interface OrderPreview extends TradePreview {
  side: number;
  requestedProbabilityWad: bigint;
  effectiveProbabilityWad: bigint;
}

/** Pure in-memory simulator. It does not authorize payments or replace the contract engine. */
export class LopmmMarket {
  readonly engineId: string;
  readonly eventCount: number;
  readonly liquidityWad: bigint;
  readonly feeBps: bigint;
  readonly probabilityFloorWad: bigint;
  /** Mutable so history replay can switch rule at the engine's recorded state version. */
  targetRule: TargetRule;
  private blocks = new Map<number, bigint[]>();
  private stateVersion = 0n;
  constructor(config: MarketConfig) {
    if (
      !config.engineId ||
      !Number.isInteger(config.eventCount) ||
      config.eventCount < 1 ||
      config.eventCount > 8 ||
      config.liquidityWad < TOKEN_SCALE ||
      config.liquidityWad > UINT128_MAX / 1024n
    )
      throw new RangeError("Invalid market configuration");
    this.engineId = config.engineId;
    this.eventCount = config.eventCount;
    this.liquidityWad = config.liquidityWad;
    this.feeBps = config.feeBps ?? 0n;
    this.probabilityFloorWad = config.probabilityFloorWad ?? WAD / 50n;
    this.targetRule = config.targetRule ?? "proportional";
    if (
      this.feeBps < 0n ||
      this.feeBps > 10000n ||
      this.probabilityFloorWad <= 0n ||
      this.probabilityFloorWad * 8n >= WAD
    )
      throw new RangeError("Invalid fee/floor");
  }
  get version(): bigint {
    return this.stateVersion;
  }
  snapshot(): MarketSnapshot {
    return {
      engineId: this.engineId,
      eventCount: this.eventCount,
      liquidityWad: this.liquidityWad,
      feeBps: this.feeBps,
      probabilityFloorWad: this.probabilityFloorWad,
      targetRule: this.targetRule,
      version: this.stateVersion,
      blocks: [...this.blocks]
        .sort(([a], [b]) => a - b)
        .map(([mask, values]) => ({ mask, valuesWad: [...values] })),
    };
  }
  static fromSnapshot(snapshot: MarketSnapshot): LopmmMarket {
    const model = new LopmmMarket(snapshot);
    if (snapshot.version < 0n) throw new RangeError("Invalid version");
    model.stateVersion = snapshot.version;
    for (const block of snapshot.blocks) {
      const length = 2 ** eventIds(block.mask, model.eventCount).length;
      if (
        model.blocks.has(block.mask) ||
        block.valuesWad.length !== length ||
        block.valuesWad.some((v) => v < 0n || v > UINT128_MAX) ||
        !block.valuesWad.includes(0n)
      )
        throw new RangeError("Invalid canonical block");
      model.blocks.set(block.mask, [...block.valuesWad]);
    }
    return model;
  }
  private block(mask: number): bigint[] {
    return (
      this.blocks.get(mask) ??
      Array<bigint>(2 ** eventIds(mask, this.eventCount).length).fill(0n)
    );
  }
  private lower(mask: number): bigint[] {
    const out = Array<bigint>(2 ** eventIds(mask, this.eventCount).length).fill(
      0n,
    );
    for (const subset of subsets(mask, this.eventCount)) {
      if (subset === mask) continue;
      const values = this.block(subset);
      for (let p = 0; p < out.length; p++)
        out[p] =
          out[p]! + values[restrictPattern(mask, p, subset, this.eventCount)]!;
    }
    return out;
  }
  private aggregate(mask: number): bigint[] {
    const own = this.block(mask);
    return this.lower(mask).map((v, i) => v + own[i]!);
  }
  quote(mask: number): bigint[] {
    return softmaxWad(this.aggregate(mask), this.liquidityWad);
  }
  bounds(mask: number, side: number) {
    return (this.targetRule === "graded" ? gradedTargetBounds : targetBounds)(
      this.quote(mask),
      side,
      this.probabilityFloorWad,
    );
  }
  private finish(
    mask: number,
    target: readonly bigint[],
    steps: Subtrade[],
    next: LopmmMarket,
  ): TradePreview {
    const cost = steps.reduce((a, s) => a + s.costWad, 0n);
    const premium = ceilDiv(cost, TOKEN_SCALE);
    const fee = ceilDiv(premium * this.feeBps, 10000n);
    const noOp = steps.every((step) => step.deltasWad.every((v) => v === 0n));
    next.stateVersion = this.stateVersion + (noOp ? 0n : 1n);
    const payoutTable = Array.from({ length: target.length }, (_, pattern) => {
      const payout = steps.reduce(
        (a, step) =>
          a +
          step.deltasWad[
            restrictPattern(mask, pattern, step.mask, this.eventCount)
          ]!,
        0n,
      );
      return {
        pattern,
        payoutWad: payout,
        payoutUsdc: payout / TOKEN_SCALE,
        netUsdc: payout / TOKEN_SCALE - premium - fee,
      };
    });
    return {
      engineId: this.engineId,
      stateVersion: this.stateVersion,
      nextStateVersion: next.stateVersion,
      mask,
      targetWad: [...target],
      quoteAfterWad: next.quote(mask),
      costWad: cost,
      premiumUsdc: premium,
      feeUsdc: fee,
      totalPaymentUsdc: premium + fee,
      subtrades: steps,
      deltasWad: steps.flatMap((step) => step.deltasWad),
      payoutTable,
      maximumPayoutUsdc: ceilDiv(
        payoutTable.reduce((a, p) => (a > p.payoutWad ? a : p.payoutWad), 0n),
        TOKEN_SCALE,
      ),
      noOp,
      status: noOp
        ? "no-op"
        : cost === 0n || payoutTable.every((row) => row.payoutUsdc === 0n)
          ? "dust"
          : "priced",
      nextSnapshot: next.snapshot(),
    };
  }
  previewDistribution(mask: number, target: readonly bigint[]): TradePreview {
    if (target.length !== 2 ** eventIds(mask, this.eventCount).length)
      throw new RangeError("Wrong target length");
    assertDistribution(target, this.probabilityFloorWad);
    const next = LopmmMarket.fromSnapshot(this.snapshot());
    const steps: Subtrade[] = [];
    for (const subset of subsets(mask, this.eventCount)) {
      const t = marginal(mask, target, subset, this.eventCount);
      const low = next.lower(subset);
      const old = next.block(subset);
      const raw = t.map(
        (v, i) =>
          floorDiv(this.liquidityWad * lnWad(v), WAD) - low[i]! - old[i]!,
      );
      const minimum = raw.reduce((a, b) => (a < b ? a : b));
      const delta = raw.map((v) => v - minimum);
      if (delta.some((v) => v > UINT128_MAX))
        throw new RangeError("Purchased shares exceed uint128");
      const before = low.map((v, i) => v + old[i]!);
      const after = before.map((v, i) => v + delta[i]!);
      const cost =
        costWad(after, this.liquidityWad) - costWad(before, this.liquidityWad);
      if (cost < 0n) throw new RangeError("Negative buy-only cost");
      const updated = old.map((v, i) => v + delta[i]!);
      const offset = updated.reduce((a, b) => (a < b ? a : b));
      const canonical = updated.map((v) => v - offset);
      if (canonical.some((v) => v > UINT128_MAX))
        throw new RangeError("Pricing block exceeds supported range");
      if (canonical.some((v) => v !== 0n)) next.blocks.set(subset, canonical);
      else next.blocks.delete(subset);
      steps.push({ mask: subset, costWad: cost, deltasWad: delta });
    }
    return this.finish(mask, target, steps, next);
  }
  previewOrder(
    mask: number,
    side: number,
    targetProbabilityWad: bigint,
  ): OrderPreview {
    const quote = this.quote(mask);
    const target = (this.targetRule === "graded" ? buildGradedTarget : buildTarget)(
      quote,
      side,
      targetProbabilityWad,
      this.probabilityFloorWad,
    );
    if (isNoChange(quote[side]!, targetProbabilityWad)) {
      // The consumer requested no move. Do not reconcile inconsistent lower books for a charge.
      const steps = subsets(mask, this.eventCount).map((subset) => ({
        mask: subset,
        costWad: 0n,
        deltasWad: Array<bigint>(
          2 ** eventIds(subset, this.eventCount).length,
        ).fill(0n),
      }));
      const preview = this.finish(
        mask,
        target,
        steps,
        LopmmMarket.fromSnapshot(this.snapshot()),
      );
      return {
        ...preview,
        side,
        requestedProbabilityWad: targetProbabilityWad,
        effectiveProbabilityWad: preview.quoteAfterWad[side]!,
      };
    }
    const preview = this.previewDistribution(mask, target);
    return {
      ...preview,
      side,
      requestedProbabilityWad: targetProbabilityWad,
      effectiveProbabilityWad: preview.quoteAfterWad[side]!,
    };
  }
  tradeDistribution(mask: number, target: readonly bigint[]): TradePreview {
    const preview = this.previewDistribution(mask, target);
    this.apply(preview.nextSnapshot);
    return preview;
  }
  tradeOrder(mask: number, side: number, target: bigint): OrderPreview {
    const preview = this.previewOrder(mask, side, target);
    this.apply(preview.nextSnapshot);
    return preview;
  }
  /**
   * Applies a single-event sale to the book exactly as LopmmEngineLens.previewSell does: the
   * position's payouts leave its own block (shifted so no entry is negative), the block is
   * canonicalized and the state version advances. Returns the gross refund before fees, WAD.
   */
  applySale(mask: number, payoutsWad: readonly bigint[]): bigint {
    if (eventIds(mask, this.eventCount).length !== 1 || payoutsWad.length !== 2)
      throw new RangeError("Only single-event positions can be sold");
    const before = this.block(mask);
    let shift = 0n;
    for (let p = 0; p < 2; p++) {
      const gap = payoutsWad[p]! - before[p]!;
      if (gap > shift) shift = gap;
    }
    const after = before.map((v, p) => v + shift - payoutsWad[p]!);
    const drop =
      costWad(before, this.liquidityWad) + shift - costWad(after, this.liquidityWad);
    const offset = after[0]! < after[1]! ? after[0]! : after[1]!;
    const canonical = after.map((v) => v - offset);
    if (canonical.some((v) => v > UINT128_MAX))
      throw new RangeError("Pricing block exceeds supported range");
    if (canonical.some((v) => v !== 0n)) this.blocks.set(mask, canonical);
    else this.blocks.delete(mask);
    this.stateVersion += 1n;
    return drop;
  }
  private apply(snapshot: MarketSnapshot): void {
    const next = LopmmMarket.fromSnapshot(snapshot);
    this.blocks = next.blocks;
    this.stateVersion = next.stateVersion;
  }
}
