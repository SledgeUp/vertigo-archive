import { sepolia } from "viem/chains";
import {
  createPublicClient, fallback, http,
  encodeAbiParameters,
  encodeFunctionData,
  erc20Abi,
  type Address,
  type Hex,
  type PublicClient,
} from 'viem';
import type { CapacityVoucher, Leg } from '@vertigo/interfaces';
import { capacityGateAbi, lopmmEngineAbi, vertigoFactoryAbi, vertigoPositionsAbi } from './abi.js';

/**
 * Venue-free protocol client: engine reads, positions, claims, votes, activity and the RPC client.
 * Nothing here imports a trading venue SDK (1inch Aqua/SwapVM or Uniswap v4); those builders live
 * in trade.ts, amount-trade.ts, uniswap.ts and sell.ts and are re-exported only from ./engine.
 */

export { capacityGateAbi, lopmmEngineAbi, vertigoFactoryAbi, vertigoPositionsAbi };

export const MAX_EVENTS = 8;
export const MAX_LEGS = 3;
/** Engine-local selection. The lowest selected event ID is the most significant side bit. */
export interface Selection {
  mask: number;
  side: number;
  eventIds: number[];
}

export function selectionFromLegs(legs: readonly Leg[]): Selection {
  if (legs.length < 1 || legs.length > MAX_LEGS) throw new Error('Choose one to three events');
  const sorted = [...legs].sort((a, b) => a.eventId - b.eventId);
  let mask = 0;
  let side = 0;
  for (const leg of sorted) {
    if (!Number.isInteger(leg.eventId) || leg.eventId < 0 || leg.eventId >= MAX_EVENTS) {
      throw new Error(`Event ID out of range: ${leg.eventId}`);
    }
    if (mask & (1 << leg.eventId)) throw new Error(`Duplicate event ${leg.eventId}`);
    mask |= 1 << leg.eventId;
    side = side * 2 + (leg.yes ? 1 : 0);
  }
  return { mask, side, eventIds: sorted.map((leg) => leg.eventId) };
}

/** Y/N per leg, lowest event ID first, matching the onchain tokenURI labels. */
export function scenarioLabel(pattern: number, legCount: number): string {
  let out = '';
  for (let i = 0; i < legCount; i++) out += (pattern >> (legCount - 1 - i)) & 1 ? 'Y' : 'N';
  return out;
}

export interface CapacityAuthorization {
  voucher: CapacityVoucher;
  signature: Hex;
}

const voucherTuple = {
  type: 'tuple',
  components: [
    { name: 'poolId', type: 'bytes32' },
    { name: 'humanId', type: 'bytes32' },
    { name: 'wallet', type: 'address' },
    { name: 'tier', type: 'uint8' },
    { name: 'epoch', type: 'uint64' },
    { name: 'maxSpend', type: 'uint256' },
    { name: 'expiresAt', type: 'uint64' },
    { name: 'nonce', type: 'uint256' },
  ],
} as const;

/** abi.encode(CapacityVoucher, signature), as decoded by CapacityGate. */
export function encodeCapacityAuth({ voucher, signature }: CapacityAuthorization): Hex {
  return encodeAbiParameters(
    [voucherTuple, { type: 'bytes' }],
    [
      {
        poolId: voucher.poolId,
        humanId: voucher.humanId,
        wallet: voucher.wallet,
        tier: voucher.tier,
        epoch: BigInt(voucher.epoch),
        maxSpend: BigInt(voucher.maxSpend),
        expiresAt: BigInt(voucher.expiresAt),
        nonce: BigInt(voucher.nonce),
      },
      signature,
    ],
  );
}

export interface TransactionRequest {
  to: Address;
  data: Hex;
  value: bigint;
}

export function buildApproveTransaction(collateral: Address, router: Address, amount: bigint): TransactionRequest {
  return { to: collateral, data: encodeFunctionData({ abi: erc20Abi, functionName: 'approve', args: [router, amount] }), value: 0n };
}

export function buildClaimTransaction(engine: Address, positionId: bigint): TransactionRequest {
  return { to: engine, data: encodeFunctionData({ abi: lopmmEngineAbi, functionName: 'claim', args: [positionId] }), value: 0n };
}

// ------------------------------------------------------------------ reads

export interface EngineSnapshot {
  engine: Address;
  router: Address;
  collateral: Address;
  positions: Address;
  gate: Address;
  stateVersion: bigint;
  reservedUsdc: bigint;
  strategyHash: Hex;
  encodedOrder: Hex;
}

const orderTuple = {
  type: 'tuple',
  components: [
    { name: 'maker', type: 'address' },
    { name: 'traits', type: 'uint256' },
    { name: 'data', type: 'bytes' },
  ],
} as const;

