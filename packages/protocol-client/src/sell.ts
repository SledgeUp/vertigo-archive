import { Address as SdkAddress, HexString, Order, SwapVMContract, TakerTraits } from '@1inch/swap-vm-sdk';
import {
  encodeAbiParameters,
  encodeFunctionData,
  encodePacked,
  parseAbi,
  type Address,
  type Hex,
  type PublicClient,
} from 'viem';
import { lopmmEngineAbi, lopmmEngineLensAbi, vertigoPositionsAbi } from './abi.js';
import type { TransactionRequest } from './engine.js';
import { UNISWAP_SEPOLIA, V4_SWAP, type PoolKey } from './uniswap.js';

/**
 * Selling a position back to its engine before resolution. Only single-event positions can be
 * sold (their purchase is exactly one own-book delta, so the sale is the LMSR inverse); a sale
 * pays the cost-function drop less the fee, releases the position's reserve and marks it sold.
 */

export const ACTION_SWAP_EXACT_OUT_SINGLE = 0x08;
export const ACTION_TAKE_ALL = 0x0f;
const UINT40 = 2n ** 40n;

export type SellQuote =
  | {
      ok: true;
      positionId: bigint;
      eventId: number;
      side: number;
      refundUsdc: bigint;
      feeUsdc: bigint;
      stateVersion: bigint;
      paidUsdc: bigint;
    }
  | { ok: false; positionId: bigint; reason: string };

/** Refund for selling `positionId` now, bound to the engine's current state version. */
export async function quoteSell(client: PublicClient, engine: Address, positionId: bigint): Promise<SellQuote> {
  const [positions, lens, config, stateVersion] = await Promise.all([
    client.readContract({ address: engine, abi: lopmmEngineAbi, functionName: 'positions' }),
    client.readContract({ address: engine, abi: lopmmEngineAbi, functionName: 'lens' }),
    client.readContract({ address: engine, abi: lopmmEngineAbi, functionName: 'config' }),
    client.readContract({ address: engine, abi: lopmmEngineAbi, functionName: 'stateVersion' }),
  ]);
  const record = await client.readContract({
    address: positions,
    abi: vertigoPositionsAbi,
    functionName: 'position',
    args: [positionId],
  });
  if (record.claimed) return { ok: false, positionId, reason: 'Already sold or claimed' };
  if ((record.mask & (record.mask - 1)) !== 0) {
    return { ok: false, positionId, reason: 'Multi-event positions are held to resolution' };
  }
  const eventId = Math.log2(record.mask);
  const [[info, state], books] = await Promise.all([
    client.readContract({ address: engine, abi: lopmmEngineAbi, functionName: 'eventInfo', args: [eventId] }),
    client.readContract({ address: engine, abi: lopmmEngineAbi, functionName: 'selectedBooks', args: [record.mask] }),
  ]);
  if (state !== 0 || info.resolved) return { ok: false, positionId, reason: 'Trading on this event has closed' };
  try {
    const [refundUsdc, feeUsdc] = await client.readContract({
      address: lens,
      abi: lopmmEngineLensAbi,
      functionName: 'previewSell',
      args: [config, [...books[0]!], [...record.payoutsWad]],
    });
    return {
      ok: true,
      positionId,
      eventId,
      side: record.side,
      refundUsdc,
      feeUsdc,
      stateVersion,
      paidUsdc: record.premiumUsdc + record.feeUsdc,
    };
  } catch {
    return { ok: false, positionId, reason: 'This position is too small to sell at the current price' };
  }
}

export interface SellTransactions {
  /** Single-token NFT approval to the contract that moves the position. */
  approve: TransactionRequest;
  trade: TransactionRequest;
}

/**
 * 1inch Aqua sell: an exact-in swap of the position (amount = its ID) for collateral on the
 * engine's shipped strategy. The router pulls the NFT and pushes it to the engine through Aqua;
 * Aqua pulls the refund. Reverts if the state version moved or the refund is below the quote.
 */
