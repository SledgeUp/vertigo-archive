/**
 * Read-only refresh of the legacy Sepolia inventory (input to D08 and the PR #46 review).
 *
 * Every state read is pinned to one block. Resolution and claim paths are checked with eth_call
 * simulations only: nothing is signed or broadcast and no key is read.
 *
 *   RPC=<keyed Sepolia RPC> pnpm --filter @vertigo/protocol-client exec tsx scripts/legacy-inventory.ts [out.json]
 *
 * For every open position it records whether a resolution path exists for each unresolved leg
 * (resolver `resolve`, engine owner `closeAndResolve`, or permissionless SquadVoteResolver
 * `finalize`) and, once resolved, whether `claim` succeeds for the current holder.
 */
import { writeFileSync } from 'node:fs';
import { erc20Abi, type Address } from 'viem';
import { settlePayoutUsdc } from '@vertigo/lopmm-core';
import {
  createEngineReadClient,
  lopmmEngineAbi,
  readPosition,
  readSquads,
  vertigoPositionsAbi,
} from '../src/core.js';
import { squadVoteResolverAbi } from '../src/voting.js';
import manifest from '../../../deployments/11155111.json' with { type: 'json' };

const rpc = process.env.RPC;
if (!rpc) throw new Error('Set RPC to a Sepolia endpoint');
const client = createEngineReadClient(rpc);
const VOID = 2;
const eq = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
const short = (e: unknown) => {
  const m = e instanceof Error ? e.message : String(e);
  return (m.match(/reverted with the following reason:\s*\n?(.*)/)?.[1] ?? m.match(/Error: ([A-Za-z]+\([^)]*\))/)?.[1] ?? m.split('\n')[0]).slice(0, 140);
};

async function simulate(account: Address, address: Address, abi: readonly unknown[], functionName: string, args: unknown[], blockNumber: bigint) {
  try {
    const { result } = await client.simulateContract({ account, address, abi: abi as never, functionName: functionName as never, args: args as never, blockNumber });
    return { ok: true as const, result: typeof result === 'bigint' ? result.toString() : result ?? null };
  } catch (e) {
    return { ok: false as const, error: short(e) };
  }
}

