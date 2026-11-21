import { sepolia } from "viem/chains";
import { Address as SdkAddress, HexString, Order, SwapVMContract, TakerTraits } from '@1inch/swap-vm-sdk';
import {
  createPublicClient, fallback, http,
  encodeAbiParameters,
  encodeFunctionData,
  encodePacked,
  erc20Abi,
  size,
  type Address,
  type Hex,
  type PublicClient,
} from 'viem';
import type { CapacityVoucher, Leg } from '@vertigo/interfaces';
import { capacityGateAbi, lopmmEngineAbi, vertigoFactoryAbi, vertigoPositionsAbi } from './abi.js';

export { capacityGateAbi, lopmmEngineAbi, vertigoFactoryAbi, vertigoPositionsAbi };

export const MAX_EVENTS = 8;
export const MAX_LEGS = 3;
const UINT40 = 2n ** 40n;
const UINT64 = 2n ** 64n;
const WAD = 10n ** 18n;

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

export interface TransactionRequest {
  to: Address;
  data: Hex;
  value: bigint;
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

// ------------------------------------------------------------------ squads

export interface SquadEventSpec {
  eventId: number;
  /** keccak256 of the frozen question/criteria text. */
  criteriaHash: Hex;
  /** Unix seconds; trading closes and resolution may start. */
  closesAt: bigint;
  /** The only address allowed to resolve this event. */
  resolver: Address;
}

export interface CreateSquadParams {
  name: string;
  /** ENS namehash B links to this engine; zero hash if not yet named. */
  ensNode: Hex;
  eventCount: number;
  liquidityWad: bigint;
  feeBps: number;
  floorWad: bigint;
  events: readonly SquadEventSpec[];
  /** Raw collateral moved from the creator into the new engine. */
  funding: bigint;
}

/**
 * Wallet transaction creating a privately funded squad engine. The creator becomes its admin and
 * must first approve `funding` of collateral to the factory (see buildApproveTransaction).
 */
export function buildCreateSquadTransaction(factory: Address, params: CreateSquadParams): TransactionRequest {
  if (params.funding <= 0n) throw new Error('Funding must be positive');
  if (params.name.length === 0 || new TextEncoder().encode(params.name).length > 64) {
    throw new Error('Name must be 1-64 bytes');
  }
  if (!Number.isInteger(params.eventCount) || params.eventCount < 1 || params.eventCount > MAX_EVENTS) {
    throw new Error('Event count must be 1-8');
  }
  const ids = new Set<number>();
  for (const event of params.events) {
    if (!Number.isInteger(event.eventId) || event.eventId < 0 || event.eventId >= params.eventCount || ids.has(event.eventId)) {
      throw new Error(`Invalid event ID ${event.eventId}`);
    }
    ids.add(event.eventId);
  }
  return {
    to: factory,
    data: encodeFunctionData({
      abi: vertigoFactoryAbi,
      functionName: 'createSquad',
      args: [
        {
          name: params.name,
          ensNode: params.ensNode,
          config: {
            eventCount: params.eventCount,
            liquidityWad: params.liquidityWad,
            feeBps: params.feeBps,
            floorWad: params.floorWad,
          },
          events: params.events.map((event) => ({ ...event })),
          funding: params.funding,
        },
      ],
    }),
    value: 0n,
  };
}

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

// Amount-based quoting, positions and registry readers.
export * from './amount.js';
// Subjective squad voting and engine activity feeds.
export * from './voting.js';
export * from './activity.js';
// Uniswap v4 venue: venue switch reads and Universal Router trade builders.
export * from './uniswap.js';
export * from './sell.js';
