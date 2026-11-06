import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LopmmMarket, findAffordableTarget, subsets } from '@vertigo/lopmm-core';
import { TakerTraits, HexString } from '@1inch/swap-vm-sdk';
import { decodeAbiParameters, decodeFunctionData } from 'viem';
import {
  buildAmountTrade,
  quoteByAmount,
  readPositionsOf,
  readSquadMeta,
  readMarket,
  lopmmEngineAbi,
} from '../dist/engine.js';
import { fixture } from './engine-fixture.mjs';

const ENGINE = '0x5000000000000000000000000000000000000005';
const GATE = '0x6100000000000000000000000000000000000006';
const POSITIONS = '0x3000000000000000000000000000000000000003';
const REGISTRY = '0x7100000000000000000000000000000000000007';
const OWNER = '0x6000000000000000000000000000000000000006';
const HUMAN = '0x' + '22'.repeat(32);
const WAD = 10n ** 18n;
const NOW = 1_800_000_000n;

/** Engine state after a few trades, so selected books are non-trivial. */
function tradedMarket() {
  const market = new LopmmMarket({ engineId: ENGINE, eventCount: 8, liquidityWad: 100n * WAD, feeBps: 30n, probabilityFloorWad: 2n * 10n ** 16n });
  market.tradeOrder(0b001, 1, 6n * 10n ** 17n);
  market.tradeOrder(0b011, 3, 35n * 10n ** 16n);
  market.tradeOrder(0b110, 0, 3n * 10n ** 17n);
  return market;
}

/** Minimal PublicClient stub: the engine is the in-memory market; gate/positions/registry are tables. */
function stubClient(market, overrides = {}) {
  const snapshot = market.snapshot();
  const blocks = new Map(snapshot.blocks.map((b) => [b.mask, b.valuesWad]));
  const state = {
    poolSpent: 0n,
    promotionalSpent: 0n,
    personalCap: 20_000_000n,
    promotional: false,
    tamper: false,
    logs: [],
    owners: new Map(),
    records: new Map(),
    events: new Map(),
    ...overrides,
  };
  const engineRead = {
    eventCount: () => 8,
    liquidityWad: () => market.liquidityWad,
    feeBps: () => Number(market.feeBps),
    floorWad: () => market.probabilityFloorWad,
    stateVersion: () => market.version,
    reservedUsdc: () => 0n,
    strategyHash: () => '0x' + 'ab'.repeat(32),
    router: () => fixture.router,
    collateral: () => fixture.collateral,
    positions: () => POSITIONS,
    gate: () => GATE,
    order: () => {
      const [order] = decodeAbiParameters(
        [{ type: 'tuple', components: [{ name: 'maker', type: 'address' }, { name: 'traits', type: 'uint256' }, { name: 'data', type: 'bytes' }] }],
        fixture.encodedOrder,
      );
      return order;
    },
    selectedBooks: ([mask]) => subsets(mask, 8).map((s) => blocks.get(s) ?? Array(2 ** s.toString(2).replaceAll('0', '').length).fill(0n)),
    previewOrder: ([mask, side, target]) => {
      const p = market.previewOrder(mask, side, target);
      return [
        {
          totalPaymentUsdc: state.tamper ? p.totalPaymentUsdc + 1n : p.totalPaymentUsdc,
          feeUsdc: p.feeUsdc,
          payoutsWad: p.payoutTable.map((r) => r.payoutWad),
        },
        market.version,
        7n,
      ];
    },
    eventInfo: ([id]) => [state.events.get(id) ?? { criteriaHash: '0x' + '11'.repeat(32), closesAt: 0n, resolved: false, outcome: 0, resolver: OWNER }, 0],
  };
  const tables = {
    [ENGINE.toLowerCase()]: engineRead,
    [GATE.toLowerCase()]: {
      pools: () => ['0x' + '99'.repeat(32), state.personalCap, state.promotional, true],
      promotionalCap: () => 40_000_000n,
      poolSpent: () => state.poolSpent,
      promotionalSpent: () => state.promotionalSpent,
    },
    [POSITIONS.toLowerCase()]: {
      ownerOf: ([id]) => {
        const owner = state.owners.get(id);
        if (!owner) throw new Error('ERC721NonexistentToken');
        return owner;
      },
      position: ([id]) => state.records.get(id),
      legs: ([id]) => state.records.get(id).legIds,
      sales: ([id]) => state.sales?.get(id) ?? [0n, 0n, 0n],
    },
    [REGISTRY.toLowerCase()]: {
      members: () => [OWNER],
      parlaysOf: () => [
        { mask: 3, side: 3, active: true, title: 'Double yes' },
        { mask: 7, side: 0, active: false, title: 'Removed' },
      ],
      eventText: ([, id]) => (id === 0 ? 'ETH up?' : id === 2 ? 'BTC up?' : ''),
    },
  };
  return {
    state,
    getBlockNumber: async (options) => { assert.equal(options?.cacheTime, 0, "quotes must not reuse a pre-trade block number"); return 100n; },
    getBlock: async () => ({ timestamp: NOW }),
    getChainId: async () => 11155111,
    readContract: async ({ address, functionName, args = [] }) => {
      const fn = tables[address.toLowerCase()]?.[functionName];
      if (!fn) throw new Error(`stub: no ${functionName} on ${address}`);
      return fn(args);
    },
    getLogs: async ({ args }) => state.logs.filter((l) => (args.to ? l.args.to === args.to : l.args.from === args.from)),
  };
}

