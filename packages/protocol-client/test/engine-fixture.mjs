// Cross-language fixture: TypeScript engine builders vs. Solidity encoders (EngineClientParity.t.sol).
import { readFileSync, writeFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { Address, MakerTraits, Order, SwapVmProgram } from '@1inch/swap-vm-sdk';
import {
  buildClaimTransaction,
  buildQuoteCall,
  buildTradeTransaction,
  encodeCapacityAuth,
  encodeTradeArgs,
  selectionFromLegs,
} from '../dist/engine.js';

const engine = '0x5000000000000000000000000000000000000005';
const order = Order.new({
  maker: new Address(engine),
  traits: MakerTraits.new({ useAquaInsteadOfSignature: true }),
  program: new SwapVmProgram(`0x2014${engine.slice(2)}`),
});
const authorization = {
  voucher: {
    poolId: '0x' + '11'.repeat(32),
    humanId: '0x' + '22'.repeat(32),
    wallet: '0x6000000000000000000000000000000000000006',
    tier: 1,
    epoch: '20397',
    maxSpend: '20000000',
    expiresAt: '1762300600',
    nonce: '77',
  },
  signature: '0x' + 'ab'.repeat(32) + 'cd'.repeat(32) + '1b',
};
const selection = selectionFromLegs([
  { eventId: 5, yes: true },
  { eventId: 0, yes: false },
  { eventId: 2, yes: true },
]);
const auth = encodeCapacityAuth(authorization);
const request = {
  router: '0x4000000000000000000000000000000000000004',
  encodedOrder: order.encode().toString(),
  collateral: '0x2000000000000000000000000000000000000002',
  positions: '0x3000000000000000000000000000000000000003',
  positionId: 42n,
  maxPaymentUsdc: 3_141_593n,
  deadline: 2_000_000_000n,
  mask: selection.mask,
  side: selection.side,
  stateVersion: 9n,
  requestedWad: 123_456_789_000_000_000n,
  auth,
};

export const fixture = {
  source: '@vertigo/protocol-client/engine with @1inch/swap-vm-sdk@0.4.0',
  engine,
  router: request.router,
  collateral: request.collateral,
  positions: request.positions,
  positionId: request.positionId.toString(),
  maxPaymentUsdc: request.maxPaymentUsdc.toString(),
  deadline: request.deadline.toString(),
  mask: selection.mask,
  side: selection.side,
  stateVersion: request.stateVersion.toString(),
  requestedWad: request.requestedWad.toString(),
  voucher: authorization.voucher,
  signature: authorization.signature,
  encodedOrder: request.encodedOrder,
  auth,
  instructionsArgs: encodeTradeArgs(request),
  swapCalldata: buildTradeTransaction(request).data,
  quoteCalldata: buildQuoteCall(request).data,
  claimCalldata: buildClaimTransaction(engine, request.positionId).data,
};

const path = fileURLToPath(new URL('../../contracts/test/fixtures/engine-client.json', import.meta.url));
if (process.argv.includes('--write')) writeFileSync(path, JSON.stringify(fixture, null, 2) + '\n');
export function verifyEngineFixture() {
  assert.deepEqual(JSON.parse(readFileSync(path, 'utf8')), fixture);
}
