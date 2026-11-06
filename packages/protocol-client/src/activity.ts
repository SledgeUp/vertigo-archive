import { readLogRange } from "./log-range.js";
import { getAbiItem, type Address, type PublicClient } from 'viem';
import { lopmmEngineAbi, squadVoteResolverAbi } from './abi.js';

const tradeEvent = getAbiItem({ abi: lopmmEngineAbi, name: 'TradeExecuted' });
const claimEvent = getAbiItem({ abi: lopmmEngineAbi, name: 'Claimed' });
const resolveEvent = getAbiItem({ abi: lopmmEngineAbi, name: 'EventResolved' });

export type ActivityItem =
  | {
      kind: 'ens-import'; blockNumber: bigint; logIndex: number;
      transactionHash: `0x${string}`; eventId: number;
      payloadHash: `0x${string}`; eventNode: `0x${string}`; resolver: Address;
    }
  | {
      kind: 'trade';
      blockNumber: bigint;
      logIndex: number;
      transactionHash: `0x${string}`;
      positionId: bigint;
      trader: Address;
      mask: number;
      side: number;
      stateVersion: bigint;
      paidUsdc: bigint;
      feeUsdc: bigint;
      maxPayoutUsdc: bigint;
    }
  | {
      kind: 'claim';
      blockNumber: bigint;
      logIndex: number;
      transactionHash: `0x${string}`;
      positionId: bigint;
      owner: Address;
      amountUsdc: bigint;
    }
  | {
      kind: 'resolution';
      blockNumber: bigint;
      logIndex: number;
      transactionHash: `0x${string}`;
      eventId: number;
      outcome: number;
    };

/** Time-ordered trades, claims and resolutions for one engine (squad feed / leaderboard input). */
export async function readActivity(
  client: PublicClient,
  engine: Address,
  options: { fromBlock: bigint; toBlock?: bigint; chunk?: bigint; voteResolver?: Address },
): Promise<ActivityItem[]> {
  const latest = options.toBlock ?? await client.getBlockNumber();
  const chunk = options.chunk ?? 40_000n;
  if (chunk <= 0n || options.fromBlock < 0n) throw new Error('Invalid activity range.');
  const items: ActivityItem[] = [];
  for (let start = options.fromBlock; start <= latest; start += chunk) {
    const toBlock = start + chunk - 1n > latest ? latest : start + chunk - 1n;
    const [trades, claims, resolutions, imports] = await Promise.all([
      readLogRange((fromBlock, toBlock) => client.getLogs({ address: engine, event: tradeEvent, fromBlock, toBlock }), start, toBlock),
      readLogRange((fromBlock, toBlock) => client.getLogs({ address: engine, event: claimEvent, fromBlock, toBlock }), start, toBlock),
      readLogRange((fromBlock, toBlock) => client.getLogs({ address: engine, event: resolveEvent, fromBlock, toBlock }), start, toBlock),
      options.voteResolver ? readLogRange((fromBlock, toBlock) => client.getLogs({ address: options.voteResolver!, event: getAbiItem({ abi: squadVoteResolverAbi, name: 'ProposedFromEns' }), args: { engine }, fromBlock, toBlock }), start, toBlock) : Promise.resolve([]),
    ]);
    for (const log of imports) items.push({ kind: 'ens-import', blockNumber: log.blockNumber, logIndex: log.logIndex, transactionHash: log.transactionHash, eventId: log.args.eventId!, payloadHash: log.args.payloadHash!, eventNode: log.args.eventNode!, resolver: log.args.resolver! });
    for (const log of trades) {
      const a = log.args;
      items.push({
        kind: 'trade',
        blockNumber: log.blockNumber,
        logIndex: log.logIndex,
        transactionHash: log.transactionHash,
        positionId: a.positionId!,
        trader: a.taker!,
        mask: a.mask!,
        side: a.side!,
        stateVersion: a.stateVersion!,
        paidUsdc: a.premiumUsdc! + a.feeUsdc!,
        feeUsdc: a.feeUsdc!,
        maxPayoutUsdc: a.maxPayoutUsdc!,
      });
    }
    for (const log of claims) {
      items.push({
        kind: 'claim',
        blockNumber: log.blockNumber,
        logIndex: log.logIndex,
        transactionHash: log.transactionHash,
        positionId: log.args.positionId!,
        owner: log.args.owner!,
        amountUsdc: log.args.amountUsdc!,
      });
    }
    for (const log of resolutions) {
      items.push({
        kind: 'resolution',
        blockNumber: log.blockNumber,
        logIndex: log.logIndex,
        transactionHash: log.transactionHash,
        eventId: log.args.eventId!,
        outcome: log.args.outcome!,
      });
    }
  }
  return items.sort((a, b) =>
    a.blockNumber === b.blockNumber ? a.logIndex - b.logIndex : a.blockNumber < b.blockNumber ? -1 : 1,
  );
}

/** Volume, traders and per-wallet results from an activity feed. */
export function summarizeActivity(items: readonly ActivityItem[]) {
  const traders = new Map<string, { paidUsdc: bigint; claimedUsdc: bigint; trades: number }>();
  const ownerOf = new Map<bigint, string>();
  let volumeUsdc = 0n;
  let feesUsdc = 0n;
  let claimedUsdc = 0n;
  for (const item of items) {
    if (item.kind === 'trade') {
      const key = item.trader.toLowerCase();
      const row = traders.get(key) ?? { paidUsdc: 0n, claimedUsdc: 0n, trades: 0 };
      row.paidUsdc += item.paidUsdc;
      row.trades += 1;
      traders.set(key, row);
      ownerOf.set(item.positionId, key);
      volumeUsdc += item.paidUsdc;
      feesUsdc += item.feeUsdc;
    } else if (item.kind === 'claim') {
      claimedUsdc += item.amountUsdc;
      const key = item.owner.toLowerCase();
      const row = traders.get(key) ?? { paidUsdc: 0n, claimedUsdc: 0n, trades: 0 };
      row.claimedUsdc += item.amountUsdc;
      traders.set(key, row);
    }
  }
  const leaderboard = [...traders.entries()]
    .map(([wallet, row]) => ({ wallet, ...row, netUsdc: row.claimedUsdc - row.paidUsdc }))
    .sort((a, b) => (a.netUsdc === b.netUsdc ? 0 : a.netUsdc > b.netUsdc ? -1 : 1));
  return {
    trades: items.filter((i) => i.kind === 'trade').length,
    resolutions: items.filter((i) => i.kind === 'resolution').length,
    volumeUsdc,
    feesUsdc,
    claimedUsdc,
    traders: traders.size,
    leaderboard,
  };
}