test('readMarket rebuilds the engine books exactly from selectedBooks order', async () => {
  const market = tradedMarket();
  const rebuilt = await readMarket(stubClient(market), ENGINE, 0b111, 100n);
  assert.deepEqual(rebuilt.quote(0b111), market.quote(0b111));
  assert.equal(rebuilt.version, market.version);
});

test('ownership log scans tolerate RPC nodes with different head blocks', async () => {
  const client = stubClient(tradedMarket());
  const ranges = [];
  client.getLogs = async ({ fromBlock, toBlock }) => {
    ranges.push([fromBlock, toBlock]);
    // eth_blockNumber served 100; the node answering getLogs is still at 99.
    if (typeof toBlock === 'bigint' && toBlock > 99n) throw new Error('beyond current head');
    return [];
  };
  assert.deepEqual(await readPositionsOf(client, ENGINE, POSITIONS, OWNER, { fromBlock: 10n, chunk: 40n }), []);
  assert.deepEqual(ranges, [[10n, 49n], [10n, 49n], [50n, 89n], [50n, 89n], [90n, 'latest'], [90n, 'latest']]);
});

test('quoteByAmount buys the largest grid position the amount affords and matches the engine', async () => {
  const market = tradedMarket();
  const client = stubClient(market);
  const amount = 5_000_000n;
  const result = await quoteByAmount(client, ENGINE, {
    legs: [{ eventId: 1, yes: true }, { eventId: 0, yes: true }],
    amountUsdc: amount,
    deadline: NOW + 300n,
  });
  assert.equal(result.ok, true);
  assert.ok(result.totalPaymentUsdc <= amount);
  assert.ok(result.totalPaymentUsdc > 0n);
  assert.equal(result.maxPaymentUsdc, amount);
  assert.equal(result.positionId, 7n);
  const expected = market.previewOrder(0b011, 3, result.requestedWad);
  assert.equal(result.totalPaymentUsdc, expected.totalPaymentUsdc);
  // Quote matches B's interface shape and labels (lowest event ID first).
  assert.equal(result.quote.schemaVersion, '0.1.0');
  assert.equal(result.quote.mode, 'live');
  assert.equal(result.quote.stateVersion, market.version.toString());
  assert.deepEqual(result.quote.legs, [{ eventId: 0, yes: true }, { eventId: 1, yes: true }]);
  assert.deepEqual(result.quote.payoutTable.map((r) => r.label), ['NN', 'NY', 'YN', 'YY']);
  assert.equal(result.quote.budget, '5');
  assert.equal(Number(result.quote.total) * 1e6, Number(result.totalPaymentUsdc));
});

test('refinement spends at least the grid result and never more than the amount', async () => {
  for (const amount of [1_500_000n, 5_000_000n, 9_000_000n]) {
    const market = tradedMarket();
    const grid = findAffordableTarget(market, 0b011, 3, amount, 128).preview;
    const result = await quoteByAmount(stubClient(market), ENGINE, {
      legs: [{ eventId: 0, yes: true }, { eventId: 1, yes: true }],
      amountUsdc: amount,
      deadline: NOW + 300n,
    });
    assert.equal(result.ok, true);
    assert.ok(result.totalPaymentUsdc <= amount, 'never above the typed amount');
    assert.ok(result.totalPaymentUsdc >= grid.totalPaymentUsdc, 'at least the grid result');
    assert.ok(result.requestedWad >= grid.requestedProbabilityWad);
  }
});

