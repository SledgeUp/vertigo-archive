import { TOKEN_SCALE } from "./fixed.js";
import type { TradePreview } from "./market.js";
/** Outcomes are ordered by ascending selected event ID: 0 No, 1 Yes, 2 Void. */
export function settlePayoutUsdc(
  position: Pick<TradePreview, "payoutTable">,
  outcomes: readonly (0 | 1 | 2)[],
): bigint {
  if (
    outcomes.length < 1 ||
    outcomes.length > 3 ||
    outcomes.some((v) => v !== 0 && v !== 1 && v !== 2) ||
    position.payoutTable.length !== 2 ** outcomes.length
  )
    throw new RangeError("Invalid position/outcome shape");
  let total = 0n;
  let count = 0n;
  for (let p = 0; p < position.payoutTable.length; p++) {
    if (
      !outcomes.every(
        (value, i) =>
          value === 2 || value === ((p >> (outcomes.length - 1 - i)) & 1),
      )
    )
      continue;
    const row = position.payoutTable[p]!;
    if (row.pattern !== p || row.payoutWad < 0n)
      throw new RangeError("Invalid payout table");
    total += row.payoutWad;
    count++;
  }
  return total / (count * TOKEN_SCALE);
}
