import { encodeFunctionData, type Address, type Hex, type PublicClient } from 'viem';
import { squadVoteResolverAbi } from './abi.js';
import type { TransactionRequest } from './core.js';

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
