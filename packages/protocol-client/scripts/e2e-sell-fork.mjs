// End-to-end check of selling positions back on both venues against a local anvil fork of
// Sepolia: buy two single-event positions through the Uniswap builder, then sell one with the
// exact transactions buildUniswapSell returns and the other with buildAquaSell (1inch).
//   anvil --fork-url $SEPOLIA_RPC_URL --port 8546
//   DEPLOYER_PRIVATE_KEY=... node scripts/e2e-sell-fork.mjs   (after `pnpm build`)
// The deployer key is only used on the fork, to rotate the gate signer to a throwaway key.
import { createPublicClient, createTestClient, createWalletClient, http, keccak256, encodeAbiParameters, parseAbi } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { sepolia } from 'viem/chains';
import { readFileSync } from 'node:fs';
import { buildAquaSell, buildUniswapSell, buildUniswapTrade, capacityGateAbi, lopmmEngineAbi, quoteByAmount, quoteSell, readEngine, readSale, readVenue, vertigoPositionsAbi } from '../dist/engine.js';

const RPC = process.env.FORK_RPC ?? 'http://127.0.0.1:8546';
const manifest = JSON.parse(readFileSync(new URL('../../../deployments/11155111.json', import.meta.url), 'utf8'));
const engine = manifest.squadEngine;
const chain = { ...sepolia, rpcUrls: { default: { http: [RPC] } } };
const client = createPublicClient({ chain, transport: http(RPC) });
const testClient = createTestClient({ chain, mode: 'anvil', transport: http(RPC) });
const deployer = privateKeyToAccount(process.env.DEPLOYER_PRIVATE_KEY);
const signer = privateKeyToAccount(keccak256('0x01'));
const trader = privateKeyToAccount('0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80');
const wallet = (account) => createWalletClient({ account, chain, transport: http(RPC) });
const send = async (account, tx) => {
  const hash = await wallet(account).sendTransaction({ to: tx.to, data: tx.data, value: tx.value ?? 0n });
  const receipt = await client.waitForTransactionReceipt({ hash });
  if (receipt.status !== 'success') throw new Error(`reverted: ${hash}`);
  return receipt;
};

const gate = await client.readContract({ address: engine, abi: lopmmEngineAbi, functionName: 'gate' });
await testClient.setBalance({ address: deployer.address, value: 10n ** 18n });
await send(deployer, { to: gate, data: (await import('viem')).encodeFunctionData({ abi: capacityGateAbi, functionName: 'rotateSigner', args: [signer.address] }) });
const collateral = manifest.collateral;
await send(trader, { to: collateral, data: (await import('viem')).encodeFunctionData({ abi: parseAbi(['function mint(address,uint256)']), functionName: 'mint', args: [trader.address, 50_000_000n] }) });

let eventId = -1;
const count = await client.readContract({ address: engine, abi: lopmmEngineAbi, functionName: 'eventCount' });
for (let id = 0; id < count; id++) {
  const [info, state] = await client.readContract({ address: engine, abi: lopmmEngineAbi, functionName: 'eventInfo', args: [id] });
  if (info.criteriaHash !== `0x${'00'.repeat(32)}` && state === 0) { eventId = id; break; }
}
if (eventId < 0) throw new Error('No open Mumbai event');

const venue = await readVenue(client, engine);
if (!venue.poolKey) throw new Error('Engine has no Uniswap pool');
const poolId = await client.readContract({ address: gate, abi: capacityGateAbi, functionName: 'poolIdOf', args: [engine] });
const epoch = await client.readContract({ address: gate, abi: capacityGateAbi, functionName: 'currentEpoch' });
const erc20 = parseAbi(['function balanceOf(address) view returns (uint256)']);
let nonce = 1n;

async function buy() {
  const deadline = (await client.getBlock()).timestamp + 600n;
  const result = await quoteByAmount(client, engine, { legs: [{ eventId, yes: true }], amountUsdc: 2_000_000n, deadline });
  if (!result.ok) throw new Error(result.message);
  const voucher = {
    poolId, humanId: keccak256(encodeAbiParameters([{ type: 'address' }], [trader.address])), wallet: trader.address,
    tier: 1, epoch, maxSpend: 20_000_000n, expiresAt: deadline, nonce: nonce++,
  };
  const digest = await client.readContract({ address: gate, abi: capacityGateAbi, functionName: 'digest', args: [voucher] });
  const signature = await signer.sign({ hash: digest });
  const { approvals, trade } = buildUniswapTrade(result, { voucher, signature }, { poolKey: venue.poolKey });
  const id = await client.readContract({ address: result.snapshot.positions, abi: vertigoPositionsAbi, functionName: 'nextId' });
  await send(trader, approvals.token);
  await send(trader, approvals.permit2);
  await send(trader, trade);
  return { id, paid: result.totalPaymentUsdc };
}

async function sell(id, venueName) {
  const snapshot = await readEngine(client, engine);
  const quote = await quoteSell(client, engine, id);
  if (!quote.ok) throw new Error(quote.reason);
  const deadline = (await client.getBlock()).timestamp + 600n;
  const txs = venueName === 'uniswap'
    ? buildUniswapSell({ engine, positions: snapshot.positions, collateral, poolKey: venue.poolKey, positionId: id, refundUsdc: quote.refundUsdc, deadline })
    : buildAquaSell({ router: snapshot.router, encodedOrder: snapshot.encodedOrder, positions: snapshot.positions, collateral, positionId: id, stateVersion: quote.stateVersion, minRefundUsdc: quote.refundUsdc, deadline });
  const before = await client.readContract({ address: collateral, abi: erc20, functionName: 'balanceOf', args: [trader.address] });
  await send(trader, txs.approve);
  const receipt = await send(trader, txs.trade);
  const after = await client.readContract({ address: collateral, abi: erc20, functionName: 'balanceOf', args: [trader.address] });
  const sale = await readSale(client, snapshot.positions, id);
  return { venue: venueName, positionId: id.toString(), refund: quote.refundUsdc.toString(), received: (after - before).toString(), recorded: sale?.refundUsdc.toString(), gasUsed: receipt.gasUsed.toString() };
}

const a = await buy();
const b = await buy();
const results = [await sell(b.id, 'uniswap'), await sell(a.id, 'oneinch')];
console.log(JSON.stringify({ venueMode: venue.mode, eventId, paid: [a.paid.toString(), b.paid.toString()], sales: results }, null, 1));
for (const r of results) if (r.received !== r.refund || r.recorded !== r.refund) throw new Error(`sale mismatch on ${r.venue}`);
