// Subjective squad vote, end to end, on a chain running the Vertigo deployment (anvil fork: uses
// evm_increaseTime to reach the windows). Members must already be gate-verified (one voucher
// trade each, e.g. via demo-trade.mjs). Creates a squad-vote event, adds members, opens the vote,
// buys a position, proposes, challenges, votes and finalizes, then claims.
//
//   MANIFEST_PATH=... RPC_URL=http://127.0.0.1:8545 OWNER_PRIVATE_KEY=0x.. \
//   MEMBER_KEYS=0x..,0x..,0x.. TRADER_PRIVATE_KEY=0x.. CAPACITY_SIGNER_PRIVATE_KEY=0x.. \
//   tsx scripts/demo-vote.mjs [eventId=5] [outcomeVotes=0,0,1]
import { readFileSync } from 'node:fs';
import { createPublicClient, createWalletClient, encodeFunctionData, erc20Abi, http, keccak256, stringToHex } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { capacityTypes } from '@vertigo/interfaces';
import {
  buildAmountTrade,
  buildClaimTransaction,
  lopmmEngineAbi,
  quoteByAmount,
  readPositionsOf,
  readVote,
  voteTransactions,
} from '../dist/engine.js';
import { vertigoRegistryAbi } from '../dist/abi.js';

const manifest = JSON.parse(readFileSync(process.env.MANIFEST_PATH, 'utf8'));
const rpc = process.env.RPC_URL ?? 'http://127.0.0.1:8545';
const client = createPublicClient({ transport: http(rpc) });
const chainId = await client.getChainId();
const chain = { id: chainId, name: 'vertigo', nativeCurrency: { name: 'ETH', symbol: 'ETH', decimals: 18 }, rpcUrls: { default: { http: [rpc] } } };
const wallet = (key) => createWalletClient({ account: privateKeyToAccount(key), chain, transport: http(rpc) });
const owner = wallet(process.env.OWNER_PRIVATE_KEY);
const members = process.env.MEMBER_KEYS.split(',').map(wallet);
const trader = wallet(process.env.TRADER_PRIVATE_KEY);
const signer = privateKeyToAccount(process.env.CAPACITY_SIGNER_PRIVATE_KEY);
const engine = manifest.squadEngine;
const resolver = manifest.voteResolver;
const eventId = Number(process.argv[2] ?? 5);
const votes = (process.argv[3] ?? '0,0,1').split(',').map(Number);

async function send(account, label, tx) {
  const hash = await account.sendTransaction({ ...tx, account: account.account, chain });
  const receipt = await client.waitForTransactionReceipt({ hash });
  if (receipt.status !== 'success') throw new Error(`${label} reverted (${hash})`);
  console.log(`${label}: ${hash}`);
  return receipt;
}
const warp = async (seconds) => {
  await client.request({ method: 'evm_increaseTime', params: [seconds] });
  await client.request({ method: 'evm_mine', params: [] });
};

// 1. Event that the squad vote will resolve, closing in 10 minutes.
const now = (await client.getBlock()).timestamp;
const question = `Demo squad vote ${now}: does the pitch finish within three minutes?`;
await send(owner, `Define event #${eventId}`, {
  to: engine,
  data: encodeFunctionData({ abi: lopmmEngineAbi, functionName: 'defineEvent', args: [eventId, keccak256(stringToHex(question)), now + 600n, resolver] }),
});
await send(owner, 'Publish text', {
  to: manifest.registry,
  data: encodeFunctionData({ abi: vertigoRegistryAbi, functionName: 'setEventText', args: [engine, eventId, question] }),
});
const toAdd = [];
for (const m of members) {
  const already = await client.readContract({ address: manifest.registry, abi: vertigoRegistryAbi, functionName: 'isMember', args: [engine, m.account.address] });
  if (!already) toAdd.push(m.account.address);
}
if (toAdd.length) {
  await send(owner, `Add ${toAdd.length} members`, {
    to: manifest.registry,
    data: encodeFunctionData({ abi: vertigoRegistryAbi, functionName: 'addMembers', args: [engine, toAdd] }),
  });
}
await send(owner, 'Open vote', voteTransactions.open(resolver, engine, eventId, owner.account.address));

