import { encodeFunctionData, keccak256, stringToHex, type Address, type Hex, type PublicClient } from 'viem';
import { lopmmEngineAbi, squadVoteResolverAbi } from './abi.js';
import type { TransactionRequest } from './engine.js';

export { squadVoteResolverAbi };

export const VOTE_PHASES = ['none', 'open', 'proposed', 'challenged', 'finalized'] as const;
export type VotePhase = (typeof VOTE_PHASES)[number];

/** Subjective-event vote state with derived deadlines (unix seconds). */
export async function readVote(client: PublicClient, resolver: Address, engine: Address, eventId: number) {
  const [vote, electorate, [ready, readyOutcome], windows] = await Promise.all([
    client.readContract({ address: resolver, abi: squadVoteResolverAbi, functionName: 'voteOf', args: [engine, eventId] }),
    client.readContract({ address: resolver, abi: squadVoteResolverAbi, functionName: 'electorate', args: [engine, eventId] }),
    client.readContract({ address: resolver, abi: squadVoteResolverAbi, functionName: 'finalizable', args: [engine, eventId] }),
    Promise.all([
      client.readContract({ address: resolver, abi: squadVoteResolverAbi, functionName: 'PROPOSAL_WINDOW' }),
      client.readContract({ address: resolver, abi: squadVoteResolverAbi, functionName: 'CHALLENGE_WINDOW' }),
      client.readContract({ address: resolver, abi: squadVoteResolverAbi, functionName: 'VOTE_WINDOW' }),
    ]),
  ]);
  const [proposalWindow, challengeWindow, voteWindow] = windows.map(Number) as [number, number, number];
  const phase = VOTE_PHASES[vote.phase] ?? 'none';
  return {
    phase,
    proposer: vote.proposer,
    electorate: [...electorate],
    electorateSize: vote.electorateSize,
    closesAt: Number(vote.closesAt),
    proposeBy: Number(vote.closesAt) + proposalWindow,
    proposal: phase === 'open' || phase === 'none' ? null : vote.proposal,
    evidence: vote.evidence,
    proposedAt: Number(vote.proposedAt),
    challengeBy: vote.proposedAt ? Number(vote.proposedAt) + challengeWindow : null,
    challenger: vote.challengedAt ? vote.challenger : null,
    challengeReason: vote.challengeReason,
    voteBy: vote.challengedAt ? Number(vote.challengedAt) + voteWindow : null,
    tally: { no: vote.tally[0], yes: vote.tally[1], void: vote.tally[2] },
    /** Votes needed for a strict majority of the whole electorate. */
    majority: Math.floor(vote.electorateSize / 2) + 1,
    finalizable: ready,
    finalizableOutcome: ready ? readyOutcome : null,
    outcome: phase === 'finalized' ? vote.outcome : null,
  };
}

export async function canVote(client: PublicClient, resolver: Address, engine: Address, eventId: number, wallet: Address) {
  const key = await client.readContract({ address: resolver, abi: squadVoteResolverAbi, functionName: 'keyOf', args: [engine, eventId] });
  const [elector, voted] = await Promise.all([
    client.readContract({ address: resolver, abi: squadVoteResolverAbi, functionName: 'isElector', args: [key, wallet] }),
    client.readContract({ address: resolver, abi: squadVoteResolverAbi, functionName: 'hasVoted', args: [key, wallet] }),
  ]);
  return { elector, voted };
}

const call = (resolver: Address, data: `0x${string}`): TransactionRequest => ({ to: resolver, data, value: 0n });

export const voteTransactions = {
  open: (resolver: Address, engine: Address, eventId: number, proposer: Address) =>
    call(resolver, encodeFunctionData({ abi: squadVoteResolverAbi, functionName: 'openVote', args: [engine, eventId, proposer] })),
  propose: (resolver: Address, engine: Address, eventId: number, outcome: 0 | 1, evidence: string) =>
    call(resolver, encodeFunctionData({ abi: squadVoteResolverAbi, functionName: 'propose', args: [engine, eventId, outcome, evidence] })),
  challenge: (resolver: Address, engine: Address, eventId: number, reason: string) =>
    call(resolver, encodeFunctionData({ abi: squadVoteResolverAbi, functionName: 'challenge', args: [engine, eventId, reason] })),
  vote: (resolver: Address, engine: Address, eventId: number, outcome: 0 | 1 | 2) =>
    call(resolver, encodeFunctionData({ abi: squadVoteResolverAbi, functionName: 'vote', args: [engine, eventId, outcome] })),
  finalize: (resolver: Address, engine: Address, eventId: number) =>
    call(resolver, encodeFunctionData({ abi: squadVoteResolverAbi, functionName: 'finalize', args: [engine, eventId] })),
  /** Imports the proposer's signed ENS outcome. Anyone may send it; it cannot change the outcome. */
  proposeFromEns: (resolver: Address, engine: Address, eventId: number) =>
    call(resolver, encodeFunctionData({ abi: squadVoteResolverAbi, functionName: 'proposeFromEns', args: [engine, eventId] })),
  /** One-time binding of a squad engine to its DNS-encoded name; must hash to the factory ensNode. */
  registerEnsName: (resolver: Address, engine: Address, dnsName: Hex) =>
    call(resolver, encodeFunctionData({ abi: squadVoteResolverAbi, functionName: 'registerEnsName', args: [engine, dnsName] })),
};

