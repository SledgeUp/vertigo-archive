// Seeds real trading activity on the live engines with clearly labelled demo traders.
//
// Real trades need a CapacityGate voucher. For a short window this script rotates the gate signer
// (the deployer owns the gate) to a script-held key, runs ROUNDS of parallel trades from WALLETS
// demo wallets through the same quoteByAmount + buildAmountTrade path the app uses (1inch Aqua /
// SwapVM), then ALWAYS rotates the signer back to the original value, even on failure.
//
// Demo traders: deterministic keys derived from the deployer key (never printed), synthetic human
// IDs keccak256("vertigo-demo-trader:<i>"). They are documented as seeded demo traders, not World
// ID verifications. Each wallet trades each engine at most once, so every per-pool cap holds.
//
//   DEPLOYER_PRIVATE_KEY=... SEED_RPC=<rpc> node scripts/seed-activity.mjs   (after `pnpm build`)
//   Optional: WALLETS (default 10), ROUNDS (default 6), FUND_ETH (default 0.002).
import {
  createPublicClient, createWalletClient, encodeFunctionData, encodePacked, http, keccak256,
  parseAbi, parseEther, toHex,
} from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { sepolia } from 'viem/chains';
import { readFileSync } from 'node:fs';
import {
  buildAmountTrade, capacityGateAbi, lopmmEngineAbi, quoteByAmount, vertigoFactoryAbi,
} from '../dist/engine.js';

const RPC = process.env.SEED_RPC;
if (!RPC) throw new Error('Set SEED_RPC');
const KEY = process.env.DEPLOYER_PRIVATE_KEY;
const WALLETS = Number(process.env.WALLETS ?? 10);
const ROUNDS = Number(process.env.ROUNDS ?? 6);
const FUND = parseEther(process.env.FUND_ETH ?? '0.002');
const SKIP = new Set(['Internet Pulse', 'Culture Club']); // squads created by others

const manifest = JSON.parse(readFileSync(new URL('../../../deployments/11155111.json', import.meta.url), 'utf8'));
const chain = { ...sepolia, rpcUrls: { default: { http: [RPC] } } };
const client = createPublicClient({ chain, transport: http(RPC, { retryCount: 6, retryDelay: 600, batch: { wait: 20 } }), batch: { multicall: { wait: 20 } } });
const RESTORE_RPCS = [RPC, 'https://ethereum-sepolia-rpc.publicnode.com', 'https://sepolia.gateway.tenderly.co'];
const OFFSET = Number(process.env.ROUND_OFFSET ?? 0);
const deployer = privateKeyToAccount(KEY);
const signer = privateKeyToAccount(keccak256(encodePacked(['bytes32', 'string'], [KEY, 'vertigo-seed-signer'])));
const traders = Array.from({ length: WALLETS }, (_, i) =>
  privateKeyToAccount(keccak256(encodePacked(['bytes32', 'string', 'uint256'], [KEY, 'vertigo-demo-trader', BigInt(i)]))),
);
const humanOf = (i) => keccak256(toHex(`vertigo-demo-trader:${i}`));
const erc20 = parseAbi(['function mint(address,uint256)', 'function approve(address,uint256) returns (bool)', 'function allowance(address,address) view returns (uint256)', 'function balanceOf(address) view returns (uint256)']);
const registryAbi = parseAbi(['function addMembers(address engine, address[] members)', 'function isMember(address engine, address member) view returns (bool)']);

async function send(account, tx, label) {
  for (let attempt = 0; attempt < 4; attempt++) {
    try {
      const wallet = createWalletClient({ account, chain, transport: http(RPC) });
      const hash = await wallet.sendTransaction({ to: tx.to, data: tx.data, value: tx.value ?? 0n });
      const receipt = await client.waitForTransactionReceipt({ hash, timeout: 120_000 });
      if (receipt.status !== 'success') throw new Error(`${label} reverted ${hash}`);
      return hash;
    } catch (e) {
      const msg = String(e.shortMessage ?? e.message);
      if (attempt < 3 && /nonce|replacement|underpriced|timeout|fetch/i.test(msg)) {
        await new Promise((r) => setTimeout(r, 4000));
        continue;
      }
      throw e;
    }
  }
}

const rand = (seed) => {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32);
};

