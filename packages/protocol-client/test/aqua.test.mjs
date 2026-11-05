import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildAquaSwapTransaction } from '../dist/index.js';
import { fixture, verifyFixture } from './sdk-fixture.mjs';
const request = { router: fixture.router, encodedOrder: fixture.encodedOrder,
  tokenIn: fixture.tokenIn, tokenOut: fixture.tokenOut,
  amountIn: BigInt(fixture.amountIn), minimumAmountOut: BigInt(fixture.minimumAmountOut), deadline: BigInt(fixture.deadline) };
test('published SDK encoding matches the cross-language Solidity fixture', verifyFixture);
test('client emits the exact five-argument v1.0.2 swap calldata', () => {
  const tx = buildAquaSwapTransaction(request);
  assert.equal(tx.to, fixture.router);
  assert.equal(tx.data, fixture.swapCalldata);
  assert.equal(tx.data.slice(0,10), '0xf4d2d412');
  assert.equal(fixture.quoteCalldata.slice(0,10), '0x44aa5f14');
  assert.equal(fixture.orderHash, fixture.strategyHash);
});
test('client rejects zero output, disabled deadlines and identical token pairs', () => {
  assert.throws(() => buildAquaSwapTransaction({ ...request, minimumAmountOut: 0n }), /Positive/);
  assert.throws(() => buildAquaSwapTransaction({ ...request, deadline: 0n }), /deadline/);
  assert.throws(() => buildAquaSwapTransaction({ ...request, deadline: 2n ** 40n }), /deadline/);
  assert.throws(() => buildAquaSwapTransaction({ ...request, tokenOut: request.tokenIn }), /Distinct/);
});
