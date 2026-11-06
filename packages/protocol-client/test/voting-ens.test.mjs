import { test } from 'node:test';
import assert from 'node:assert/strict';
import { decodeFunctionData, keccak256, namehash, stringToHex } from 'viem';
import {
  dnsNamehash,
  encodeEnsSignatureRecord,
  ensOutcomeTypedData,
  readEnsOutcomeContext,
  squadVoteResolverAbi,
  voteTransactions,
} from '../dist/engine.js';

const RESOLVER = '0x4b76EE3DeA8e937676f28ea0384c1d5f03Cd70B8';
const ENGINE = '0xe527Fe4c9c0A3967f613AA80B7861A366DA54338';
const SQUAD_DNS = '0x066d756d626169137665727469676f2d6d756d6261692d323032360365746800';
const EVENT2_DNS = `0x066576656e7432${SQUAD_DNS.slice(2)}`;

test('dnsNamehash matches ENS namehash and the live factory node', () => {
  assert.equal(dnsNamehash(SQUAD_DNS), namehash('mumbai.vertigo-mumbai-2026.eth'));
  assert.equal(dnsNamehash(SQUAD_DNS), '0x7668f96f9e1d27c74fed6c3158390a045ef7d122f510ab2ab4949c54f676593f');
  assert.equal(dnsNamehash(EVENT2_DNS), namehash('event2.mumbai.vertigo-mumbai-2026.eth'));
});

test('ENS import builders encode the resolver calls', () => {
  for (const [tx, name, args] of [
    [voteTransactions.proposeFromEns(RESOLVER, ENGINE, 2), 'proposeFromEns', [ENGINE, 2]],
    [voteTransactions.registerEnsName(RESOLVER, ENGINE, SQUAD_DNS), 'registerEnsName', [ENGINE, SQUAD_DNS]],
  ]) {
    assert.equal(tx.to, RESOLVER);
    const decoded = decodeFunctionData({ abi: squadVoteResolverAbi, data: tx.data });
    assert.equal(decoded.functionName, name);
    assert.deepEqual(decoded.args, args);
  }
});

test('signature record is canonical', () => {
  assert.equal(encodeEnsSignatureRecord(1794080000n, '0xABcd'), 'v1;deadline=1794080000;signature=0xabcd');
  assert.throws(() => encodeEnsSignatureRecord(2n ** 64n, '0xab'));
  assert.throws(() => encodeEnsSignatureRecord(1n, '0xabc'));
});

test('typed data binds the event context and exact payload; deadline is capped', async () => {
  const client = {
    getChainId: async () => 11155111,
    readContract: async ({ functionName }) =>
      ({
        eventNameOf: EVENT2_DNS,
        voteOf: { phase: 1, proposer: '0x000000000000000000000000000000000000000A', closesAt: 1000n },
        eventInfo: [{ criteriaHash: `0x${'ab'.repeat(32)}`, closesAt: 1000n }, 0],
        PROPOSAL_WINDOW: 600n,
      })[functionName],
  };
  const context = await readEnsOutcomeContext(client, RESOLVER, ENGINE, 2);
  assert.equal(context.maxDeadline, 1600n);
  assert.equal(context.eventNode, namehash('event2.mumbai.vertigo-mumbai-2026.eth'));
  const payload = `v1;engine=${ENGINE.toLowerCase()};event=2;outcome=YES;evidence=ipfs://x`;
  const typed = ensOutcomeTypedData(context, payload, 1600n);
  assert.deepEqual(typed.domain, { name: 'VertigoEnsOutcome', version: '1', chainId: 11155111, verifyingContract: RESOLVER });
  assert.equal(typed.message.payloadHash, keccak256(stringToHex(payload)));
  assert.equal(typed.message.closesAt, 1000n);
  assert.throws(() => ensOutcomeTypedData(context, payload, 1601n));
});
