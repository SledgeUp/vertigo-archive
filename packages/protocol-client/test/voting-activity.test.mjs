import { test } from 'node:test';
import assert from 'node:assert/strict';
import { decodeFunctionData } from 'viem';
import { readActivity, readVote, canVote, summarizeActivity, squadVoteResolverAbi, voteTransactions } from '../dist/engine.js';

const RESOLVER = '0x9100000000000000000000000000000000000009';
const ENGINE = '0x5000000000000000000000000000000000000005';
const A = '0x000000000000000000000000000000000000000A';
const B = '0x000000000000000000000000000000000000000B';

test('vote transaction builders encode the resolver calls', () => {
  const cases = [
    [voteTransactions.open(RESOLVER, ENGINE, 2, A), 'openVote', [ENGINE, 2, A]],
    [voteTransactions.propose(RESOLVER, ENGINE, 2, 1, 'ipfs://x'), 'propose', [ENGINE, 2, 1, 'ipfs://x']],
    [voteTransactions.challenge(RESOLVER, ENGINE, 2, 'ran over'), 'challenge', [ENGINE, 2, 'ran over']],
    [voteTransactions.vote(RESOLVER, ENGINE, 2, 2), 'vote', [ENGINE, 2, 2]],
    [voteTransactions.finalize(RESOLVER, ENGINE, 2), 'finalize', [ENGINE, 2]],
  ];
  for (const [tx, name, args] of cases) {
    assert.equal(tx.to, RESOLVER);
    const decoded = decodeFunctionData({ abi: squadVoteResolverAbi, data: tx.data });
    assert.equal(decoded.functionName, name);
    assert.deepEqual(decoded.args, args);
  }
});

test('readVote derives phase, deadlines, majority and finalizable outcome', async () => {
  const client = {
    readContract: async ({ functionName }) =>
      ({
        voteOf: {
          phase: 3, proposer: A, closesAt: 1000n, proposedAt: 1100n, challengedAt: 1150n, proposal: 1, outcome: 0,
          challenger: B, electorateSize: 3, tally: [2, 0, 0], evidence: 'ipfs://pitch', challengeReason: 'ran over',
        },
        electorate: [A, B, ENGINE],
        finalizable: [true, 0],
        PROPOSAL_WINDOW: 600n,
        CHALLENGE_WINDOW: 120n,
        VOTE_WINDOW: 300n,
        keyOf: '0x' + '12'.repeat(32),
        isElector: true,
        hasVoted: false,
      })[functionName],
  };
  const v = await readVote(client, RESOLVER, ENGINE, 2);
  assert.equal(v.phase, 'challenged');
  assert.equal(v.proposeBy, 1600);
  assert.equal(v.challengeBy, 1220);
  assert.equal(v.voteBy, 1450);
  assert.equal(v.majority, 2);
  assert.deepEqual(v.tally, { no: 2, yes: 0, void: 0 });
  assert.equal(v.finalizableOutcome, 0);
  assert.equal(v.outcome, null);
  assert.equal(v.challenger, B);
  assert.deepEqual(await canVote(client, RESOLVER, ENGINE, 2, A), { elector: true, voted: false });
});

test('readActivity orders trades, claims and resolutions; summarizeActivity builds a leaderboard', async () => {
  const logs = {
    TradeExecuted: [
      { blockNumber: 10n, logIndex: 3, transactionHash: '0x01', args: { positionId: 1n, taker: A, mask: 1, side: 1, stateVersion: 0n, premiumUsdc: 4_000_000n, feeUsdc: 12_000n, maxPayoutUsdc: 8_000_000n } },
      { blockNumber: 12n, logIndex: 1, transactionHash: '0x02', args: { positionId: 2n, taker: B, mask: 3, side: 0, stateVersion: 1n, premiumUsdc: 2_000_000n, feeUsdc: 6_000n, maxPayoutUsdc: 5_000_000n } },
    ],
    Claimed: [{ blockNumber: 20n, logIndex: 0, transactionHash: '0x04', args: { positionId: 1n, owner: A, amountUsdc: 8_000_000n } }],
    EventResolved: [{ blockNumber: 15n, logIndex: 2, transactionHash: '0x03', args: { eventId: 0, outcome: 1 } }],
  };
  const client = {
    getBlockNumber: async () => 25n,
    getLogs: async ({ event, fromBlock, toBlock }) => logs[event.name].filter((l) => l.blockNumber >= fromBlock && l.blockNumber <= toBlock),
  };
  const items = await readActivity(client, ENGINE, { fromBlock: 0n, chunk: 7n });
  assert.deepEqual(items.map((i) => i.kind), ['trade', 'trade', 'resolution', 'claim']);
  assert.equal(items[0].paidUsdc, 4_012_000n);
  const summary = summarizeActivity(items);
  assert.equal(summary.trades, 2);
  assert.equal(summary.resolutions, 1);
  assert.equal(summary.volumeUsdc, 6_018_000n);
  assert.equal(summary.feesUsdc, 18_000n);
  assert.equal(summary.traders, 2);
  assert.equal(summary.leaderboard[0].wallet, A.toLowerCase());
  assert.equal(summary.leaderboard[0].netUsdc, 3_988_000n);
  assert.equal(summary.leaderboard[1].netUsdc, -2_006_000n);
});
test('activity respects an explicit upper block and scopes ENS imports to the engine', async () => {
  const calls = [];
  const client = {
    getBlockNumber: async () => { throw Error('Explicit range must be respected'); },
    getLogs: async r => {
      calls.push(r);
      return r.event.name === 'ProposedFromEns' ? [{ blockNumber: 12n, logIndex: 4, transactionHash: '0x01', args: { eventId: 3, payloadHash: '0x02', eventNode: '0x03', resolver: A } }] : [];
    },
  };
  const items = await readActivity(client, ENGINE, { fromBlock: 10n, toBlock: 15n, voteResolver: B });
  assert.equal(items[0].kind, 'ens-import');
  const imported = calls.find(c => c.event.name === 'ProposedFromEns');
  assert.equal(imported.address, B);
  assert.deepEqual(imported.args, { engine: ENGINE });
  assert(calls.every(c => c.fromBlock === 10n && c.toBlock === 15n));
  await assert.rejects(readActivity(client, ENGINE, { fromBlock: 0n, toBlock: 15n, chunk: 0n }));
});
