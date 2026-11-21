import { encodeFunctionData, type Address, type Hex } from 'viem';
import { MAX_EVENTS, vertigoFactoryAbi, type TransactionRequest } from './core.js';

/**
 * Full legacy protocol client. Re-exports the venue-free ./core plus the 1inch Aqua/SwapVM and
 * Uniswap v4 trade builders and the ENS outcome helpers. Applications should import ./core.
 */
export * from './core.js';
export * from './trade.js';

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

// Amount-based quoting and router trades (1inch Aqua/SwapVM).
export * from './amount-trade.js';
// ENS outcome publication helpers (resolver v2).
export * from './ens-outcome.js';
// Uniswap v4 venue: venue switch reads and Universal Router trade builders.
export * from './uniswap.js';
export * from './sell.js';