test('allowance caps the budget and an exhausted allowance is reported', async () => {
  const market = tradedMarket();
  const capped = await quoteByAmount(stubClient(market, { poolSpent: 17_000_000n }), ENGINE, {
    legs: [{ eventId: 0, yes: true }],
    amountUsdc: 10_000_000n,
    humanId: HUMAN,
    deadline: NOW + 300n,
  });
  assert.equal(capped.ok, true);
  assert.equal(capped.allowance.remainingUsdc, 3_000_000n);
  assert.ok(capped.totalPaymentUsdc <= 3_000_000n);
  assert.match(capped.quote.warnings[0], /Capped by daily allowance/);

  const promo = await quoteByAmount(stubClient(market, { promotional: true, promotionalSpent: 39_000_000n }), ENGINE, {
    legs: [{ eventId: 0, yes: true }],
    amountUsdc: 10_000_000n,
    humanId: HUMAN,
    deadline: NOW + 300n,
  });
  assert.equal(promo.ok, true);
  assert.equal(promo.allowance.remainingUsdc, 1_000_000n);

  const exhausted = await quoteByAmount(stubClient(market, { poolSpent: 20_000_000n }), ENGINE, {
    legs: [{ eventId: 0, yes: true }],
    amountUsdc: 10_000_000n,
    humanId: HUMAN,
    deadline: NOW + 300n,
  });
  assert.deepEqual([exhausted.ok, exhausted.reason], [false, 'ALLOWANCE_EXHAUSTED']);
});

test('tiny amounts are rejected and engine disagreement refuses to quote', async () => {
  const market = tradedMarket();
  const tiny = await quoteByAmount(stubClient(market), ENGINE, {
    legs: [{ eventId: 0, yes: true }],
    amountUsdc: 1n,
    deadline: NOW + 300n,
  });
  assert.deepEqual([tiny.ok, tiny.reason], [false, 'AMOUNT_TOO_SMALL']);
  await assert.rejects(
    quoteByAmount(stubClient(market, { tamper: true }), ENGINE, {
      legs: [{ eventId: 0, yes: true }],
      amountUsdc: 5_000_000n,
      deadline: NOW + 300n,
    }),
    /disagrees/,
  );
  await assert.rejects(quoteByAmount(stubClient(market), ENGINE, { legs: [{ eventId: 0, yes: true }], amountUsdc: 0n, deadline: NOW }), /positive/);
});

test('buildAmountTrade approves the exact payment and caps the router at the typed amount', async () => {
  const market = tradedMarket();
  const result = await quoteByAmount(stubClient(market), ENGINE, {
    legs: [{ eventId: 2, yes: false }],
    amountUsdc: 4_000_000n,
    deadline: NOW + 300n,
  });
  const auth = { voucher: fixture.voucher, signature: fixture.signature };
  const { approve, trade } = buildAmountTrade(result, auth);
  assert.equal(approve.to, fixture.collateral);
  assert.equal(BigInt('0x' + approve.data.slice(-64)), result.totalPaymentUsdc);
  assert.equal(trade.to, fixture.router);
  const swap = decodeFunctionData({
    abi: [{ type: 'function', name: 'swap', inputs: [
      { name: 'order', type: 'tuple', components: [{ name: 'maker', type: 'address' }, { name: 'traits', type: 'uint256' }, { name: 'data', type: 'bytes' }] },
      { name: 'tokenIn', type: 'address' }, { name: 'tokenOut', type: 'address' }, { name: 'amount', type: 'uint256' }, { name: 'takerTraitsAndData', type: 'bytes' },
    ], outputs: [] }],
    data: trade.data,
  });
  assert.equal(swap.args[3], 7n);
  const traits = TakerTraits.decode(new HexString(swap.args[4]));
  assert.equal(traits.exactIn, false);
  assert.equal(traits.threshold, 4_000_000n);
  assert.equal(traits.deadline, NOW + 300n);
});

