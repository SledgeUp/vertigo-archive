import { findAffordableTarget, type LopmmMarket, type OrderPreview } from '@vertigo/lopmm-core';
import { formatUnits, type Address, type Hex, type PublicClient } from 'viem';
import type { Leg, Quote } from '@vertigo/interfaces';
import { capacityGateAbi, lopmmEngineAbi } from './abi.js';
import { readMarket } from './amount.js';
import {
  buildApproveTransaction,
  encodeCapacityAuth,
  readEngine,
  scenarioLabel,
  selectionFromLegs,
  type CapacityAuthorization,
  type EngineSnapshot,
  type Selection,
  type TransactionRequest,
} from './core.js';
import { buildTradeTransaction } from './trade.js';

/** Legacy amount-based quoting and 1inch router trades. Not part of the venue-free ./core entry. */

const SCHEMA_VERSION = '0.1.0' satisfies Quote['schemaVersion'];
const decimal6 = (raw: bigint) => formatUnits(raw, 6);
const probability = (wad: bigint) => formatUnits(wad, 18);

// ------------------------------------------------------------------ allowance

export interface Allowance {
  personalCapUsdc: bigint;
  personalSpentUsdc: bigint;
  promotional: boolean;
  promotionalCapUsdc: bigint;
  promotionalSpentUsdc: bigint;
  /** What this human may still spend on this engine today (fee-inclusive). */
  remainingUsdc: bigint;
}

/** Remaining fee-inclusive daily allowance at the shared gate for one human on one engine. */
export async function readAllowance(
  client: PublicClient,
  gate: Address,
  engine: Address,
  humanId: Hex,
  blockNumber: bigint,
): Promise<Allowance> {
  const block = await client.getBlock({ blockNumber });
  const epoch = block.timestamp / 86_400n;
  const [pool, promotionalCapUsdc] = await Promise.all([
    client.readContract({ address: gate, abi: capacityGateAbi, functionName: 'pools', args: [engine], blockNumber }),
    client.readContract({ address: gate, abi: capacityGateAbi, functionName: 'promotionalCap', blockNumber }),
  ]);
  const [poolId, personalCapUsdc, promotional, registered] = pool;
  if (!registered) throw new Error('Engine is not registered at the capacity gate');
  const [personalSpentUsdc, promotionalSpentUsdc] = await Promise.all([
    client.readContract({ address: gate, abi: capacityGateAbi, functionName: 'poolSpent', args: [poolId, humanId, epoch], blockNumber }),
    client.readContract({ address: gate, abi: capacityGateAbi, functionName: 'promotionalSpent', args: [humanId, epoch], blockNumber }),
  ]);
  const personalLeft = personalCapUsdc > personalSpentUsdc ? personalCapUsdc - personalSpentUsdc : 0n;
  const promoLeft = promotionalCapUsdc > promotionalSpentUsdc ? promotionalCapUsdc - promotionalSpentUsdc : 0n;
  return {
    personalCapUsdc,
    personalSpentUsdc,
    promotional,
    promotionalCapUsdc,
    promotionalSpentUsdc,
    remainingUsdc: promotional && promoLeft < personalLeft ? promoLeft : personalLeft,
  };
}

// ------------------------------------------------------------------ quote by amount

/**
 * Second bounded pass between the chosen grid target and the next grid step, so the position
 * uses more of the typed amount. Every candidate is priced and checked against the budget, so
 * it can never overspend and needs no monotonicity assumption; it only returns a higher
 * affordable target than the grid's when one exists.
 */
function refineAffordable(
  market: LopmmMarket,
  selection: Selection,
  budget: bigint,
  best: OrderPreview,
  bounds: { minimumPaidTargetWad: bigint; maximumTargetWad: bigint },
  candidates: number,
  steps = 64,
): OrderPreview {
  const gridStep = (bounds.maximumTargetWad - bounds.minimumPaidTargetWad) / BigInt(candidates - 1);
  const low = best.requestedProbabilityWad;
  const high = low + gridStep > bounds.maximumTargetWad ? bounds.maximumTargetWad : low + gridStep;
  for (let i = steps; i > 0; i--) {
    const target = low + ((high - low) * BigInt(i)) / BigInt(steps);
    if (target <= low) break;
    const preview = market.previewOrder(selection.mask, selection.side, target);
    if (preview.status === 'priced' && preview.totalPaymentUsdc > 0n && preview.totalPaymentUsdc <= budget) {
      return preview;
    }
  }
  return best;
}

export interface AmountQuoteParams {
  legs: readonly Leg[];
  /** What the member typed, in raw 6-decimal collateral units. Hard cap enforced by the router. */
  amountUsdc: bigint;
  /** The member's gate human ID; when given, the budget is capped by the remaining allowance. */
  humanId?: Hex;
  /** Unix seconds; quote expiry and router deadline. */
  deadline: bigint;
  /** Size of the bounded target grid (lopmm-core bounded-grid-v1). */
  candidates?: number;
}

export type AmountQuoteResult =
  | {
      ok: true;
      quote: Quote;
      snapshot: EngineSnapshot;
      selection: Selection;
      requestedWad: bigint;
      positionId: bigint;
      stateVersion: bigint;
      /** Router maxIn: the amount the member typed. */
      maxPaymentUsdc: bigint;
      totalPaymentUsdc: bigint;
      preview: OrderPreview;
      allowance: Allowance | null;
      deadline: bigint;
    }
  | {
      ok: false;
      reason: 'AMOUNT_TOO_SMALL' | 'NO_FEASIBLE_TARGET' | 'ALLOWANCE_EXHAUSTED';
      message: string;
      allowance: Allowance | null;
    };

