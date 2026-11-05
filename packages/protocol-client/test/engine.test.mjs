import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildApproveTransaction,
  buildTradeTransaction,
  encodeTradeArgs,
  scenarioLabel,
  selectionFromLegs,
} from '../dist/engine.js';
import { fixture, verifyEngineFixture } from './engine-fixture.mjs';

const request = {
  router: fixture.router,
  encodedOrder: fixture.encodedOrder,
  collateral: fixture.collateral,
  positions: fixture.positions,
  positionId: BigInt(fixture.positionId),
  maxPaymentUsdc: BigInt(fixture.maxPaymentUsdc),
  deadline: BigInt(fixture.deadline),
  mask: fixture.mask,
  side: fixture.side,
  stateVersion: BigInt(fixture.stateVersion),
  requestedWad: BigInt(fixture.requestedWad),
  auth: fixture.auth,
};

test('engine builders match the committed Solidity parity fixture', verifyEngineFixture);

test('legs map to mask and side with the lowest event ID most significant', () => {
  assert.deepEqual(selectionFromLegs([{ eventId: 3, yes: true }]), { mask: 8, side: 1, eventIds: [3] });
  assert.deepEqual(
    selectionFromLegs([
      { eventId: 7, yes: false },
      { eventId: 1, yes: true },
    ]),
    { mask: 0b10000010, side: 0b10, eventIds: [1, 7] },
  );
  assert.equal(scenarioLabel(0b10, 2), 'YN');
  assert.equal(scenarioLabel(fixture.side, 3), 'NYY');
});

test('selection rejects empty, oversized, duplicate and out-of-range legs', () => {
  assert.throws(() => selectionFromLegs([]), /one to three/);
  assert.throws(() => selectionFromLegs([0, 1, 2, 3].map((eventId) => ({ eventId, yes: true }))), /one to three/);
  assert.throws(() => selectionFromLegs([{ eventId: 2, yes: true }, { eventId: 2, yes: false }]), /Duplicate/);
  assert.throws(() => selectionFromLegs([{ eventId: 8, yes: true }]), /out of range/);
});

test('trade args carry the packed header and length-prefixed authorization', () => {
  const data = encodeTradeArgs(request);
  assert.equal(data.slice(0, 2 + 2 * 45), fixture.instructionsArgs.slice(0, 2 + 2 * 45));
  assert.equal(data.slice(2, 6), '0025');
  assert.equal(parseInt(data.slice(2 + 2 * 43, 2 + 2 * 45), 16), (fixture.auth.length - 2) / 2);
  assert.throws(() => encodeTradeArgs({ ...request, side: 8 }), /side/);
  assert.throws(() => encodeTradeArgs({ ...request, mask: 0 }), /mask/);
  assert.throws(() => encodeTradeArgs({ ...request, mask: 0b1111 }), /side/);
  assert.throws(() => encodeTradeArgs({ ...request, requestedWad: 10n ** 18n }), /probability/);
});

test('trade transaction targets the router with swap selector and validated bounds', () => {
  const tx = buildTradeTransaction(request);
  assert.equal(tx.to, fixture.router);
  assert.equal(tx.data.slice(0, 10), '0xf4d2d412');
  assert.equal(tx.value, 0n);
  assert.throws(() => buildTradeTransaction({ ...request, positionId: 0n }), /Position ID/);
  assert.throws(() => buildTradeTransaction({ ...request, maxPaymentUsdc: 0n }), /Maximum payment/);
  assert.throws(() => buildTradeTransaction({ ...request, deadline: 0n }), /deadline/);
});

test('approve builder targets collateral for the router', () => {
  const tx = buildApproveTransaction(fixture.collateral, fixture.router, 5n);
  assert.equal(tx.to, fixture.collateral);
  assert.equal(tx.data.slice(0, 10), '0x095ea7b3');
});

test('create-squad builder validates name, events and funding', async () => {
  const { buildCreateSquadTransaction } = await import('../dist/engine.js');
  const squad = {
    ...fixture.squad,
    liquidityWad: BigInt(fixture.squad.liquidityWad),
    floorWad: BigInt(fixture.squad.floorWad),
    funding: BigInt(fixture.squad.funding),
    events: fixture.squad.events.map((e) => ({ ...e, closesAt: BigInt(e.closesAt) })),
  };
  assert.equal(buildCreateSquadTransaction(fixture.factory, squad).data, fixture.createSquadCalldata);
  assert.throws(() => buildCreateSquadTransaction(fixture.factory, { ...squad, funding: 0n }), /Funding/);
  assert.throws(() => buildCreateSquadTransaction(fixture.factory, { ...squad, name: '' }), /Name/);
  assert.throws(() => buildCreateSquadTransaction(fixture.factory, { ...squad, eventCount: 4 }), /event ID 5/);
  const duplicate = [...squad.events, squad.events[0]];
  assert.throws(() => buildCreateSquadTransaction(fixture.factory, { ...squad, events: duplicate }), /event ID/);
});