test('readPositionsOf rebuilds holdings and claim status with Void averaging', async () => {
  const market = tradedMarket();
  const transfer = (from, to, tokenId) => ({ args: { from, to, tokenId } });
  const zero = '0x0000000000000000000000000000000000000000';
  const other = '0x8000000000000000000000000000000000000008';
  const record = (id, legIds, side, payouts, extra = {}) => ({
    mask: legIds.reduce((m, e) => m | (1 << e), 0), side, claimed: false, stateVersion: 0n, createdAt: 0n,
    premiumUsdc: 1_000_000n, feeUsdc: 3_000n, maxPayoutUsdc: 9_000_000n, claimedUsdc: 0n,
    requestedWad: 0n, payoutsWad: payouts, legIds, ...extra,
  });
  const client = stubClient(market, {
    logs: [
      transfer(zero, OWNER, 1n), transfer(zero, OWNER, 2n), transfer(zero, OWNER, 3n), transfer(OWNER, other, 3n),
      transfer(zero, OWNER, 4n), transfer(zero, OWNER, 5n), transfer(OWNER, ENGINE, 5n),
    ],
    owners: new Map([[1n, OWNER], [2n, OWNER], [3n, other], [4n, OWNER], [5n, ENGINE]]),
    sales: new Map([[5n, [7n, 1_700_000_000n, 1_200_000n]]]),
    records: new Map([
      [1n, record(1n, [0], 1, [2n * 10n ** 18n, 6n * 10n ** 18n])],
      [2n, record(2n, [0, 1], 3, [1n * 10n ** 18n, 1n * 10n ** 18n, 1n * 10n ** 18n, 8n * 10n ** 18n])],
      [4n, record(4n, [3], 1, [0n, 5n * 10n ** 18n], { claimed: true, claimedUsdc: 5_000_000n })],
      [5n, record(5n, [1], 1, [0n, 2n * 10n ** 18n], { claimed: true, claimedUsdc: 1_200_000n })],
    ]),
    events: new Map([
      [0, { criteriaHash: '0x' + '11'.repeat(32), closesAt: 0n, resolved: true, outcome: 1, resolver: OWNER }],
      [1, { criteriaHash: '0x' + '11'.repeat(32), closesAt: 0n, resolved: true, outcome: 2, resolver: OWNER }],
    ]),
  });
  const list = await readPositionsOf(client, ENGINE, POSITIONS, OWNER, { fromBlock: 0n, chunk: 1000n });
  assert.deepEqual(list.map((p) => p.positionId), [1n, 2n, 4n, 5n]);
  assert.equal(list[0].status, 'claimable');
  assert.equal(list[0].payoutUsdc, 6_000_000n);
  // Event 0 Yes, event 1 Void: average of rows YN (1) and YY (8) = 4.5.
  assert.equal(list[1].status, 'claimable');
  assert.equal(list[1].payoutUsdc, 4_500_000n);
  assert.deepEqual(list[1].legs.map((l) => l.outcome), [1, 2]);
  assert.equal(list[2].status, 'claimed');
  assert.equal(list[2].payoutUsdc, 5_000_000n);
  assert.equal(list[0].paidUsdc, 1_003_000n);
  // Sold back to the engine: listed for the seller with the refund as its payout.
  assert.equal(list[3].status, 'sold');
  assert.equal(list[3].payoutUsdc, 1_200_000n);
  assert.equal(list[3].soldAt, 1_700_000_000);
});

test('readSquadMeta returns members, published text and active parlays only', async () => {
  const meta = await readSquadMeta(stubClient(tradedMarket()), REGISTRY, ENGINE);
  assert.deepEqual(meta.members, [OWNER]);
  assert.deepEqual(meta.eventText, { 0: 'ETH up?', 2: 'BTC up?' });
  assert.deepEqual(meta.parlays, [{ index: 0, mask: 3, side: 3, title: 'Double yes', active: true }]);
});

test('lopmmEngineAbi exposes the views the amount flow depends on', () => {
  const names = new Set(lopmmEngineAbi.filter((x) => x.type === 'function').map((x) => x.name));
  for (const name of ['selectedBooks', 'previewOrder', 'stateVersion', 'floorWad', 'eventInfo']) assert.ok(names.has(name), name);
});
