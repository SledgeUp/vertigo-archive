// Live buy-then-sell on both venues of one engine (venueMode 2), on Sepolia or a fork of it:
// Uniswap v4 (buildUniswapTrade, then buildUniswapSell) and 1inch Aqua (buildAmountTrade, then
// buildAquaSell). Vouchers are signed the way the API issuer does, for a labelled demo human ID.
//
//   RPC_URL=... TRADER_PRIVATE_KEY=0x.. CAPACITY_SIGNER_PRIVATE_KEY=0x.. \
//   node scripts/demo-sell.mjs [engine] [amountTokens]        (after `pnpm build`)
import { readFileSync } from 'node:fs';
import { createPublicClient, createWalletClient, encodeFunctionData, erc20Abi, formatUnits, http, keccak256, stringToHex } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { capacityTypes } from '@vertigo/interfaces';
import {
  buildAmountTrade,
  buildAquaSell,
  buildUniswapSell,
  buildUniswapTrade,
  lopmmEngineAbi,
  quoteByAmount,
  quoteSell,
  readEngine,
  readVenue,
} from '../dist/engine.js';

const manifest = JSON.parse(readFileSync(new URL('../../../deployments/11155111.json', import.meta.url), 'utf8'));
const engine = process.argv[2] ?? manifest.squadEngine;
const amountUsdc = BigInt(Math.round(Number(process.argv[3] ?? '2') * 1e6));
const rpc = process.env.RPC_URL;
const client = createPublicClient({ transport: http(rpc) });
const chainId = await client.getChainId();
const chain = { id: chainId, name: 'sepolia', nativeCurrency: { name: 'ETH', symbol: 'ETH', decimals: 18 }, rpcUrls: { default: { http: [rpc] } } };
const trader = privateKeyToAccount(process.env.TRADER_PRIVATE_KEY);
const signer = privateKeyToAccount(process.env.CAPACITY_SIGNER_PRIVATE_KEY);
const wallet = createWalletClient({ account: trader, chain, transport: http(rpc) });
const usdc = (raw) => formatUnits(raw, 6);
const balance = () => client.readContract({ address: manifest.collateral, abi: erc20Abi, functionName: 'balanceOf', args: [trader.address] });

async function send(tx) {
  const hash = await wallet.sendTransaction({ to: tx.to, data: tx.data, value: tx.value ?? 0n });
  const receipt = await client.waitForTransactionReceipt({ hash });
  if (receipt.status !== 'success') throw new Error(`Transaction reverted: ${hash}`);
  return hash;
}

if ((await balance()) < 10_000_000n) {
  const mint = [{ type: 'function', name: 'mint', stateMutability: 'nonpayable', inputs: [{ type: 'address' }, { type: 'uint256' }], outputs: [] }];
  await send({ to: manifest.collateral, data: encodeFunctionData({ abi: mint, functionName: 'mint', args: [trader.address, 50_000_000n] }) });
}

const venue = await readVenue(client, engine);
if (venue.mode !== 2 || !venue.poolKey) throw new Error('Engine must be in dual-venue mode (2) with a Uniswap pool');
let eventId = -1;
const count = await client.readContract({ address: engine, abi: lopmmEngineAbi, functionName: 'eventCount' });
for (let id = 0; id < count && eventId < 0; id++) {
  const [info, state] = await client.readContract({ address: engine, abi: lopmmEngineAbi, functionName: 'eventInfo', args: [id] });
  if (info.criteriaHash !== `0x${'00'.repeat(32)}` && state === 0) eventId = id;
}
if (eventId < 0) throw new Error('No open event on this engine');
const humanId = keccak256(stringToHex(`demo-human:${trader.address.toLowerCase()}`));

async function voucherFor(salt) {
  const block = await client.getBlock();
  const voucher = {
    poolId: keccak256(stringToHex(engine.toLowerCase())),
    humanId,
    wallet: trader.address,
    tier: 1,
    epoch: block.timestamp / 86400n,
    maxSpend: 20_000_000n,
    expiresAt: block.timestamp + 600n,
    nonce: BigInt(keccak256(stringToHex(`${engine}:${trader.address}:${block.number}:${salt}`))),
  };
  const signature = await signer.signTypedData({
    domain: { name: 'VertigoCapacity', version: '1', chainId, verifyingContract: manifest.gate },
    types: capacityTypes,
    primaryType: 'CapacityVoucher',
    message: voucher,
  });
  return { voucher, signature, deadline: block.timestamp + 300n };
}

async function round(kind) {
  const { voucher, signature, deadline } = await voucherFor(kind);
  const result = await quoteByAmount(client, engine, { legs: [{ eventId, yes: true }], amountUsdc, humanId, deadline });
  if (!result.ok) throw new Error(`${result.reason}: ${result.message}`);
  const before = await balance();
  let buyHash;
  if (kind === 'uniswap') {
    const t = buildUniswapTrade(result, { voucher, signature }, { poolKey: venue.poolKey });
    await send(t.approvals.token);
    await send(t.approvals.permit2);
    buyHash = await send(t.trade);
  } else {
    const t = buildAmountTrade(result, { voucher, signature });
    await send(t.approve);
    buyHash = await send(t.trade);
  }
  const paid = before - (await balance());
  const id = result.positionId;
  const quote = await quoteSell(client, engine, id);
  if (!quote.ok) throw new Error(quote.reason);
  const snapshot = await readEngine(client, engine);
  const sellDeadline = (await client.getBlock()).timestamp + 300n;
  const s = kind === 'uniswap'
    ? buildUniswapSell({ engine, positions: snapshot.positions, collateral: snapshot.collateral, poolKey: venue.poolKey, positionId: id, refundUsdc: quote.refundUsdc, deadline: sellDeadline })
    : buildAquaSell({ router: snapshot.router, encodedOrder: snapshot.encodedOrder, positions: snapshot.positions, collateral: snapshot.collateral, positionId: id, stateVersion: quote.stateVersion, minRefundUsdc: quote.refundUsdc, deadline: sellDeadline });
  const mid = await balance();
  await send(s.approve);
  const sellHash = await send(s.trade);
  const received = (await balance()) - mid;
  return { venue: kind, eventId, positionId: id.toString(), paid: usdc(paid), refund: usdc(received), buy: buyHash, sell: sellHash };
}

const results = [await round('uniswap'), await round('oneinch')];
console.log(JSON.stringify({ engine, trader: trader.address, results }, null, 1));