async function openEvents(engine) {
  const count = await client.readContract({ address: engine, abi: lopmmEngineAbi, functionName: 'eventCount' });
  const ids = [];
  for (let id = 0; id < count; id++) {
    const [info, state] = await client.readContract({ address: engine, abi: lopmmEngineAbi, functionName: 'eventInfo', args: [id] });
    if (info.criteriaHash !== `0x${'00'.repeat(32)}` && state === 0) ids.push(id);
  }
  return ids;
}

let nonceCounter = BigInt(Date.now()) * 1000n;
async function trade(engine, i, legs, amountUsdc) {
  const gate = manifest.gate;
  const trader = traders[i];
  const block = await client.getBlock();
  const deadline = block.timestamp + 600n;
  const result = await quoteByAmount(client, engine, { legs, amountUsdc, humanId: humanOf(i), deadline });
  if (!result.ok) return { skipped: result.reason };
  const voucher = {
    poolId: await client.readContract({ address: gate, abi: capacityGateAbi, functionName: 'poolIdOf', args: [engine] }),
    humanId: humanOf(i), wallet: trader.address, tier: 1,
    epoch: await client.readContract({ address: gate, abi: capacityGateAbi, functionName: 'currentEpoch' }),
    maxSpend: 20_000_000n, expiresAt: deadline, nonce: nonceCounter++,
  };
  const digest = await client.readContract({ address: gate, abi: capacityGateAbi, functionName: 'digest', args: [voucher] });
  const signature = await signer.sign({ hash: digest });
  const { trade: tx } = buildAmountTrade(result, { voucher, signature });
  const hash = await send(trader, tx, 'trade');
  return { hash, paid: result.quote.total };
}

