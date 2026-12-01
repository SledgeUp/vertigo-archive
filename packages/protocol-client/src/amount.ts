import { readLogRange } from "./log-range.js";
import { LopmmMarket, settlePayoutUsdc, subsets } from '@vertigo/lopmm-core';
import { type Address, type PublicClient } from 'viem';
import { lopmmEngineAbi, vertigoPositionsAbi, vertigoRegistryAbi } from './abi.js';
import { readPosition } from './core.js';

// ------------------------------------------------------------------ market snapshot

/**
 * Rebuilds the engine's books for one selection as a contract-identical LopmmMarket. All reads
 * are pinned to one block so books, settings and stateVersion are consistent.
 */
export async function readMarket(
  client: PublicClient,
  engine: Address,
  mask: number,
  blockNumber: bigint,
): Promise<LopmmMarket> {
  const read = <F extends 'eventCount' | 'liquidityWad' | 'feeBps' | 'floorWad' | 'stateVersion'>(functionName: F) =>
    client.readContract({ address: engine, abi: lopmmEngineAbi, functionName, blockNumber });
  const [eventCount, liquidityWad, feeBps, floorWad, stateVersion, books, graded] = await Promise.all([
    read('eventCount'),
    read('liquidityWad'),
    read('feeBps'),
    read('floorWad'),
    read('stateVersion'),
    client.readContract({ address: engine, abi: lopmmEngineAbi, functionName: 'selectedBooks', args: [mask], blockNumber }),
    // Engines before the graded-targets upgrade have no such function: proportional rule.
    client
      .readContract({ address: engine, abi: lopmmEngineAbi, functionName: 'gradedTargets', blockNumber })
      .catch(() => false),
  ]);
  // The engine returns selected books in subsets(mask) order (size, then mask).
  const order = subsets(mask, eventCount);
  if (order.length !== books.length) throw new Error('Unexpected selected-book layout');
  return LopmmMarket.fromSnapshot({
    engineId: engine,
    eventCount,
    liquidityWad,
    feeBps: BigInt(feeBps),
    probabilityFloorWad: floorWad,
    targetRule: graded ? 'graded' : 'proportional',
    version: stateVersion,
    blocks: order
      .map((subset, k) => ({ mask: subset, valuesWad: [...books[k]!] }))
      .filter((block) => block.valuesWad.some((value) => value !== 0n)),
  });
}

// ------------------------------------------------------------------ positions

export type PositionStatus = 'open' | 'claimable' | 'claimed' | 'lost' | 'sold';

const transferEvent = {
  type: 'event',
  name: 'Transfer',
  inputs: [
    { name: 'from', type: 'address', indexed: true },
    { name: 'to', type: 'address', indexed: true },
    { name: 'tokenId', type: 'uint256', indexed: true },
  ],
} as const;

/**
 * Positions currently held by `owner` (ERC-721 has no enumeration here), rebuilt from Transfer
 * logs since the deployment block and confirmed with ownerOf, plus positions `owner` sold back to
 * the engine (status 'sold', payoutUsdc = refund). Each carries its claim status and the payout
 * the engine would pay now, computed with the contract-identical Void averaging.
 */