// ---------------------------------------------------------------- ENS outcome (resolver v2)

export const ENS_OUTCOME_KEY = 'org.vertigo.outcome';
export const ENS_OUTCOME_SIGNATURE_KEY = 'org.vertigo.outcome.signature';

/** EIP-712 schema the designated proposer signs. Frozen: see docs/ENS_OUTCOME_SIGNATURE.md. */
export const ensOutcomeTypes = {
  EnsOutcome: [
    { name: 'engine', type: 'address' },
    { name: 'eventId', type: 'uint8' },
    { name: 'eventNode', type: 'bytes32' },
    { name: 'criteriaHash', type: 'bytes32' },
    { name: 'closesAt', type: 'uint64' },
    { name: 'payloadHash', type: 'bytes32' },
    { name: 'deadline', type: 'uint64' },
  ],
} as const;

export const ensOutcomeDomain = (chainId: number, resolver: Address) =>
  ({ name: 'VertigoEnsOutcome', version: '1', chainId, verifyingContract: resolver }) as const;

/** Everything a UI needs to publish a proposal for one event, read from the resolver and engine. */
export async function readEnsOutcomeContext(client: PublicClient, resolver: Address, engine: Address, eventId: number) {
  const [chainId, dnsName, vote, [info], proposalWindow] = await Promise.all([
    client.getChainId(),
    client.readContract({ address: resolver, abi: squadVoteResolverAbi, functionName: 'eventNameOf', args: [engine, eventId] }),
    client.readContract({ address: resolver, abi: squadVoteResolverAbi, functionName: 'voteOf', args: [engine, eventId] }),
    client.readContract({ address: engine, abi: lopmmEngineAbi, functionName: 'eventInfo', args: [eventId] }),
    client.readContract({ address: resolver, abi: squadVoteResolverAbi, functionName: 'PROPOSAL_WINDOW' }),
  ]);
  return {
    chainId,
    resolver,
    engine,
    eventId,
    /** DNS wire-format `event<id>.<squad>`: pass to the ENS resolver's setText(bytes,string,string). */
    dnsName,
    eventNode: dnsNamehash(dnsName),
    criteriaHash: info.criteriaHash,
    closesAt: BigInt(info.closesAt),
    proposer: vote.proposer,
    phase: VOTE_PHASES[vote.phase] ?? 'none',
    /** Latest deadline the contract accepts. */
    maxDeadline: BigInt(info.closesAt) + BigInt(proposalWindow),
  };
}

/** ENS namehash of a DNS wire-format name, computed exactly like the contract. */
export function dnsNamehash(dnsName: Hex): Hex {
  const bytes = Buffer.from(dnsName.slice(2), 'hex');
  const labels: Buffer[] = [];
  for (let i = 0; bytes[i] !== 0; i += 1 + bytes[i]!) {
    if (bytes[i] === undefined) throw new Error('Malformed DNS name.');
    labels.push(bytes.subarray(i + 1, i + 1 + bytes[i]!));
  }
  let node: Hex = `0x${'00'.repeat(32)}`;
  for (const label of labels.reverse()) node = keccak256(`${node}${keccak256(label).slice(2)}`);
  return node;
}

export type EnsOutcomeContext = Awaited<ReturnType<typeof readEnsOutcomeContext>>;

/** Typed data for `signTypedData`, bound to the exact org.vertigo.outcome payload string. */
export function ensOutcomeTypedData(context: EnsOutcomeContext, payload: string, deadline: bigint) {
  if (deadline > context.maxDeadline) throw new Error('Deadline is later than the proposal window allows.');
  return {
    domain: ensOutcomeDomain(context.chainId, context.resolver),
    types: ensOutcomeTypes,
    primaryType: 'EnsOutcome' as const,
    message: {
      engine: context.engine,
      eventId: context.eventId,
      eventNode: context.eventNode,
      criteriaHash: context.criteriaHash,
      closesAt: context.closesAt,
      payloadHash: keccak256(stringToHex(payload)),
      deadline,
    },
  };
}

/** Canonical org.vertigo.outcome.signature value: decimal deadline, lowercase hex signature. */
export function encodeEnsSignatureRecord(deadline: bigint, signature: Hex) {
  if (deadline < 0n || deadline >= 2n ** 64n) throw new Error('Deadline must be a uint64.');
  if (!/^0x([0-9a-fA-F]{2})+$/.test(signature)) throw new Error('Signature must be hex bytes.');
  return `v1;deadline=${deadline.toString()};signature=${signature.toLowerCase()}`;
}

/** Dry run of proposeFromEns: what would be imported now, or the contract's reason it would not. */
export async function previewEnsProposal(client: PublicClient, resolver: Address, engine: Address, eventId: number) {
  try {
    const [outcome, evidence, snapshot] = await client.readContract({
      address: resolver,
      abi: squadVoteResolverAbi,
      functionName: 'previewEnsProposal',
      args: [engine, eventId],
    });
    return { ok: true as const, outcome: outcome as 0 | 1, evidence, snapshot };
  } catch (error) {
    const name = (error as { cause?: { data?: { errorName?: string } } }).cause?.data?.errorName;
    return { ok: false as const, reason: name ?? (error as Error).message.split('\n')[0] };
  }
}
