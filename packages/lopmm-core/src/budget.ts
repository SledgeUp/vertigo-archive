import { LopmmMarket } from "./market.js";
import type { OrderPreview } from "./market.js";
export interface BudgetResult {
  method: "bounded-grid-v1";
  candidateCount: number;
  evaluatedCount: number;
  continuousOptimum: false;
  preview: OrderPreview | null;
}
/** Highest affordable candidate on a documented grid. No monotonicity assumption. */
export function findAffordableTarget(
  market: LopmmMarket,
  mask: number,
  side: number,
  budgetUsdc: bigint,
  candidateCount = 128,
): BudgetResult {
  if (
    budgetUsdc < 0n ||
    !Number.isInteger(candidateCount) ||
    candidateCount < 2 ||
    candidateCount > 1024
  )
    throw new RangeError("Invalid budget/search size");
  const bounds = market.bounds(mask, side);
  const result: BudgetResult = {
    method: "bounded-grid-v1",
    candidateCount,
    evaluatedCount: 0,
    continuousOptimum: false,
    preview: null,
  };
  if (!bounds.available || budgetUsdc === 0n) return result;
  const seen = new Set<bigint>();
  for (let i = candidateCount - 1; i >= 0; i--) {
    const target =
      bounds.minimumPaidTargetWad +
      ((bounds.maximumTargetWad - bounds.minimumPaidTargetWad) * BigInt(i)) /
        BigInt(candidateCount - 1);
    if (seen.has(target)) continue;
    seen.add(target);
    result.evaluatedCount++;
    const preview = market.previewOrder(mask, side, target);
    if (
      preview.status === "priced" &&
      preview.totalPaymentUsdc > 0n &&
      preview.totalPaymentUsdc <= budgetUsdc
    ) {
      result.preview = preview;
      return result;
    }
  }
  return result;
}