export async function readPositionsOf(
  client: PublicClient,
  engine: Address,
  positions: Address,
  owner: Address,
  options: { fromBlock: bigint; chunk?: bigint },
) {
  const latest = await client.getBlockNumber({ cacheTime: 0 });
  const chunk = options.chunk ?? 40_000n;
  const candidates = new Set<bigint>();
  const sentToEngine = new Set<bigint>();
  for (let start = options.fromBlock; start <= latest; start += chunk) {
    // Public RPC nodes can disagree on the head by one block. Let the serving node
    // choose its own head for the final chunk; ownerOf still verifies current holdings.
    const toBlock = start + chunk - 1n >= latest ? latest : start + chunk - 1n;
    const [incoming, outgoing] = await Promise.all([
      readLogRange((fromBlock, toBlock) => client.getLogs({ address: positions, event: transferEvent, args: { to: owner }, fromBlock, toBlock: toBlock === latest ? "latest" : toBlock }), start, toBlock),
      readLogRange((fromBlock, toBlock) => client.getLogs({ address: positions, event: transferEvent, args: { from: owner }, fromBlock, toBlock: toBlock === latest ? "latest" : toBlock }), start, toBlock),
    ]);
    for (const log of [...incoming, ...outgoing]) if (log.args.tokenId !== undefined) candidates.add(log.args.tokenId);
    for (const log of outgoing) {
      if (log.args.tokenId !== undefined && log.args.to?.toLowerCase() === engine.toLowerCase()) sentToEngine.add(log.args.tokenId);
    }
  }
  const held: bigint[] = [];
  for (const id of [...candidates].sort((a, b) => (a < b ? -1 : 1))) {
    const current = await client.readContract({ address: positions, abi: vertigoPositionsAbi, functionName: 'ownerOf', args: [id] }).catch(() => null);
    if (current && current.toLowerCase() === owner.toLowerCase()) held.push(id);
    else if (current && current.toLowerCase() === engine.toLowerCase() && sentToEngine.has(id)) held.push(id);
  }
  return Promise.all(
    held.map(async (positionId) => {
      const [record, sale] = await Promise.all([
        readPosition(client, positions, positionId),
        client.readContract({ address: positions, abi: vertigoPositionsAbi, functionName: 'sales', args: [positionId] }),
      ]);
      const sold = sale[1] !== 0n;
      const infos = await Promise.all(
        record.eventIds.map((id) => client.readContract({ address: engine, abi: lopmmEngineAbi, functionName: 'eventInfo', args: [id] })),
      );
      const resolved = infos.every(([info]) => info.resolved);
      let payoutUsdc: bigint | null = null;
      if (resolved) {
        payoutUsdc = settlePayoutUsdc(
          { payoutTable: record.payoutsWad.map((payoutWad, pattern) => ({ pattern, payoutWad, payoutUsdc: 0n, netUsdc: 0n })) },
          infos.map(([info]) => info.outcome as 0 | 1 | 2),
        );
      }
      const status: PositionStatus = sold
        ? 'sold'
        : record.claimed
        ? 'claimed'
        : !resolved
          ? 'open'
          : payoutUsdc && payoutUsdc > 0n
            ? 'claimable'
            : 'lost';
      return {
        ...record,
        engine,
        legs: record.eventIds.map((eventId, i) => ({
          eventId,
          yes: ((record.side >> (record.eventIds.length - 1 - i)) & 1) === 1,
          resolved: infos[i]![0].resolved,
          outcome: infos[i]![0].resolved ? infos[i]![0].outcome : null,
          closesAt: Number(infos[i]![0].closesAt),
        })),
        status,
        payoutUsdc: record.claimed ? record.claimedUsdc : payoutUsdc,
        paidUsdc: record.premiumUsdc + record.feeUsdc,
        soldAt: sold ? Number(sale[1]) : null,
      };
    }),
  );
}

// ------------------------------------------------------------------ registry

/** Squad members, published event text and active parlay presets for one engine. */
export async function readSquadMeta(client: PublicClient, registry: Address, engine: Address) {
  const eventCount = await client.readContract({ address: engine, abi: lopmmEngineAbi, functionName: 'eventCount' });
  const [members, parlays, texts] = await Promise.all([
    client.readContract({ address: registry, abi: vertigoRegistryAbi, functionName: 'members', args: [engine] }),
    client.readContract({ address: registry, abi: vertigoRegistryAbi, functionName: 'parlaysOf', args: [engine] }),
    Promise.all(
      Array.from({ length: eventCount }, (_, id) =>
        client.readContract({ address: registry, abi: vertigoRegistryAbi, functionName: 'eventText', args: [engine, id] }),
      ),
    ),
  ]);
  return {
    members: [...members],
    eventText: Object.fromEntries(texts.map((text, id) => [id, text] as const).filter(([, text]) => text.length > 0)),
    parlays: parlays
      .map((p, index) => ({ index, mask: p.mask, side: p.side, title: p.title, active: p.active }))
      .filter((p) => p.active),
  };
}