async function main() {
  const factory = manifest.factory;
  const count = await client.readContract({ address: factory, abi: vertigoFactoryAbi, functionName: 'squadCount' });
  const engines = [];
  for (let i = 0n; i < count; i++) {
    const s = await client.readContract({ address: factory, abi: vertigoFactoryAbi, functionName: 'squadAt', args: [i] });
    if (SKIP.has(s.name)) continue;
    const events = await openEvents(s.engine);
    if (events.length) engines.push({ name: s.name, engine: s.engine, events, promotional: s.promotional });
  }
  if (WALLETS > engines.length) throw new Error(`WALLETS must be <= ${engines.length} engines`);
  if (ROUNDS > engines.length) throw new Error(`ROUNDS must be <= ${engines.length} engines`);
  console.log(`engines ${engines.length}, wallets ${WALLETS}, rounds ${ROUNDS}`);

  // Fund demo wallets (gas + test collateral) and approve the 1inch router once. Gas budget scales
  // with the network gas price: about 2.5M gas per trade plus setup, with headroom.
  const gasPrice = await client.getGasPrice();
  const need = FUND > gasPrice * 3_000_000n * BigInt(ROUNDS + 3) * 2n ? FUND : gasPrice * 3_000_000n * BigInt(ROUNDS + 3) * 2n;
  for (const t of traders) {
    const balance = await client.getBalance({ address: t.address });
    if (balance < (need * 3n) / 4n) {
      await send(deployer, { to: t.address, value: need - balance, data: '0x' }, 'fund');
    }
    if ((await client.readContract({ address: manifest.collateral, abi: erc20, functionName: 'balanceOf', args: [t.address] })) < 50_000_000n) {
      await send(t, { to: manifest.collateral, data: encodeFunctionData({ abi: erc20, functionName: 'mint', args: [t.address, 200_000_000n] }) }, 'mint');
    }
    if ((await client.readContract({ address: manifest.collateral, abi: erc20, functionName: 'allowance', args: [t.address, manifest.router] })) < 100_000_000n) {
      await send(t, { to: manifest.collateral, data: encodeFunctionData({ abi: erc20, functionName: 'approve', args: [manifest.router, 2n ** 255n] }) }, 'approve');
    }
  }
  console.log('wallets funded');

  // Demo traders join the squads they trade in (registry members), so squads show real members.
  if (manifest.registry) {
    for (const e of engines) {
      if (e.promotional) continue;
      const missing = [];
      for (const t of traders) {
        if (!(await client.readContract({ address: manifest.registry, abi: registryAbi, functionName: 'isMember', args: [e.engine, t.address] }))) missing.push(t.address);
      }
      if (missing.length) await send(deployer, { to: manifest.registry, data: encodeFunctionData({ abi: registryAbi, functionName: 'addMembers', args: [e.engine, missing] }) }, 'addMembers');
    }
    console.log('members added');
  }

  const original = await client.readContract({ address: manifest.gate, abi: capacityGateAbi, functionName: 'signer' });
  console.log(`gate signer ${original} -> seed signer`);
  await send(deployer, { to: manifest.gate, data: encodeFunctionData({ abi: capacityGateAbi, functionName: 'rotateSigner', args: [signer.address] }) }, 'rotate');
  const done = [];
  try {
    for (let r = 0; r < ROUNDS; r++) {
      const jobs = traders.map(async (_, i) => {
        const e = engines[(i + r + OFFSET) % engines.length];
        const rng = rand((i + 1) * 7919 + (r + OFFSET) * 104729);
        const pick = () => e.events[Math.floor(rng() * e.events.length)];
        const first = pick();
        let legs = [{ eventId: first, yes: rng() < 0.6 }];
        if (e.events.length > 1 && rng() < 0.3) {
          let second = pick();
          for (let k = 0; k < 4 && second === first; k++) second = pick();
          if (second !== first) legs.push({ eventId: second, yes: rng() < 0.55 });
        }
        legs.sort((a, b) => a.eventId - b.eventId);
        const amount = BigInt(Math.round((1.5 + rng() * 4.5) * 1e6));
        for (let attempt = 0; attempt < 3; attempt++) {
          try {
            const res = await trade(e.engine, i, legs, amount);
            done.push({ round: r, squad: e.name, wallet: i, legs, ...res });
            return;
          } catch (err) {
            const msg = String(err.shortMessage ?? err.message);
            if (attempt < 2 && /StaleState|stale|0x5c4cd3b5|disagrees/i.test(msg)) continue;
            done.push({ round: r, squad: e.name, wallet: i, error: msg.slice(0, 120) });
            return;
          }
        }
      });
      await Promise.all(jobs);
      console.log(`round ${r + 1}/${ROUNDS}: ${done.filter((d) => d.round === r && d.hash).length} trades`);
    }
  } finally {
    // Restore the original signer no matter what: retry across several RPCs until it reads back.
    let restored = false;
    for (let attempt = 0; attempt < 12 && !restored; attempt++) {
      const rpc = RESTORE_RPCS[attempt % RESTORE_RPCS.length];
      try {
        const c = createPublicClient({ chain, transport: http(rpc) });
        const w = createWalletClient({ account: deployer, chain, transport: http(rpc) });
        const current = await c.readContract({ address: manifest.gate, abi: capacityGateAbi, functionName: 'signer' });
        if (current.toLowerCase() !== original.toLowerCase()) {
          const hash = await w.sendTransaction({ to: manifest.gate, data: encodeFunctionData({ abi: capacityGateAbi, functionName: 'rotateSigner', args: [original] }) });
          await c.waitForTransactionReceipt({ hash, timeout: 120_000 });
        }
        const now = await c.readContract({ address: manifest.gate, abi: capacityGateAbi, functionName: 'signer' });
        restored = now.toLowerCase() === original.toLowerCase();
        console.log(`gate signer restored: ${now} ${restored ? 'OK' : 'MISMATCH'} via ${rpc}`);
      } catch (e) {
        console.log(`restore attempt ${attempt + 1} failed via ${rpc}: ${String(e.shortMessage ?? e.message).slice(0, 80)}`);
        await new Promise((r) => setTimeout(r, 3000));
      }
    }
    if (!restored) console.log('!!! GATE SIGNER NOT RESTORED: run cast send gate rotateSigner(original) now');
  }
  const ok = done.filter((d) => d.hash);
  console.log(JSON.stringify({
    trades: ok.length,
    skipped: done.filter((d) => d.skipped).length,
    errors: done.filter((d) => d.error).map((d) => `${d.squad}: ${d.error}`),
    sample: ok.slice(0, 5).map((d) => `${d.squad} ${d.legs.map((l) => `${l.eventId}${l.yes ? 'Y' : 'N'}`).join('+')} ${d.paid} ${d.hash}`),
  }, null, 1));
}

await main();
