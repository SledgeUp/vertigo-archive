import { test } from 'node:test';
import assert from 'node:assert/strict';
import { decodeAbiParameters, decodeFunctionData, parseAbi } from 'viem';
import {
  buildSetVenueTransaction,
  encodeV4SwapInput,
  readVenue,
  venuesFor,
  lopmmEngineAbi,
  UNISWAP_SEPOLIA,
} from '../dist/engine.js';

const ENGINE = '0x5000000000000000000000000000000000000005';
const HOOK = '0x00470d494f07f0fc339fBf602273A179d914E888';
const USDC = '0x2452bD8af693A629475aEdA81C22d4DeE69F893d';
const POSITIONS = '0x824DB28622219c5eC8537fDd71993833590408d3';
const KEY = { currency0: USDC, currency1: POSITIONS, fee: 0, tickSpacing: 1, hooks: HOOK };

test('venue modes map to accepted venues', () => {
  assert.deepEqual(venuesFor(0), ['oneinch']);
  assert.deepEqual(venuesFor(1), ['uniswap']);
  assert.deepEqual(venuesFor(2), ['oneinch', 'uniswap']);
});

test('setVenue transaction targets the engine with mode and hook', () => {
  const tx = buildSetVenueTransaction(ENGINE, 2, HOOK);
  assert.equal(tx.to, ENGINE);
  const { functionName, args } = decodeFunctionData({ abi: lopmmEngineAbi, data: tx.data });
  assert.equal(functionName, 'setVenue');
  assert.deepEqual(args, [2, HOOK]);
});

test('V4_SWAP input settles first, then swaps exact-in with the trade args as hookData', () => {
  const hookData = '0xdeadbeef';
  const input = encodeV4SwapInput(KEY, USDC, 4_991_040n, hookData);
  const [actions, params] = decodeAbiParameters([{ type: 'bytes' }, { type: 'bytes[]' }], input);
  assert.equal(actions, '0x0b06');
  const [currency, amount, payerIsUser] = decodeAbiParameters(
    [{ type: 'address' }, { type: 'uint256' }, { type: 'bool' }],
    params[0],
  );
  assert.equal(currency, USDC);
  assert.equal(amount, 4_991_040n);
  assert.equal(payerIsUser, true);
  const [swap] = decodeAbiParameters(
    [{ type: 'tuple', components: [
      { name: 'poolKey', type: 'tuple', components: [
        { name: 'currency0', type: 'address' }, { name: 'currency1', type: 'address' },
        { name: 'fee', type: 'uint24' }, { name: 'tickSpacing', type: 'int24' }, { name: 'hooks', type: 'address' }] },
      { name: 'zeroForOne', type: 'bool' }, { name: 'amountIn', type: 'uint128' },
      { name: 'amountOutMinimum', type: 'uint128' }, { name: 'hookData', type: 'bytes' }] }],
    params[1],
  );
  assert.equal(swap.zeroForOne, true);
  assert.equal(swap.amountIn, 4_991_040n);
  assert.equal(swap.amountOutMinimum, 0n);
  assert.equal(swap.hookData, hookData);
  assert.equal(swap.poolKey.hooks, HOOK);
});

test('swap direction follows the collateral side of the pool', () => {
  const flipped = { ...KEY, currency0: POSITIONS, currency1: USDC };
  const input = encodeV4SwapInput(flipped, USDC, 1n, '0x');
  const [, params] = decodeAbiParameters([{ type: 'bytes' }, { type: 'bytes[]' }], input);
  // zeroForOne is the second head word of the swap tuple (after the 5-word pool key).
  assert.equal(BigInt('0x' + params[1].slice(2 + 64 * 6, 2 + 64 * 7)), 0n);
  assert.throws(() => encodeV4SwapInput(KEY, '0x0000000000000000000000000000000000000009', 1n, '0x'));
});

test('readVenue treats a pre-venue engine as 1inch only and reads the pool key when set', async () => {
  const legacy = { readContract: async () => { throw new Error('no such function'); } };
  assert.deepEqual(await readVenue(legacy, ENGINE), { mode: 0, venues: ['oneinch'], hook: null, poolKey: null });
  const live = {
    readContract: async ({ functionName }) =>
      functionName === 'venueMode' ? 2 : functionName === 'uniswapHook' ? HOOK : { ...KEY, fee: 0, tickSpacing: 1 },
  };
  const info = await readVenue(live, ENGINE);
  assert.equal(info.mode, 2);
  assert.equal(info.hook, HOOK);
  assert.equal(info.poolKey.currency1, POSITIONS);
  assert.equal(UNISWAP_SEPOLIA.universalRouter, '0x3A9D48AB9751398BbFa63ad67599Bb04e4BdF98b');
});
