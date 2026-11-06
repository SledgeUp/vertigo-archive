import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LopmmMarket } from '@vertigo/lopmm-core';
import { readEventHistory } from '../dist/history.js';

const ENGINE = '0x5000000000000000000000000000000000000005';
const POSITIONS = '0x3000000000000000000000000000000000000003';
const WAD = 10n ** 18n;
const config = { eventCount: 8, liquidityWad: 100n * WAD, feeBps: 30, floorWad: 2n * 10n ** 16n };
const trades = [
  { mask: 0b001, side: 1, requestedWad: 6n * 10n ** 17n },
  { mask: 0b011, side: 1, requestedWad: 2n * 10n ** 17n }, // event 0 No, event 1 Yes
  { mask: 0b110, side: 3, requestedWad: 3n * 10n ** 17n }, // does not touch event 0
];

function stubClient({ tamper = false } = {}) {
  const live = new LopmmMarket({ engineId: ENGINE, eventCount: 8, liquidityWad: config.liquidityWad, feeBps: 30n, probabilityFloorWad: config.floorWad });
  trades.forEach((t) => live.tradeOrder(t.mask, t.side, t.requestedWad));
  return {
    readContract: async ({ functionName, args }) => {
      switch (functionName) {
        case 'config': return config;
        case 'positions': return POSITIONS;
        case 'eventInfo': return [{ criteriaHash: '0x' + '11'.repeat(32), closesAt: 1_800_000_000n, resolved: false, outcome: 0, resolver: ENGINE }, 0];
        case 'quote': return tamper ? [0n, WAD / 3n] : live.quote(args[0]);
        case 'nextId': return BigInt(trades.length + 1);
        case 'position': {
          const t = trades[Number(args[0]) - 1];
          return { ...t, stateVersion: args[0] - 1n, createdAt: 1_700_000_000n + args[0], premiumUsdc: 1_000_000n * args[0] };
        }
        default: throw new Error(functionName);
      }
    },
  };
}

test('replays every position in mint order and matches the live price', async () => {
  const h = await readEventHistory(stubClient(), ENGINE, 0);
  assert.equal(h.consistent, true);
  assert.equal(h.tradeCount, 2);
  assert.equal(h.points.length, 3);
  assert.equal(h.points[0].yesWad, WAD / 2n);
  assert.equal(h.points[0].positionId, null);
  assert.deepEqual(h.points.slice(1).map((p) => [p.positionId, p.side, p.legs]), [[1n, 1, 1], [2n, 0, 2]]);
  assert.equal(h.points.at(-1).yesWad, h.currentYesWad);
  assert.ok(h.points[1].yesWad > WAD / 2n, 'buying Yes raises the price');
  assert.equal(h.volumeUsdc, 3_000_000n);
});

test('falls back to the current price only when the replay disagrees with the engine', async () => {
  const h = await readEventHistory(stubClient({ tamper: true }), ENGINE, 0);
  assert.equal(h.consistent, false);
  assert.deepEqual(h.points, []);
  assert.equal(h.currentYesWad, WAD / 3n);
});
