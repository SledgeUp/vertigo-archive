import {
  isAddress,
  zeroAddress,
  keccak256,
  stringToHex,
  type Address,
  type Hex,
} from "viem";
import {
  readVote,
  canVote,
  voteTransactions,
  lopmmEngineAbi,
  capacityGateAbi,
} from "@vertigo/protocol-client/core";
import { vertigoRegistryAbi } from "@vertigo/protocol-client/abi";
import { VertigoError } from "@vertigo/interfaces";
import { randomUUID } from "node:crypto";
import { LiveService, wire } from "./live";
import type { Session } from "./auth";
/**
 * Validates a direct proposal and returns its canonical outcome payload. Copied from the legacy
 * ENS helper package so direct proposals keep the same evidence rules without importing ENS code.
 */
export function encodeOutcomeRecord(record: {
  engine: Address;
  eventId: number;
  outcome: "YES" | "NO";
  evidence: string;
}) {
  if (
    !isAddress(record.engine) ||
    record.engine.toLowerCase() === zeroAddress ||
    !Number.isInteger(record.eventId) ||
    record.eventId < 0 ||
    record.eventId > 7 ||
    !["YES", "NO"].includes(record.outcome) ||
    !/^(https:\/\/|ipfs:\/\/|ar:\/\/)[!-~]+$/.test(record.evidence) ||
    /[;]/.test(record.evidence)
  )
    throw Error(
      "Invalid outcome record. Use Yes/No and an ASCII evidence URI without semicolons.",
    );
  const payload = `v1;engine=${record.engine.toLowerCase()};event=${record.eventId};outcome=${record.outcome};evidence=${record.evidence}`;
  if (payload.length > 256)
    throw Error("Outcome record exceeds 256 ASCII bytes.");
  return payload;
}
export function votingActions(v: any, wallet?: Address) {
  const active = v.supported && !v.info.resolved,
    now = Number(v.now),
    phase = v.vote.phase;
  return {
    open: !!(
      active &&
      wallet &&
      v.admin &&
      phase === "none" &&
      now < Number(v.info.closesAt) &&
      v.eligibleMembers.length >= 3
    ),
    propose: !!(
      active &&
      wallet &&
      phase === "open" &&
      wallet.toLowerCase() === v.vote.proposer.toLowerCase() &&
      now >= v.vote.closesAt &&
      now <= v.vote.proposeBy
    ),
    challenge: !!(
      active &&
      wallet &&
      phase === "proposed" &&
      v.eligibility.elector &&
      now <= v.vote.challengeBy
    ),
    vote: !!(
      active &&
      wallet &&
      phase === "challenged" &&
      v.eligibility.elector &&
      !v.eligibility.voted &&
      now <= v.vote.voteBy
    ),
    finalize: !!(active && wallet && v.vote.finalizable),
  };
}
export class VotingService {
  constructor(readonly live: LiveService) {}
  async view(engineId: string, eventId: unknown, wallet?: Address) {
    if (
      !Number.isInteger(eventId) ||
      Number(eventId) < 0 ||
      Number(eventId) > 7
    )
      throw new VertigoError("INVALID_EVENT", "Select an event from 0 to 7.");
    if (wallet && !isAddress(wallet))
      throw new VertigoError("INVALID_WALLET", "Invalid wallet.");
    await this.live.ready(engineId);
    const engine = this.live.engine(engineId),
      id = Number(eventId),
      client = this.live.client;
    const resolver = this.live.manifest.voteResolver;
    if (typeof resolver !== "string" || !isAddress(resolver))
      throw new VertigoError(
        "VOTING_UNAVAILABLE",
        "Voting is not configured.",
        503,
      );
    const [info] = await client.readContract({
      address: engine,
      abi: lopmmEngineAbi,
      functionName: "eventInfo",
      args: [id],
    });
    if (
      info.criteriaHash === "0x" + "00".repeat(32) ||
      info.resolver.toLowerCase() !== resolver.toLowerCase()
    )
      return {
        supported: false,
        reason:
          "This event is not assigned to the squad vote resolver. Create a new event with Squad voting selected.",
      };
    const registry = this.live.manifest.registry as Address;
    const [vote, block, members, admin, eligibility] = await Promise.all([
      readVote(client, resolver, engine, id),
      client.getBlock(),
      client.readContract({
        address: registry,
        abi: vertigoRegistryAbi,
        functionName: "members",
        args: [engine],
      }),
      wallet
        ? client.readContract({
            address: registry,
            abi: vertigoRegistryAbi,
            functionName: "isAdmin",
            args: [engine, wallet],
          })
        : false,
      wallet
        ? canVote(client, resolver, engine, id, wallet)
        : { elector: false, voted: false },
    ]);
    // Only expose eligible wallets/counts, never person identifiers.
    const eligibleMembers: Address[] = [];
    const seen = new Set<string>();
    if (vote.phase === "none") {
      const ids = await Promise.all(
        members.map((member) =>
          client.readContract({
            address: this.live.manifest.gate as Address,
            abi: capacityGateAbi,
            functionName: "humanOf",
            args: [member],
          }),
        ),
      );
      for (let i = 0; i < members.length; i++) {
        if (BigInt(ids[i]!) !== 0n && !seen.has(ids[i]!)) {
          seen.add(ids[i]!);
          eligibleMembers.push(members[i]!);
        }
      }
    }
    const proposalHash = keccak256(
      stringToHex(
        JSON.stringify({
          engine: engine.toLowerCase(),
          eventId: id,
          proposer: vote.proposer.toLowerCase(),
          proposedAt: vote.proposedAt,
          proposal: vote.proposal,
          evidence: vote.evidence,
        }),
      ),
    );
    const view = {
      supported: true,
      engine,
      eventId: id,
      resolver,
      info,
      vote,
      now: block.timestamp,
      admin,
      eligibility,
      eligibleMembers,
      proposalHash,
    };
    return wire({ ...view, actions: votingActions(view, wallet) });
  }
  async prepare(s: Session, b: any) {
    const v: any = await this.view(b?.engineId, b?.eventId, s.wallet);
    if (!v.supported) throw new VertigoError("VOTING_UNAVAILABLE", v.reason);
    if (
      !["open", "propose", "challenge", "vote", "finalize"].includes(b.action)
    )
      throw new VertigoError("INVALID_VOTE_ACTION", "Unknown voting action.");
    if (!v.actions[b.action])
      throw new VertigoError(
        "VOTE_ACTION_UNAVAILABLE",
        "Your role, the vote phase or its deadline does not allow this action. Refresh the vote.",
        403,
      );
    if (
      ["challenge", "vote"].includes(b.action) &&
      b.proposalHash !== v.proposalHash
    )
      throw new VertigoError(
        "PROPOSAL_CHANGED",
        "Review the current proposal before challenging or voting.",
      );
    let transaction;
    if (b.action === "open") {
      if (
        typeof b.proposer !== "string" ||
        !isAddress(b.proposer) ||
        b.proposer === zeroAddress
      )
        throw new VertigoError(
          "INVALID_PROPOSER",
          "Enter a nonzero proposer wallet.",
        );
      transaction = voteTransactions.open(
        v.resolver,
        v.engine,
        b.eventId,
        b.proposer,
      );
    } else if (b.action === "propose") {
      try {
        encodeOutcomeRecord({
          engine: v.engine,
          eventId: b.eventId,
          outcome:
            b.outcome === 1
              ? "YES"
              : b.outcome === 0
                ? "NO"
                : (undefined as any),
          evidence: b.evidence,
        });
      } catch {
        throw new VertigoError(
          "INVALID_PROPOSAL",
          "Choose Yes or No and a valid evidence URI.",
        );
      }
      transaction = voteTransactions.propose(
        v.resolver,
        v.engine,
        b.eventId,
        b.outcome,
        b.evidence,
      );
    } else if (b.action === "challenge") {
      if (
        typeof b.reason !== "string" ||
        !b.reason.trim() ||
        b.reason.length > 512
      )
        throw new VertigoError(
          "INVALID_REASON",
          "Give a reason of 1–512 characters.",
        );
      transaction = voteTransactions.challenge(
        v.resolver,
        v.engine,
        b.eventId,
        b.reason.trim(),
      );
    } else if (b.action === "vote") {
      if (!Number.isInteger(b.outcome) || b.outcome < 0 || b.outcome > 2)
        throw new VertigoError("INVALID_OUTCOME", "Choose No, Yes or Void.");
      transaction = voteTransactions.vote(
        v.resolver,
        v.engine,
        b.eventId,
        b.outcome,
      );
    } else
      transaction = voteTransactions.finalize(v.resolver, v.engine, b.eventId);
    await this.live.client.call({
      account: s.wallet,
      to: transaction.to,
      data: transaction.data,
    });
    const prepared = wire({
      id: randomUUID(),
      owner: s.wallet,
      engineId: b.engineId,
      eventId: b.eventId,
      action: b.action,
      transaction,
      expiresAt: Math.floor(Date.now() / 1000) + 180,
    });
    await this.live.store.set("vote-action", prepared.id, prepared);
    return prepared;
  }
  async confirm(s: Session, id: string, hash: Hex) {
    if (typeof hash !== "string" || !/^0x[0-9a-fA-F]{64}$/.test(hash))
      throw new VertigoError("INVALID_HASH", "Enter a transaction hash.");
    const saved = await this.live.store.get<any>("vote-action", id);
    if (!saved || saved.owner.toLowerCase() !== s.wallet.toLowerCase())
      throw new VertigoError(
        "ACTION_NOT_FOUND",
        "This voting action belongs to another wallet or is unavailable.",
        404,
      );
    const [tx, r] = await Promise.all([
      this.live.client.getTransaction({ hash }),
      this.live.client.getTransactionReceipt({ hash }),
    ]);
    if (
      tx.from.toLowerCase() !== s.wallet.toLowerCase() ||
      tx.to?.toLowerCase() !== saved.transaction.to.toLowerCase() ||
      tx.input.toLowerCase() !== saved.transaction.data.toLowerCase()
    )
      throw new VertigoError(
        "RECEIPT_MISMATCH",
        "The receipt does not match this voting action.",
      );
    if (r.status !== "success")
      throw new VertigoError(
        "VOTE_TRANSACTION_REVERTED",
        "The voting transaction reverted. Refresh the vote before trying again.",
      );
    await this.live.store.set("vote-receipt", hash, {
      hash,
      action: saved.action,
      engineId: saved.engineId,
      eventId: saved.eventId,
      block: r.blockNumber.toString(),
    });
    return {
      hash,
      action: saved.action,
      view: await this.view(saved.engineId, saved.eventId, s.wallet),
    };
  }
}
