// End-to-end LOPMM trade on a chain running DeployEngine (Sepolia or an anvil fork of it).
// Signs a capacity voucher the way the API issuer does, approves collateral, trades through the
// router, prints the onchain position token, and with --settle resolves and claims (anvil only).
// With --squad, the trader first creates and funds a squad engine through the factory and trades
// there instead of on the public engine.
//
//   RPC_URL=http://127.0.0.1:8545 TRADER_PRIVATE_KEY=0x.. CAPACITY_SIGNER_PRIVATE_KEY=0x.. \
//   RESOLVER_PRIVATE_KEY=0x.. tsx scripts/demo-trade.mjs [legs=0:Y,1:Y] [stepWad] [--settle] [--squad]
import { readFileSync } from 'node:fs';
import { createPublicClient, createWalletClient, encodeFunctionData, erc20Abi, formatUnits, http, keccak256, stringToHex } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { capacityTypes } from '@vertigo/interfaces';
import {
  buildApproveTransaction,
  buildClaimTransaction,
  buildCreateSquadTransaction,
  prepareTrade,
  readPosition,
  readQuote,
  readSquads,
  scenarioLabel,
  selectionFromLegs,
  lopmmEngineAbi,
  vertigoPositionsAbi,
} from '../dist/engine.js';

const mintAbi = [{ type: 'function', name: 'mint', stateMutability: 'nonpayable', inputs: [{ type: 'address' }, { type: 'uint256' }], outputs: [] }];

const args = process.argv.slice(2).filter((a) => !a.startsWith('--'));
const settle = process.argv.includes('--settle');
const squadMode = process.argv.includes('--squad');
const manifest = JSON.parse(
  readFileSync(process.env.MANIFEST_PATH ?? new URL('../../../deployments/local-11155111.json', import.meta.url), 'utf8'),
);
const rpc = process.env.RPC_URL ?? 'http://127.0.0.1:8545';
const client = createPublicClient({ transport: http(rpc) });
const chainId = await client.getChainId();
const chain = { id: chainId, name: 'vertigo', nativeCurrency: { name: 'ETH', symbol: 'ETH', decimals: 18 }, rpcUrls: { default: { http: [rpc] } } };
const trader = privateKeyToAccount(process.env.TRADER_PRIVATE_KEY);
const signer = privateKeyToAccount(process.env.CAPACITY_SIGNER_PRIVATE_KEY);
const wallet = createWalletClient({ account: trader, chain, transport: http(rpc) });
const usdc = (raw) => formatUnits(raw, 6);
const pct = (wad) => `${(Number(wad) / 1e16).toFixed(2)}%`;
const balanceOf = (who) => client.readContract({ address: manifest.collateral, abi: erc20Abi, functionName: 'balanceOf', args: [who] });

async function send(tx, account = wallet) {
  const hash = await account.sendTransaction(tx);
  const receipt = await client.waitForTransactionReceipt({ hash });
  if (receipt.status !== 'success') throw new Error(`Transaction reverted: ${hash}`);
  return receipt;
}

// Test collateral only: permissionless mint, never production collateral.
if ((await balanceOf(trader.address)) < 600_000_000n) {
  await send({ to: manifest.collateral, data: encodeFunctionData({ abi: mintAbi, functionName: 'mint', args: [trader.address, 1_000_000_000n] }) });
}

let engine = manifest.engine;
let closesAt = BigInt(manifest.eventsCloseAt);
if (squadMode) {
  const resolverAddress = privateKeyToAccount(process.env.RESOLVER_PRIVATE_KEY).address;
  closesAt = (await client.getBlock()).timestamp + 86_400n;
  const funding = 500_000_000n;
  const questions = ['Squad finishes the pitch within three minutes', 'Squad completes a fresh quote-trade-claim in five minutes', 'At least three people attend the demo'];
  await send(buildApproveTransaction(manifest.collateral, manifest.factory, funding));
  const receipt = await send(
    buildCreateSquadTransaction(manifest.factory, {
      name: 'Demo Squad',
      ensNode: '0x' + '00'.repeat(32),
      eventCount: 8,
      liquidityWad: 100n * 10n ** 18n,
      feeBps: 30,
      floorWad: 2n * 10n ** 16n,
      events: questions.map((q, eventId) => ({ eventId, criteriaHash: keccak256(stringToHex(q)), closesAt, resolver: resolverAddress })),
      funding,
    }),
  );
  const squads = await readSquads(client, manifest.factory);
  engine = squads[squads.length - 1].engine;
  console.log(`Created squad "${squads[squads.length - 1].name}" engine ${engine} (gas ${receipt.gasUsed}); ${squads.length} engines in factory`);
}

