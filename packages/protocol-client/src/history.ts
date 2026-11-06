import { LopmmMarket } from '@vertigo/lopmm-core';
import type { Address, PublicClient } from 'viem';
import { lopmmEngineAbi, vertigoPositionsAbi, vertigoRegistryAbi } from '@vertigo/protocol-client/abi';

const WAD = 10n ** 18n;
const ZERO = `0x${'00'.repeat(32)}`;

export interface HistoryPoint {
  /** Unix seconds. The first point is the market opening at the fresh-book price. */
  time: number;
  /** Yes probability after this point, WAD. */
  yesWad: bigint;
  /** Position that moved the price; null for the opening point. */
  positionId: bigint | null;
  /** 1 when the trade bought this event's Yes, 0 for No; null for the opening point. */
  side: number | null;
  premiumUsdc: bigint;
  /** Number of legs in the trade (1 to 3). */
  legs: number;
}

export interface EventHistory {
  engine: Address;
  eventId: number;
  text: string;
  closesAt: number;
  /** 0 open, 1 closed, 2 resolved. */
  state: number;
  resolved: boolean;
  outcome: number;
  resolver: Address;
  currentYesWad: bigint;
  points: HistoryPoint[];
  tradeCount: number;
  volumeUsdc: bigint;
  /** True when replaying every recorded trade reproduces the engine's live price exactly. */
  consistent: boolean;
}

/**
 * Price history of one event without log queries. Every position NFT stores its trade (mask,
 * side, requested target, version, time), so replaying them in mint order through the
 * contract-identical LOPMM model rebuilds the engine's books after each trade. The result is
 * cross-checked against the engine's live quote; on mismatch only the current price is trusted.
 */
export async function readEventHistory(
  client: PublicClient,
  engine: Address,
  eventId: number,
  options: { registry?: Address } = {},
): Promise<EventHistory> {
  const registry = options.registry ?? null;
  const [config, positionsAddress] = await Promise.all([
    client.readContract({ address: engine, abi: lopmmEngineAbi, functionName: 'config' }),
    client.readContract({ address: engine, abi: lopmmEngineAbi, functionName: 'positions' }),
  ]);
  if (eventId < 0 || eventId >= config.eventCount) throw new Error('Unknown event');
  const mask = 1 << eventId;
  const [[info, state], quote, nextId, text] = await Promise.all([
    client.readContract({ address: engine, abi: lopmmEngineAbi, functionName: 'eventInfo', args: [eventId] }),
    client.readContract({ address: engine, abi: lopmmEngineAbi, functionName: 'quote', args: [mask] }),
    client.readContract({ address: positionsAddress, abi: vertigoPositionsAbi, functionName: 'nextId' }),
    registry
      ? client
          .readContract({ address: registry, abi: vertigoRegistryAbi, functionName: 'eventText', args: [engine, eventId] })
          .catch(() => '')
      : Promise.resolve(''),
  ]);
  if (info.criteriaHash === ZERO) throw new Error('Event is not defined');
  const ids = Array.from({ length: Math.max(0, Number(nextId) - 1) }, (_, i) => BigInt(i + 1));
  const records = await Promise.all(
    ids.map((id) => client.readContract({ address: positionsAddress, abi: vertigoPositionsAbi, functionName: 'position', args: [id] })),
  );

  const market = new LopmmMarket({
    engineId: engine,
    eventCount: config.eventCount,
    liquidityWad: config.liquidityWad,
    feeBps: BigInt(config.feeBps),
    probabilityFloorWad: config.floorWad,
  });
  const currentYesWad = quote[1] ?? WAD / 2n;
  const points: HistoryPoint[] = [];
  let volumeUsdc = 0n;
  let tradeCount = 0;
  let replayed = true;
  const ordered = records.map((p, i) => ({ id: ids[i]!, p })).sort((a, b) => Number(a.p.stateVersion - b.p.stateVersion));
  for (const { id, p } of ordered) {
    try {
      market.tradeOrder(p.mask, p.side, p.requestedWad);
    } catch {
      replayed = false;
      break;
    }
    if ((p.mask & mask) === 0) continue;
    if (points.length === 0) {
      points.push({ time: Number(p.createdAt), yesWad: WAD / 2n, positionId: null, side: null, premiumUsdc: 0n, legs: 0 });
    }
    // Side bits follow the legs' event ids in ascending order, highest bit first.
    const legIds = Array.from({ length: config.eventCount }, (_, k) => k).filter((k) => (p.mask & (1 << k)) !== 0);
    const position = legIds.indexOf(eventId);
    const bit = (p.side >> (legIds.length - 1 - position)) & 1;
    points.push({
      time: Number(p.createdAt),
      yesWad: market.quote(mask)[1]!,
      positionId: id,
      side: bit,
      premiumUsdc: p.premiumUsdc,
      legs: legIds.length,
    });
    volumeUsdc += p.premiumUsdc;
    tradeCount++;
  }
  const consistent = replayed && market.quote(mask)[1] === currentYesWad;
  return {
    engine,
    eventId,
    text,
    closesAt: Number(info.closesAt),
    state,
    resolved: info.resolved,
    outcome: info.outcome,
    resolver: info.resolver,
    currentYesWad,
    points: consistent ? points : [],
    tradeCount,
    volumeUsdc,
    consistent,
  };
}