async function main() {
  const block = await client.getBlock({ blockTag: 'latest' });
  const blockNumber = block.number;
  const at = { blockNumber };
  const now = Number(block.timestamp);
  const voteResolver = manifest.voteResolver as Address;
  const squads = await readSquads(client, manifest.factory as Address);

  const engines = [];
  for (const [index, s] of squads.entries()) {
    const engine = s.engine as Address;
    const positions = s.positions as Address;
    const [owner, eventCount, reserved, collateral, nextId] = await Promise.all([
      client.readContract({ address: engine, abi: lopmmEngineAbi, functionName: 'owner', ...at }),
      client.readContract({ address: engine, abi: lopmmEngineAbi, functionName: 'eventCount', ...at }),
      client.readContract({ address: engine, abi: lopmmEngineAbi, functionName: 'reservedUsdc', ...at }),
      client.readContract({ address: engine, abi: lopmmEngineAbi, functionName: 'collateral', ...at }),
      client.readContract({ address: positions, abi: vertigoPositionsAbi, functionName: 'nextId', ...at }),
    ]);
    const balance = await client.readContract({ address: collateral, abi: erc20Abi, functionName: 'balanceOf', args: [engine], ...at });

    const events = await Promise.all(
      Array.from({ length: Number(eventCount) }, async (_, eventId) => {
        const [info, state] = await client.readContract({ address: engine, abi: lopmmEngineAbi, functionName: 'eventInfo', args: [eventId], ...at });
        const defined = info.criteriaHash !== '0x' + '00'.repeat(32);
        return {
          eventId,
          defined,
          closesAt: Number(info.closesAt),
          resolved: info.resolved,
          outcome: info.resolved ? (['No', 'Yes', 'Void'][info.outcome] ?? String(info.outcome)) : null,
          resolver: info.resolver as Address,
          resolverKind: eq(info.resolver, voteResolver) ? 'SquadVoteResolver' : eq(info.resolver, owner) ? 'engine owner' : 'EOA',
          state: Number(state),
          closedButUnresolved: defined && !info.resolved && Number(info.closesAt) <= now,
        };
      }),
    );

    const positionsList = [];
    for (let id = 1n; id < nextId; id++) {
      const [record, sale] = await Promise.all([
        readPosition(client, positions, id),
        client.readContract({ address: positions, abi: vertigoPositionsAbi, functionName: 'sales', args: [id], ...at }),
      ]);
      const sold = sale[1] !== 0n;
      const legs = record.eventIds.map((e) => events[e]!);
      const resolved = legs.every((l) => l.resolved);
      const payout = resolved
        ? settlePayoutUsdc(
            { payoutTable: record.payoutsWad.map((payoutWad, pattern) => ({ pattern, payoutWad, payoutUsdc: 0n, netUsdc: 0n })) },
            legs.map((l) => (l.outcome === 'Yes' ? 1 : l.outcome === 'Void' ? 2 : 0) as 0 | 1 | 2),
          )
        : null;
      const status = sold ? 'sold' : record.claimed ? 'claimed' : !resolved ? 'pending_resolution' : payout && payout > 0n ? 'claimable_winning' : 'claimable_zero_payout';
      positionsList.push({
        positionId: Number(id),
        holder: record.owner,
        legs: record.eventIds.map(Number),
        status,
        maxPayoutUsdc: record.maxPayoutUsdc.toString(),
        payoutNowUsdc: payout?.toString() ?? null,
      });
    }
    engines.push({ index, name: s.name, engine, positions, owner, eventCount: Number(eventCount), reservedUsdc: reserved.toString(), balanceUsdc: balance.toString(), nextId: Number(nextId), events, positionsList });
  }

  // ---- paths: every open position must be resolvable (per unresolved leg) and then claimable.
  const open = engines.flatMap((e) =>
    e.positionsList.filter((p) => p.status.startsWith('claimable') || p.status === 'pending_resolution').map((p) => ({ e, p })),
  );
  const resolutionChecks = new Map<string, unknown>();
  for (const { e, p } of open) {
    for (const legId of p.legs) {
      const ev = e.events[legId]!;
      const key = `${e.engine}:${legId}`;
      if (ev.resolved || resolutionChecks.has(key)) continue;
      const viaResolver =
        ev.resolverKind === 'SquadVoteResolver'
          ? await simulate('0x0000000000000000000000000000000000000001', voteResolver, squadVoteResolverAbi, 'finalize', [e.engine, legId], blockNumber)
          : await simulate(ev.resolver, e.engine, lopmmEngineAbi, 'resolve', [legId, VOID], blockNumber);
      const viaOwner = await simulate(e.owner as Address, e.engine, lopmmEngineAbi, 'closeAndResolve', [legId, VOID], blockNumber);
      resolutionChecks.set(key, {
        engine: e.engine,
        name: e.name,
        eventId: legId,
        closesAt: ev.closesAt,
        resolver: ev.resolver,
        resolverKind: ev.resolverKind,
        engineOwner: e.owner,
        viaResolver: { call: ev.resolverKind === 'SquadVoteResolver' ? 'SquadVoteResolver.finalize (anyone)' : 'engine.resolve (resolver)', ...viaResolver },
        viaOwner: { call: 'engine.closeAndResolve (owner)', ...viaOwner },
        hasPath: viaResolver.ok || viaOwner.ok,
      });
    }
  }
  const claimChecks = [];
  for (const { e, p } of open.filter(({ p }) => p.status.startsWith('claimable'))) {
    claimChecks.push({ engine: e.engine, name: e.name, positionId: p.positionId, holder: p.holder, status: p.status, ...(await simulate(p.holder as Address, e.engine, lopmmEngineAbi, 'claim', [BigInt(p.positionId)], blockNumber)) });
  }
  const resolution = [...resolutionChecks.values()] as { hasPath: boolean }[];
  const all = engines.flatMap((e) => e.positionsList);
  const count = (s: string) => all.filter((p) => p.status === s).length;
  const summary = {
    engines: engines.length,
    positionsMinted: all.length,
    open: open.length,
    claimableWinning: count('claimable_winning'),
    claimableZeroPayout: count('claimable_zero_payout'),
    pendingResolution: count('pending_resolution'),
    sold: count('sold'),
    claimed: count('claimed'),
    definedEvents: engines.flatMap((e) => e.events).filter((x) => x.defined).length,
    resolvedEvents: engines.flatMap((e) => e.events).filter((x) => x.resolved).length,
    unresolvedPastClose: engines.flatMap((e) => e.events).filter((x) => x.closedButUnresolved).length,
    unresolvedLegsBehindOpenPositions: resolution.length,
    legsWithResolutionPath: resolution.filter((r) => r.hasPath).length,
    claimSimulations: claimChecks.length,
    claimSimulationsPassed: claimChecks.filter((c) => c.ok).length,
    reservedUsdcSum: engines.reduce((a, e) => a + BigInt(e.reservedUsdc), 0n).toString(),
    openMaxPayoutUsdcSum: open.reduce((a, { p }) => a + BigInt(p.maxPayoutUsdc), 0n).toString(),
  };
  const out = {
    title: 'Legacy Vertigo Sepolia inventory refresh',
    snapshot: { chainId: 11155111, block: blockNumber.toString(), timestamp: now, utc: new Date(now * 1000).toISOString(), hash: block.hash },
    method: 'Read-only. All reads pinned to the snapshot block. Resolution and claim paths simulated with eth_call (no signature, no broadcast, no key). Void (2) is used as the simulated outcome only to prove the path exists.',
    summary,
    resolutionChecks: [...resolutionChecks.values()],
    claimChecks,
    engines,
  };
  const file = process.argv[2];
  const json = JSON.stringify(out, (_, v) => (typeof v === 'bigint' ? v.toString() : v), 2);
  if (file) writeFileSync(file, json + '\n');
  console.log(JSON.stringify({ snapshot: out.snapshot, summary }, null, 2));
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
