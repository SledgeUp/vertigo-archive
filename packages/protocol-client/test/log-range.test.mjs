import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readLogRange } from '../dist/log-range.js';
test('splits provider-limited log ranges without gaps or duplicates', async () => {
 const result = await readLogRange(async (from,to) => {
  if(to-from>9n) throw {details:'eth_getLogs is limited to a 10 block range'};
  return Array.from({length:Number(to-from+1n)},(_,i)=>from+BigInt(i));
 },0n,35n);
 assert.deepEqual(result,Array.from({length:36},(_,i)=>BigInt(i)));
});
test('does not disguise unavailable logs or single-block failures as empty history', async () => {
 await assert.rejects(()=>readLogRange(async()=>{throw Error('Rate limit exceeded')},0n,20n),/Rate limit/);
 await assert.rejects(()=>readLogRange(async()=>{throw Error('block range limit')},1n,1n),/block range/);
});