/**
 * Finds the largest position the typed amount buys, using the contract-identical model on the
 * engine's live books, and cross-checks the result against the engine's own previewOrder at the
 * same block. Nothing is sent; pair with a capacity voucher and buildAmountTrade.
 */
export async function quoteByAmount(
  client: PublicClient,
  engine: Address,
  params: AmountQuoteParams,
): Promise<AmountQuoteResult> {
  if (params.amountUsdc <= 0n) throw new Error('Amount must be positive');
  const selection = selectionFromLegs(params.legs);
  const blockNumber = await client.getBlockNumber({ cacheTime: 0 });
  const snapshot = await readEngine(client, engine);
  const [market, allowance] = await Promise.all([
    readMarket(client, engine, selection.mask, blockNumber),
    params.humanId ? readAllowance(client, snapshot.gate, engine, params.humanId, blockNumber) : Promise.resolve(null),
  ]);
  if (allowance && allowance.remainingUsdc === 0n) {
    return { ok: false, reason: 'ALLOWANCE_EXHAUSTED', message: 'Daily allowance for this squad is used up.', allowance };
  }
  const budget = allowance && allowance.remainingUsdc < params.amountUsdc ? allowance.remainingUsdc : params.amountUsdc;
  const bounds = market.bounds(selection.mask, selection.side);
  if (!bounds.available) {
    return { ok: false, reason: 'NO_FEASIBLE_TARGET', message: 'This selection cannot be moved further right now.', allowance };
  }
  const candidates = params.candidates ?? 128;
  const found = findAffordableTarget(market, selection.mask, selection.side, budget, candidates);
  if (!found.preview) {
    return { ok: false, reason: 'AMOUNT_TOO_SMALL', message: 'Amount is below the smallest priced position.', allowance };
  }
  const preview = refineAffordable(market, selection, budget, found.preview, bounds, candidates);

  // Safety: the engine must agree exactly with the offchain model at the same block.
  const [chain, onchainVersion, positionId] = await client.readContract({
    address: engine,
    abi: lopmmEngineAbi,
    functionName: 'previewOrder',
    args: [selection.mask, selection.side, preview.requestedProbabilityWad],
    blockNumber,
  });
  if (
    onchainVersion !== market.version ||
    chain.totalPaymentUsdc !== preview.totalPaymentUsdc ||
    chain.feeUsdc !== preview.feeUsdc ||
    chain.payoutsWad.length !== preview.payoutTable.length ||
    chain.payoutsWad.some((value, p) => value !== preview.payoutTable[p]!.payoutWad)
  ) {
    throw new Error('Engine preview disagrees with the offchain model; refusing to quote');
  }

  const legCount = selection.eventIds.length;
  const warnings: string[] = [];
  if (budget < params.amountUsdc) warnings.push(`Capped by daily allowance: ${decimal6(budget)} of ${decimal6(params.amountUsdc)}.`);
  if (preview.totalPaymentUsdc < budget) warnings.push(`Uses ${decimal6(preview.totalPaymentUsdc)} of the amount; the rest stays in your wallet.`);
  warnings.push('Partial matches can pay; see every scenario row.');
  const quote: Quote = {
    schemaVersion: SCHEMA_VERSION,
    id: `${engine.toLowerCase()}:${market.version}:${selection.mask}:${selection.side}:${preview.requestedProbabilityWad}`,
    mode: 'live',
    engineId: engine,
    engineAddress: engine,
    chainId: await client.getChainId(),
    stateVersion: market.version.toString(),
    legs: selection.eventIds.map((eventId, i) => ({ eventId, yes: ((selection.side >> (legCount - 1 - i)) & 1) === 1 })),
    mask: selection.mask,
    side: selection.side,
    currentProbability: probability(bounds.currentProbabilityWad),
    effectiveTarget: probability(preview.effectiveProbabilityWad),
    premium: decimal6(preview.premiumUsdc),
    fee: decimal6(preview.feeUsdc),
    total: decimal6(preview.totalPaymentUsdc),
    budget: decimal6(params.amountUsdc),
    expiresAt: Number(params.deadline),
    payoutTable: preview.payoutTable.map((row) => ({
      pattern: row.pattern,
      label: scenarioLabel(row.pattern, legCount),
      payout: decimal6(row.payoutUsdc),
      net: decimal6(row.netUsdc),
    })),
    warnings,
  };
  return {
    ok: true,
    quote,
    snapshot: { ...snapshot, stateVersion: market.version },
    selection,
    requestedWad: preview.requestedProbabilityWad,
    positionId,
    stateVersion: market.version,
    maxPaymentUsdc: params.amountUsdc,
    totalPaymentUsdc: preview.totalPaymentUsdc,
    preview,
    allowance,
    deadline: params.deadline,
  };
}

/**
 * Wallet transactions for an amount quote: approve the exact payment, then the router trade with
 * maxIn = the typed amount and the quote's stateVersion, so any price change reverts it.
 */
export function buildAmountTrade(
  result: Extract<AmountQuoteResult, { ok: true }>,
  authorization: CapacityAuthorization,
): { approve: TransactionRequest; trade: TransactionRequest } {
  return {
    approve: buildApproveTransaction(result.snapshot.collateral, result.snapshot.router, result.totalPaymentUsdc),
    trade: buildTradeTransaction({
      router: result.snapshot.router,
      encodedOrder: result.snapshot.encodedOrder,
      collateral: result.snapshot.collateral,
      positions: result.snapshot.positions,
      positionId: result.positionId,
      maxPaymentUsdc: result.maxPaymentUsdc,
      deadline: result.deadline,
      mask: result.selection.mask,
      side: result.selection.side,
      stateVersion: result.stateVersion,
      requestedWad: result.requestedWad,
      auth: encodeCapacityAuth(authorization),
    }),
  };
}