// ★ 1INCH TOUCHPOINT 6/6 (sell) · exact-in swap of the position NFT (amount = its ID) for vTEST;
// threshold = minimum refund; instructionsArgs = the quoted stateVersion (touchpoint 3a).
export function buildAquaSell(params: {
  router: Address;
  /** abi.encode(engine.order()). */
  encodedOrder: Hex;
  positions: Address;
  collateral: Address;
  positionId: bigint;
  stateVersion: bigint;
  minRefundUsdc: bigint;
  deadline: bigint;
}): SellTransactions {
  if (params.positionId <= 0n || params.minRefundUsdc <= 0n) throw new Error('Invalid sale');
  if (params.deadline <= 0n || params.deadline >= UINT40) throw new Error('Nonzero uint40 deadline required');
  const order = Order.decode(new HexString(params.encodedOrder));
  const call = new SwapVMContract(new SdkAddress(params.router)).swap({
    order,
    tokenIn: new SdkAddress(params.positions),
    tokenOut: new SdkAddress(params.collateral),
    amount: params.positionId,
    takerTraits: TakerTraits.new({
      exactIn: true,
      firstTransferFromTaker: true,
      useTransferFromAndAquaPush: true,
      threshold: params.minRefundUsdc,
      deadline: params.deadline,
      instructionsArgs: new HexString(encodePacked(['uint64'], [params.stateVersion])),
    }),
  });
  return {
    approve: approvePosition(params.positions, params.router, params.positionId),
    trade: { to: call.to.toString() as Address, data: call.data.toString() as Hex, value: call.value },
  };
}

const poolKeyComponents = [
  { name: 'currency0', type: 'address' },
  { name: 'currency1', type: 'address' },
  { name: 'fee', type: 'uint24' },
  { name: 'tickSpacing', type: 'int24' },
  { name: 'hooks', type: 'address' },
] as const;

const universalRouterAbi = parseAbi([
  'function execute(bytes commands, bytes[] inputs, uint256 deadline) payable',
]);

/**
 * Uniswap v4 sell: SWAP_EXACT_OUT_SINGLE of exactly the quoted refund in collateral, zero input,
 * then TAKE_ALL. hookData is the position ID; the engine takes the NFT from the seller (approved
 * first) and pays the refund into the PoolManager. Reverts if the refund changed.
 */
export function buildUniswapSell(params: {
  engine: Address;
  positions: Address;
  collateral: Address;
  poolKey: PoolKey;
  positionId: bigint;
  refundUsdc: bigint;
  deadline: bigint;
  universalRouter?: Address;
}): SellTransactions {
  if (params.positionId <= 0n || params.refundUsdc <= 0n || params.refundUsdc >= 2n ** 127n) {
    throw new Error('Invalid sale');
  }
  const p = params.positions.toLowerCase();
  if (params.poolKey.currency0.toLowerCase() !== p && params.poolKey.currency1.toLowerCase() !== p) {
    throw new Error('Pool does not trade this position token');
  }
  const zeroForOne = params.poolKey.currency0.toLowerCase() === p;
  const actions = encodePacked(['uint8', 'uint8'], [ACTION_SWAP_EXACT_OUT_SINGLE, ACTION_TAKE_ALL]);
  const swap = encodeAbiParameters(
    [
      {
        type: 'tuple',
        components: [
          { name: 'poolKey', type: 'tuple', components: poolKeyComponents },
          { name: 'zeroForOne', type: 'bool' },
          { name: 'amountOut', type: 'uint128' },
          { name: 'amountInMaximum', type: 'uint128' },
          { name: 'hookData', type: 'bytes' },
        ],
      },
    ],
    [
      {
        poolKey: params.poolKey,
        zeroForOne,
        amountOut: params.refundUsdc,
        amountInMaximum: 0n,
        hookData: encodeAbiParameters([{ type: 'uint256' }], [params.positionId]),
      },
    ],
  );
  const take = encodeAbiParameters([{ type: 'address' }, { type: 'uint256' }], [params.collateral, params.refundUsdc]);
  const input = encodeAbiParameters([{ type: 'bytes' }, { type: 'bytes[]' }], [actions, [swap, take]]);
  return {
    approve: approvePosition(params.positions, params.engine, params.positionId),
    trade: {
      to: params.universalRouter ?? UNISWAP_SEPOLIA.universalRouter,
      data: encodeFunctionData({
        abi: universalRouterAbi,
        functionName: 'execute',
        args: [encodePacked(['uint8'], [V4_SWAP]), [input], params.deadline],
      }),
      value: 0n,
    },
  };
}

function approvePosition(positions: Address, spender: Address, positionId: bigint): TransactionRequest {
  return {
    to: positions,
    data: encodeFunctionData({ abi: vertigoPositionsAbi, functionName: 'approve', args: [spender, positionId] }),
    value: 0n,
  };
}

/** Sale record for a position, or null if it was never sold. */
export async function readSale(client: PublicClient, positions: Address, positionId: bigint) {
  const [stateVersion, soldAt, refundUsdc] = await client.readContract({
    address: positions,
    abi: vertigoPositionsAbi,
    functionName: 'sales',
    args: [positionId],
  });
  return soldAt === 0n ? null : { stateVersion, soldAt: Number(soldAt), refundUsdc };
}