export async function readEngine(client: PublicClient, engine: Address): Promise<EngineSnapshot> {
  const read = <F extends 'router' | 'collateral' | 'positions' | 'gate' | 'stateVersion' | 'reservedUsdc' | 'strategyHash' | 'order'>(
    functionName: F,
  ) => client.readContract({ address: engine, abi: lopmmEngineAbi, functionName });
  const [router, collateral, positions, gate, stateVersion, reservedUsdc, strategyHash, order] = await Promise.all([
    read('router'),
    read('collateral'),
    read('positions'),
    read('gate'),
    read('stateVersion'),
    read('reservedUsdc'),
    read('strategyHash'),
    read('order'),
  ]);
  return {
    engine,
    router,
    collateral,
    positions,
    gate,
    stateVersion,
    reservedUsdc,
    strategyHash,
    encodedOrder: encodeAbiParameters([orderTuple], [order]),
  };
}

export async function previewOrder(client: PublicClient, engine: Address, selection: Selection, requestedWad: bigint) {
  const [preview, stateVersion, positionId] = await client.readContract({
    address: engine,
    abi: lopmmEngineAbi,
    functionName: 'previewOrder',
    args: [selection.mask, selection.side, requestedWad],
  });
  return { preview, stateVersion, positionId };
}

/** Current joint probabilities (WAD) indexed by side pattern, plus the feasible target interval. */
export async function readQuote(client: PublicClient, engine: Address, selection: Selection) {
  const [probabilitiesWad, bounds] = await Promise.all([
    client.readContract({ address: engine, abi: lopmmEngineAbi, functionName: 'quote', args: [selection.mask] }),
    client.readContract({
      address: engine,
      abi: lopmmEngineAbi,
      functionName: 'bounds',
      args: [selection.mask, selection.side],
    }),
  ]);
  return { probabilitiesWad: [...probabilitiesWad], bounds };
}

export async function readPosition(client: PublicClient, positions: Address, positionId: bigint) {
  const [record, owner, eventIds] = await Promise.all([
    client.readContract({ address: positions, abi: vertigoPositionsAbi, functionName: 'position', args: [positionId] }),
    client.readContract({ address: positions, abi: vertigoPositionsAbi, functionName: 'ownerOf', args: [positionId] }),
    client.readContract({ address: positions, abi: vertigoPositionsAbi, functionName: 'legs', args: [positionId] }),
  ]);
  return { positionId, owner, eventIds: [...eventIds], ...record };
}

// ------------------------------------------------------------------ squads

export async function readSquads(client: PublicClient, factory: Address) {
  const count = await client.readContract({ address: factory, abi: vertigoFactoryAbi, functionName: 'squadCount' });
  return Promise.all(
    Array.from({ length: Number(count) }, (_, index) =>
      client.readContract({ address: factory, abi: vertigoFactoryAbi, functionName: 'squadAt', args: [BigInt(index)] }),
    ),
  );
}

/** API read client uses the SDK-compatible viem version pinned in this package. */
/**
 * Read client for one RPC URL or a comma-separated list. With several, requests fall back in
 * order (e.g. a keyed provider first, a public node for wide log ranges the first one refuses);
 * concurrent reads are batched into multicalls to stay under rate limits.
 */
/**
 * Public Sepolia endpoint that still serves full log history. Keyed free tiers cap eth_getLogs
 * at a few blocks and publicnode prunes logs after about a day, so position and history scans
 * from the deployment block need a node like this in the list.
 */
export const SEPOLIA_HISTORY_RPC = 'https://sepolia.gateway.tenderly.co';

/**
 * Splits a comma-separated RPC list and makes sure a history-serving node is present: inserted
 * after the first (keyed) provider, ahead of public fallbacks, unless it is already listed.
 */
export function rpcList(rpc: string): string[] {
  const urls = rpc.split(',').map((url) => url.trim()).filter(Boolean);
  if (!urls.length || urls.includes(SEPOLIA_HISTORY_RPC)) return urls;
  return [urls[0]!, SEPOLIA_HISTORY_RPC, ...urls.slice(1)];
}

export function createEngineReadClient(rpc: string): PublicClient {
  const urls = rpcList(rpc);
  const transports = urls.map((url) => http(url, { timeout: 15000 }));
  return createPublicClient({
    chain: sepolia,
    batch: { multicall: true },
    transport: transports.length > 1 ? fallback(transports) : transports[0]!,
  });
}

// Positions, market snapshot and registry readers.
export * from './amount.js';
// Subjective squad voting and engine activity feeds.
export * from './voting.js';
export * from './activity.js';
