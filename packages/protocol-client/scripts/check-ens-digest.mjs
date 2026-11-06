// Read-only: checks that ensOutcomeTypedData (what a wallet signs) hashes to the digest the live
// SquadVoteResolver verifies, for Mumbai event 2. RPC_URL=... node scripts/check-ens-digest.mjs
import { createPublicClient, http, hashTypedData, keccak256, stringToHex } from 'viem';
import { readEnsOutcomeContext, ensOutcomeTypedData, squadVoteResolverAbi } from '../dist/engine.js';
const client = createPublicClient({ transport: http(process.env.RPC_URL ?? 'https://sepolia.gateway.tenderly.co') });
const resolver = '0x4b76EE3DeA8e937676f28ea0384c1d5f03Cd70B8', engine = '0xe527Fe4c9c0A3967f613AA80B7861A366DA54338';
const ctx = await readEnsOutcomeContext(client, resolver, engine, 2);
const payload = `v1;engine=${engine.toLowerCase()};event=2;outcome=YES;evidence=https://ethglobal.com/events/mumbai`;
const deadline = ctx.maxDeadline;
const ts = hashTypedData(ensOutcomeTypedData(ctx, payload, deadline));
const block = await client.getBlockNumber();
const sol = await client.readContract({ address: resolver, abi: squadVoteResolverAbi, functionName: 'ensOutcomeDigest', args: [engine, 2, keccak256(stringToHex(payload)), deadline], blockNumber: block });
console.log(JSON.stringify({ block: block.toString(), eventNode: ctx.eventNode, criteriaHash: ctx.criteriaHash, closesAt: ctx.closesAt.toString(), deadline: deadline.toString(), payload, typescriptDigest: ts, contractDigest: sol, match: ts === sol }, null, 2));