const legs = (args[0] ?? '0:Y,1:Y').split(',').map((part) => {
  const [id, side] = part.split(':');
  return { eventId: Number(id), yes: side?.toUpperCase() === 'Y' };
});
const selection = selectionFromLegs(legs);
const { probabilitiesWad, bounds } = await readQuote(client, engine, selection);
const step = args[1] ? BigInt(args[1]) : 10n ** 17n;
let requestedWad = bounds.currentWad + step;
if (requestedWad > BigInt(bounds.maximumWad)) requestedWad = BigInt(bounds.maximumWad);
console.log(`Chain ${chainId}, engine ${engine}`);
console.log(`Selection ${scenarioLabel(selection.side, selection.eventIds.length)} on events [${selection.eventIds}]`);
console.log(`Current ${pct(bounds.currentWad)} -> requested ${pct(requestedWad)}`);

// Issuer-equivalent voucher (packages/api/src/world.ts): pool = keccak(lowercase engine address).
const block = await client.getBlock();
const voucher = {
  poolId: keccak256(stringToHex(engine.toLowerCase())),
  humanId: keccak256(stringToHex(`demo-human:${trader.address.toLowerCase()}`)),
  wallet: trader.address,
  tier: 1,
  epoch: String(block.timestamp / 86400n),
  maxSpend: '20000000',
  expiresAt: String(block.timestamp + 600n),
  nonce: String(BigInt(keccak256(stringToHex(`${engine}:${trader.address}:${block.number}`)))),
};
const signature = await signer.signTypedData({
  domain: { name: 'VertigoCapacity', version: '1', chainId, verifyingContract: manifest.gate },
  types: capacityTypes,
  primaryType: 'CapacityVoucher',
  message: { ...voucher, epoch: BigInt(voucher.epoch), maxSpend: BigInt(voucher.maxSpend), expiresAt: BigInt(voucher.expiresAt), nonce: BigInt(voucher.nonce) },
});

const prepared = await prepareTrade(client, engine, {
  legs,
  requestedWad,
  authorization: { voucher, signature },
  deadline: block.timestamp + 300n,
});
await send(buildApproveTransaction(prepared.snapshot.collateral, prepared.snapshot.router, prepared.preview.totalPaymentUsdc));
const quoted = await client.call({ account: trader.address, ...prepared.quote });
console.log(`Router quote ok (${quoted.data?.length ?? 0} bytes); paying ${usdc(prepared.preview.totalPaymentUsdc)} incl. fee ${usdc(prepared.preview.feeUsdc)}`);
const receipt = await send(prepared.transaction);
console.log(`Trade tx ${receipt.transactionHash} (gas ${receipt.gasUsed})`);

// Load-balanced public RPCs can lag a block behind the receipt; retry the read briefly.
let position;
for (let attempt = 0; ; attempt++) {
  try {
    position = await readPosition(client, prepared.snapshot.positions, prepared.positionId);
    break;
  } catch (error) {
    if (attempt >= 5) throw error;
    await new Promise((resolve) => setTimeout(resolve, 2000));
  }
}
console.log(`Position #${position.positionId} owned by ${position.owner}`);
for (let p = 0; p < position.payoutsWad.length; p++) {
  console.log(`  ${scenarioLabel(p, position.eventIds.length)}  payout ${usdc(position.payoutsWad[p] / 10n ** 12n)}`);
}
const uri = await client.readContract({ address: prepared.snapshot.positions, abi: vertigoPositionsAbi, functionName: 'tokenURI', args: [position.positionId] });
console.log('tokenURI JSON:', Buffer.from(uri.split(',')[1], 'base64').toString());

if (settle) {
  const resolver = createWalletClient({ account: privateKeyToAccount(process.env.RESOLVER_PRIVATE_KEY), chain, transport: http(rpc) });
  await client.request({ method: 'evm_setNextBlockTimestamp', params: [Number(closesAt)] });
  await client.request({ method: 'evm_mine', params: [] });
  const outcomes = (process.env.OUTCOMES ?? '1,1,0').split(',').map(Number);
  for (const [eventId, outcome] of outcomes.entries()) {
    await send({ to: engine, data: encodeFunctionData({ abi: lopmmEngineAbi, functionName: 'resolve', args: [eventId, outcome] }) }, resolver);
  }
  const before = await balanceOf(trader.address);
  const claim = await send(buildClaimTransaction(engine, position.positionId));
  const after = await balanceOf(trader.address);
  console.log(`Resolved outcomes [${outcomes}]; claim tx ${claim.transactionHash} paid ${usdc(after - before)}`);
}
