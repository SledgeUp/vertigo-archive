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
  /** 'buy' for a purchase, 'sell' when the position was sold back; null for the opening point. */
  kind: 'buy' | 'sell' | null;
  /** Premium paid for a purchase, refund received for a sale. */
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
 * Price history of every defined event on one engine, without log queries. Every position NFT
 * stores its trade (mask, side, requested target, version, time), so replaying them once in mint
 * order through the contract-identical LOPMM model rebuilds the engine's books after each trade.
 * Positions sold back carry a sale record with the state version it replaced, so sales replay in
 * the same order. Orders from the engine's gradedFromVersion on replay with the graded rule. Each event's replayed price is cross-checked against the engine's live quote; on
 * mismatch only the current price is trusted for that event.
 */
export async function readEngineHistory(
  client: PublicClient,
  engine: Address,
  options: { registry?: Address } = {},
): Promise<EventHistory[]> {
  const registry = options.registry ?? null;
  const [config, positionsAddress, graded, gradedFromVersion] = await Promise.all([
    client.readContract({ address: engine, abi: lopmmEngineAbi, functionName: 'config' }),
    client.readContract({ address: engine, abi: lopmmEngineAbi, functionName: 'positions' }),
    // Engines before the graded-targets upgrade lack these reads: proportional throughout.
    client.readContract({ address: engine, abi: lopmmEngineAbi, functionName: 'gradedTargets' }).catch(() => false),
    client.readContract({ address: engine, abi: lopmmEngineAbi, functionName: 'gradedFromVersion' }).catch(() => 0n),
  ]);
  const eventIds = Array.from({ length: config.eventCount }, (_, k) => k);
  const [infos, quotes, texts, nextId] = await Promise.all([
    Promise.all(eventIds.map((id) => client.readContract({ address: engine, abi: lopmmEngineAbi, functionName: 'eventInfo', args: [id] }))),
    Promise.all(eventIds.map((id) => client.readContract({ address: engine, abi: lopmmEngineAbi, functionName: 'quote', args: [1 << id] }))),
    Promise.all(
      eventIds.map((id) =>
        registry
          ? client.readContract({ address: registry, abi: vertigoRegistryAbi, functionName: 'eventText', args: [engine, id] }).catch(() => '')
          : Promise.resolve(''),
      ),
    ),
    client.readContract({ address: positionsAddress, abi: vertigoPositionsAbi, functionName: 'nextId' }),
  ]);
  const ids = Array.from({ length: Math.max(0, Number(nextId) - 1) }, (_, i) => BigInt(i + 1));
  const [records, sales] = await Promise.all([
    Promise.all(
      ids.map((id) => client.readContract({ address: positionsAddress, abi: vertigoPositionsAbi, functionName: 'position', args: [id] })),
    ),
    Promise.all(
      ids.map((id) =>
        client
          .readContract({ address: positionsAddress, abi: vertigoPositionsAbi, functionName: 'sales', args: [id] })
          .catch(() => [0n, 0n, 0n] as const),
      ),
    ),
  ]);

  const market = new LopmmMarket({
    engineId: engine,
    eventCount: config.eventCount,
    liquidityWad: config.liquidityWad,
    feeBps: BigInt(config.feeBps),
    probabilityFloorWad: config.floorWad,
  });
  const defined = eventIds.filter((id) => infos[id]![0].criteriaHash !== ZERO);
  const acc = new Map(defined.map((id) => [id, { points: [] as HistoryPoint[], volumeUsdc: 0n, tradeCount: 0 }]));
  let replayed = true;
  const steps = records.flatMap((p, i) => {
    const [saleVersion, soldAt, refundUsdc] = sales[i]!;
    const buy = { id: ids[i]!, p, kind: 'buy' as const, version: p.stateVersion, time: Number(p.createdAt), amount: p.premiumUsdc };
    return soldAt === 0n
      ? [buy]
      : [buy, { id: ids[i]!, p, kind: 'sell' as const, version: saleVersion, time: Number(soldAt), amount: refundUsdc }];
  });
  const ordered = steps.sort((a, b) => Number(a.version - b.version));
  for (const { id, p, kind, time, amount } of ordered) {
    try {
      // Orders priced at or after the engine's switch used the graded rule.
      market.targetRule = graded && p.stateVersion >= gradedFromVersion ? 'graded' : 'proportional';
      if (kind === 'buy') market.tradeOrder(p.mask, p.side, p.requestedWad);
      else market.applySale(p.mask, p.payoutsWad);
    } catch {
      replayed = false;
      break;
    }
    // Side bits follow the legs' event ids in ascending order, highest bit first.
    const legIds = eventIds.filter((k) => (p.mask & (1 << k)) !== 0);
    for (const [position, eventId] of legIds.entries()) {
      const a = acc.get(eventId);
      if (!a) continue;
      if (a.points.length === 0) {
        a.points.push({ time, yesWad: WAD / 2n, positionId: null, side: null, kind: null, premiumUsdc: 0n, legs: 0 });
      }
      a.points.push({
        time,
        yesWad: market.quote(1 << eventId)[1]!,
        positionId: id,
        side: (p.side >> (legIds.length - 1 - position)) & 1,
        kind,
        premiumUsdc: amount,
        legs: legIds.length,
      });
      a.volumeUsdc += amount;
      a.tradeCount++;
    }
  }
  return defined.map((eventId) => {
    const [info, state] = infos[eventId]!;
    const a = acc.get(eventId)!;
    const currentYesWad = quotes[eventId]![1] ?? WAD / 2n;
    const consistent = replayed && market.quote(1 << eventId)[1] === currentYesWad;
    return {
      engine,
      eventId,
      text: texts[eventId]!,
      closesAt: Number(info.closesAt),
      state,
      resolved: info.resolved,
      outcome: info.outcome,
      resolver: info.resolver,
      currentYesWad,
      points: consistent ? a.points : [],
      tradeCount: a.tradeCount,
      volumeUsdc: a.volumeUsdc,
      consistent,
    } satisfies EventHistory;
  });
}

/** History of a single event; see readEngineHistory. */
export async function readEventHistory(
  client: PublicClient,
  engine: Address,
  eventId: number,
  options: { registry?: Address } = {},
): Promise<EventHistory> {
  const all = await readEngineHistory(client, engine, options);
  const found = all.find((h) => h.eventId === eventId);
  if (!found) throw new Error('Event is not defined');
  return found;
}
