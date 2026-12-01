import { Address as SdkAddress, HexString, Order, SwapVMContract, TakerTraits } from '@1inch/swap-vm-sdk';
import { encodePacked, size, type Address, type Hex, type PublicClient } from 'viem';
import type { Leg } from '@vertigo/interfaces';
import {
  MAX_EVENTS,
  MAX_LEGS,
  encodeCapacityAuth,
  previewOrder,
  readEngine,
  selectionFromLegs,
  type CapacityAuthorization,
  type EngineSnapshot,
  type Selection,
  type TransactionRequest,
} from './core.js';

/** Legacy 1inch Aqua/SwapVM trade builders. Not part of the venue-free ./core entry. */

const UINT40 = 2n ** 40n;
const UINT64 = 2n ** 64n;
const WAD = 10n ** 18n;

export interface TradeArgs {
  mask: number;
  side: number;
  stateVersion: bigint;
  requestedWad: bigint;
  auth: Hex;
}

/** Packed Extruction taker data: mask | side | stateVersion | requestedWad | authLength | auth. */
export function encodeTradeArgs(args: TradeArgs): Hex {
  if (!Number.isInteger(args.mask) || args.mask <= 0 || args.mask >= 1 << MAX_EVENTS) {
    throw new Error('Invalid mask');
  }
  const legs = args.mask.toString(2).replaceAll('0', '').length;
  if (legs > MAX_LEGS || !Number.isInteger(args.side) || args.side < 0 || args.side >= 1 << legs) {
    throw new Error('Invalid side for mask');
  }
  if (args.stateVersion < 0n || args.stateVersion >= UINT64) throw new Error('Invalid state version');
  if (args.requestedWad <= 0n || args.requestedWad >= WAD) throw new Error('Requested probability must be in (0, 1)');
  const authLength = size(args.auth);
  if (authLength >= 2 ** 16) throw new Error('Authorization too long');
  return encodePacked(
    ['uint16', 'uint8', 'uint64', 'uint256', 'uint16', 'bytes'],
    [args.mask, args.side, args.stateVersion, args.requestedWad, authLength, args.auth],
  );
}

export interface TradeRequest extends TradeArgs {
  router: Address;
  /** abi.encode(engine.order()). */
  encodedOrder: Hex;
  collateral: Address;
  positions: Address;
  /** Exact-out amount: the position ID the engine will mint. */
  positionId: bigint;
  /** Fee-inclusive maximum payment in raw collateral units (router maxIn threshold). */
  maxPaymentUsdc: bigint;
  /** Unix seconds; enforced by the router. */
  deadline: bigint;
}

// =================================================================================================
// ★ 1INCH TOUCHPOINT 6/6 · CLIENT: BUY THROUGH THE OFFICIAL @1inch/swap-vm-sdk
//   Standard SwapVMContract.swap on the stock AquaSwapVMRouter, nothing custom on the 1inch side:
//   exact-out, tokenIn = vTEST, tokenOut = positions, amount = the NFT ID the engine will mint.
//   threshold = max fee-inclusive payment; instructionsArgs arrives in extruction() as takerData.
//   (The sell twin is buildAquaSell in sell.ts: exact-in, amount = position ID, min refund.)
// =================================================================================================
function swapArgs(request: TradeRequest) {
  if (request.positionId <= 0n) throw new Error('Position ID must be positive');
  if (request.maxPaymentUsdc <= 0n) throw new Error('Maximum payment must be positive');
  if (request.deadline <= 0n || request.deadline >= UINT40) throw new Error('Nonzero uint40 deadline required');
  const order = Order.decode(new HexString(request.encodedOrder));
  if (!order.traits.useAquaInsteadOfSignature) throw new Error('Aqua-mode order required');
  return {
    order,
    tokenIn: new SdkAddress(request.collateral),
    tokenOut: new SdkAddress(request.positions),
    amount: request.positionId,
    takerTraits: TakerTraits.new({
      exactIn: false,
      firstTransferFromTaker: true,
      useTransferFromAndAquaPush: true,
      threshold: request.maxPaymentUsdc,
      deadline: request.deadline,
      instructionsArgs: new HexString(encodeTradeArgs(request)),
    }),
  };
}

/** Wallet transaction for one LOPMM trade on the stock AquaSwapVMRouter. */
export function buildTradeTransaction(request: TradeRequest): TransactionRequest {
  const call = new SwapVMContract(new SdkAddress(request.router)).swap(swapArgs(request));
  return { to: call.to.toString() as Address, data: call.data.toString() as Hex, value: call.value };
}

/** eth_call payload for router.quote with the same arguments; must be sent from the trader. */
export function buildQuoteCall(request: TradeRequest): { to: Address; data: Hex } {
  return {
    to: request.router,
    data: SwapVMContract.encodeQuoteCallData(swapArgs(request)).toString() as Hex,
  };
}

export interface PreparedTrade {
  snapshot: EngineSnapshot;
  selection: Selection;
  preview: Awaited<ReturnType<typeof previewOrder>>['preview'];
  positionId: bigint;
  transaction: TransactionRequest;
  quote: { to: Address; data: Hex };
}

/**
 * Reads authoritative state and builds the trade bound to it: exact state version, expected
 * position ID and the fee-inclusive payment as the router cap. Any intervening trade reverts it.
 */
export async function prepareTrade(
  client: PublicClient,
  engine: Address,
  params: { legs: readonly Leg[]; requestedWad: bigint; authorization: CapacityAuthorization; deadline: bigint },
): Promise<PreparedTrade> {
  const snapshot = await readEngine(client, engine);
  const selection = selectionFromLegs(params.legs);
  const { preview, stateVersion, positionId } = await previewOrder(client, engine, selection, params.requestedWad);
  if (preview.status !== 2) throw new Error(preview.status === 0 ? 'Order would not change the price' : 'Order is below the payable minimum');
  const request: TradeRequest = {
    router: snapshot.router,
    encodedOrder: snapshot.encodedOrder,
    collateral: snapshot.collateral,
    positions: snapshot.positions,
    positionId,
    maxPaymentUsdc: preview.totalPaymentUsdc,
    deadline: params.deadline,
    mask: selection.mask,
    side: selection.side,
    stateVersion,
    requestedWad: params.requestedWad,
    auth: encodeCapacityAuth(params.authorization),
  };
  return {
    snapshot: { ...snapshot, stateVersion },
    selection,
    preview,
    positionId,
    transaction: buildTradeTransaction(request),
    quote: buildQuoteCall(request),
  };
}