// 2. A position on the event, sized by amount (test collateral only: top up from the open mint).
const mintAbi = [{ type: 'function', name: 'mint', stateMutability: 'nonpayable', inputs: [{ type: 'address' }, { type: 'uint256' }], outputs: [] }];
const held = await client.readContract({ address: manifest.collateral, abi: erc20Abi, functionName: 'balanceOf', args: [trader.account.address] });
if (held < 10_000_000n) {
  await send(trader, 'Mint test collateral', {
    to: manifest.collateral,
    data: encodeFunctionData({ abi: mintAbi, functionName: 'mint', args: [trader.account.address, 100_000_000n] }),
  });
}
const block = await client.getBlock();
const voucher = {
  poolId: keccak256(stringToHex(engine.toLowerCase())),
  humanId: keccak256(stringToHex(`demo-human:${trader.account.address.toLowerCase()}`)),
  wallet: trader.account.address,
  tier: 1,
  epoch: String(block.timestamp / 86400n),
  maxSpend: '20000000',
  expiresAt: String(block.timestamp + 600n),
  nonce: String(BigInt(keccak256(stringToHex(`vote:${engine}:${block.number}`)))),
};
const signature = await signer.signTypedData({
  domain: { name: 'VertigoCapacity', version: '1', chainId, verifyingContract: manifest.gate },
  types: capacityTypes,
  primaryType: 'CapacityVoucher',
  message: { ...voucher, epoch: BigInt(voucher.epoch), maxSpend: BigInt(voucher.maxSpend), expiresAt: BigInt(voucher.expiresAt), nonce: BigInt(voucher.nonce) },
});
const quote = await quoteByAmount(client, engine, { legs: [{ eventId, yes: true }], amountUsdc: 3_000_000n, humanId: voucher.humanId, deadline: block.timestamp + 300n });
if (!quote.ok) throw new Error(quote.message);
const txs = buildAmountTrade(quote, { voucher, signature });
await send(trader, 'Approve', txs.approve);
await send(trader, `Buy Yes for ${quote.quote.total}`, txs.trade);

// 3. Close, propose Yes, challenge, vote, finalize.
await warp(601);
await send(owner, 'Propose Yes', voteTransactions.propose(resolver, engine, eventId, 1, 'ipfs://demo-recording'));
await send(members[0], 'Challenge', voteTransactions.challenge(resolver, engine, eventId, 'pitch ran over three minutes'));
for (const [i, outcome] of votes.entries()) {
  if (!members[i]) break;
  const state = await readVote(client, resolver, engine, eventId);
  if (state.finalizable) break;
  await send(members[i], `Member ${i + 1} votes ${['No', 'Yes', 'Void'][outcome]}`, voteTransactions.vote(resolver, engine, eventId, outcome));
}
let state = await readVote(client, resolver, engine, eventId);
if (!state.finalizable) {
  await warp(301);
  state = await readVote(client, resolver, engine, eventId);
}
console.log(`Tally yes/no/void ${state.tally.yes}/${state.tally.no}/${state.tally.void} of ${state.electorateSize}; finalizes to ${['No', 'Yes', 'Void'][state.finalizableOutcome]}`);
await send(owner, 'Finalize', voteTransactions.finalize(resolver, engine, eventId));

// 4. Claim per the voted outcome.
const [position] = (await readPositionsOf(client, engine, quote.snapshot.positions, trader.account.address, { fromBlock: BigInt(manifest.deployedAtBlock) }))
  .filter((p) => p.positionId === quote.positionId);
console.log(`Position #${position.positionId} ${position.status}, payout ${Number(position.payoutUsdc ?? 0n) / 1e6}`);
if (position.status === 'claimable') await send(trader, 'Claim', buildClaimTransaction(engine, position.positionId));
