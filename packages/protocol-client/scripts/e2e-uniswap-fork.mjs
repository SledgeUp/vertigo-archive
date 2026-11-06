// End-to-end check of the Uniswap v4 venue against a local anvil fork of Sepolia: quote with
// quoteByAmount, sign a capacity voucher with a fork-only signer, then send the exact
// transactions buildUniswapTrade returns (Permit2 approvals + Universal Router V4_SWAP).
//   anvil --fork-url $SEPOLIA_RPC_URL --port 8546
//   DEPLOYER_PRIVATE_KEY=... node scripts/e2e-uniswap-fork.mjs   (after `pnpm build`)
// The deployer key is only used on the fork, to rotate the gate signer to a throwaway key.
import { createPublicClient, createTestClient, createWalletClient, http, keccak256, encodeAbiParameters, parseAbi } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { sepolia } from 'viem/chains';
import { readFileSync } from 'node:fs';
import { buildUniswapTrade, capacityGateAbi, lopmmEngineAbi, quoteByAmount, readVenue, vertigoPositionsAbi } from '../dist/engine.js';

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

const block = await client.getBlock();
const deadline = block.timestamp + 600n;
const result = await quoteByAmount(client, engine, { legs: [{ eventId, yes: true }], amountUsdc: 2_000_000n, deadline });
if (!result.ok) throw new Error(result.message);
const humanId = keccak256(encodeAbiParameters([{ type: 'address' }], [trader.address]));
const voucher = {
  poolId: await client.readContract({ address: gate, abi: capacityGateAbi, functionName: 'poolIdOf', args: [engine] }),
  humanId, wallet: trader.address, tier: 1,
  epoch: await client.readContract({ address: gate, abi: capacityGateAbi, functionName: 'currentEpoch' }),
  maxSpend: 20_000_000n, expiresAt: deadline, nonce: 1n,
};
const digest = await client.readContract({ address: gate, abi: capacityGateAbi, functionName: 'digest', args: [voucher] });
const signature = await signer.sign({ hash: digest });

const venue = await readVenue(client, engine);
if (!venue.poolKey) throw new Error('Engine has no Uniswap pool');
const { approvals, trade } = buildUniswapTrade(result, { voucher, signature }, { poolKey: venue.poolKey });
const positions = result.snapshot.positions;
const nextId = await client.readContract({ address: positions, abi: vertigoPositionsAbi, functionName: 'nextId' });
await send(trader, approvals.token);
await send(trader, approvals.permit2);
const receipt = await send(trader, trade);
const owner = await client.readContract({ address: positions, abi: vertigoPositionsAbi, functionName: 'ownerOf', args: [nextId] });
console.log(JSON.stringify({
  venue: venue.mode, eventId, paid: result.quote.total, positionId: nextId.toString(),
  ownerIsTrader: owner.toLowerCase() === trader.address.toLowerCase(), gasUsed: receipt.gasUsed.toString(), to: trade.to,
}, null, 1));
