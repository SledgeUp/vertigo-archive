import {
  decodeAbiParameters,
  encodeFunctionData,
  parseAbi,
  isAddress,
  hashTypedData,
  keccak256,
  stringToHex,
  type Address,
  type Hex,
} from "viem";
import {
  readEnsOutcomeContext,
  ensOutcomeTypedData,
  encodeEnsSignatureRecord,
  previewEnsProposal,
  readVote,
  squadVoteResolverAbi,
  voteTransactions,
} from "@vertigo/protocol-client/engine";
import { encodeOutcomeRecord, extendedResolverAbi } from "@vertigo/ens";
import { VertigoError } from "@vertigo/interfaces";
import { LiveService, wire } from "./live";
import type { Session } from "./auth";
const setter = parseAbi([
  "function setText(bytes name,string key,string value)",
]);
const routing = parseAbi([
  "function findResolver(bytes name) view returns(address resolver,bytes32 node,uint256 offset)",
]);
export class EnsOutcomes {
  constructor(readonly live: LiveService) {}
  target(eventId: unknown) {
    if (
      !Number.isInteger(eventId) ||
      Number(eventId) < 0 ||
      Number(eventId) > 7
    )
      throw new VertigoError("INVALID_EVENT", "Choose an event from 0 to 7.");
    return Number(eventId);
  }
  resolver() {
    const r = this.live.manifest.voteResolver;
    if (typeof r !== "string" || !isAddress(r))
      throw new VertigoError(
        "ENS_VOTE_UNAVAILABLE",
        "The vote resolver is not configured.",
        503,
      );
    return r;
  }
  async context(engineId: string, eventId: number) {
    this.target(eventId);
    await this.live.ready(engineId);
    const engine = this.live.engine(engineId),
      resolver = this.resolver(),
      client = this.live.client;
    const [name, [info]] = await Promise.all([
      client.readContract({
        address: resolver,
        abi: squadVoteResolverAbi,
        functionName: "ensNameOf",
        args: [engine],
      }),
      client.readContract({
        address: engine,
        abi: (await import("@vertigo/protocol-client/engine")).lopmmEngineAbi,
        functionName: "eventInfo",
        args: [eventId],
      }),
    ]);
    if (name === "0x")
      return {
        supported: false as const,
        reason:
          "This squad has no bound ENS name. Select Mumbai or an ENS-bound squad.",
      };
    if (info.resolver.toLowerCase() !== resolver.toLowerCase())
      return {
        supported: false as const,
        reason:
          "This event uses a wallet resolver, not the squad vote resolver. Its resolver cannot be switched after creation.",
      };
    const [context, vote, block] = await Promise.all([
      readEnsOutcomeContext(client, resolver, engine, eventId),
      readVote(client, resolver, engine, eventId),
      client.getBlock(),
    ]);
    const universal = await client.readContract({
      address: resolver,
      abi: squadVoteResolverAbi,
      functionName: "universalResolver",
    });
    const [recordResolver, node] = await client.readContract({
      address: universal,
      abi: routing,
      functionName: "findResolver",
      args: [context.dnsName],
    });
    const code = await client.getCode({ address: recordResolver });
    if (node !== context.eventNode || !code || code === "0x")
      throw new VertigoError(
        "ENS_ROUTING",
        "The event name is not routed to a deployed ENS resolver.",
      );
    const imported = await client.readContract({
      address: resolver,
      abi: squadVoteResolverAbi,
      functionName: "ensProposalOf",
      args: [engine, eventId],
    });
    const nameBytes = Buffer.from(context.dnsName.slice(2), "hex");
    const labels: string[] = [];
    for (let i = 0; nameBytes[i]; ) {
      const length = nameBytes[i]!;
      labels.push(nameBytes.subarray(i + 1, i + 1 + length).toString("utf8"));
      i += length + 1;
    }
    return {
      eventName: labels.join("."),
      imported,
      supported: true as const,
      context,
      vote,
      recordResolver,
      now: block.timestamp,
    };
  }
  async prepare(s: Session, b: any) {
    const eventId = this.target(b?.eventId);
    const view = await this.context(b.engineId, eventId);
    if (!view.supported)
      throw new VertigoError("ENS_VOTE_UNAVAILABLE", view.reason);
    const { context, vote, now, recordResolver } = view;
    if (context.proposer.toLowerCase() !== s.wallet.toLowerCase())
      throw new VertigoError(
        "NOT_PROPOSER",
        "Only the vote’s designated proposer may sign this outcome.",
        403,
      );
    if (vote.phase !== "open" || now > context.maxDeadline)
      throw new VertigoError(
        "OUTSIDE_PROPOSAL_WINDOW",
        "The vote must be open and its proposal deadline must not have passed. Publishing before close is allowed.",
      );
    let payload: string;
    try {
      payload = encodeOutcomeRecord({
        engine: context.engine,
        eventId,
        outcome: b.outcome,
        evidence: b.evidence,
      });
    } catch {
      throw new VertigoError(
        "INVALID_OUTCOME",
        "Choose Yes/No and a valid https, ipfs or ar evidence URI. The full record must fit 256 ASCII bytes.",
      );
    }
    const typedData = ensOutcomeTypedData(
      context,
      payload,
      context.maxDeadline,
    );
    const digest = hashTypedData(typedData);
    const onchain = await this.live.client.readContract({
      address: context.resolver,
      abi: squadVoteResolverAbi,
      functionName: "ensOutcomeDigest",
      args: [
        context.engine,
        eventId,
        keccak256(stringToHex(payload)),
        context.maxDeadline,
      ],
    });
    if (digest !== onchain)
      throw new VertigoError(
        "SIGNATURE_SCHEMA_MISMATCH",
        "The deployed signature schema differs from this app.",
        503,
      );
    let records: any[] = [];
    if (b.signature !== undefined) {
      if (
        typeof b.signature !== "string" ||
        !/^0x(?:[0-9a-fA-F]{2})+$/.test(b.signature) ||
        b.signature.length > 1800
      )
        throw new VertigoError(
          "INVALID_SIGNATURE",
          "Invalid proposal signature.",
        );
      const valid = await this.live.client.verifyTypedData({
        address: context.proposer,
        ...typedData,
        signature: b.signature as Hex,
      });
      if (!valid)
        throw new VertigoError(
          "INVALID_SIGNATURE",
          "The signature does not match the current proposer and exact outcome.",
          403,
        );
      const signatureRecord = encodeEnsSignatureRecord(
        context.maxDeadline,
        b.signature as Hex,
      );
      if (signatureRecord.length > 1024)
        throw new VertigoError(
          "INVALID_SIGNATURE",
          "The signature record exceeds the contract limit.",
        );
      records = [
        { key: "org.vertigo.outcome", value: payload },
        { key: "org.vertigo.outcome.signature", value: signatureRecord },
      ].map((r) => ({
        ...r,
        transaction: {
          to: recordResolver,
          data: encodeFunctionData({
            abi: setter,
            functionName: "setText",
            args: [context.dnsName, r.key, r.value],
          }),
          value: "0",
        },
      }));
    }
    return wire({ ...view, payload, typedData, digest, records });
  }
  async preview(engineId: string, eventId: number) {
    const view = await this.context(engineId, this.target(eventId));
    if (!view.supported) return view;
    const records = await Promise.all(
      ["org.vertigo.outcome", "org.vertigo.outcome.signature"].map(
        async (key) => {
          const bytes = await this.live.client.readContract({
            address: view.recordResolver,
            abi: extendedResolverAbi,
            functionName: "resolve",
            args: [
              view.context.dnsName,
              encodeFunctionData({
                abi: parseAbi([
                  "function text(bytes32 node,string key) view returns(string)",
                ]),
                functionName: "text",
                args: [view.context.eventNode, key],
              }),
            ],
          });
          return {
            key,
            value: decodeAbiParameters([{ type: "string" }], bytes)[0],
          };
        },
      ),
    );
    return wire({
      ...view,
      records,
      preview: await previewEnsProposal(
        this.live.client,
        view.context.resolver,
        view.context.engine,
        eventId,
      ),
    });
  }
  async submit(s: Session, b: any) {
    if (
      typeof b?.payloadHash !== "string" ||
      !/^0x[0-9a-fA-F]{64}$/.test(b.payloadHash)
    )
      throw new VertigoError(
        "REVIEW_REQUIRED",
        "Review the current proposal before importing.",
      );
    const view = await this.context(b.engineId, this.target(b.eventId));
    if (!view.supported)
      throw new VertigoError("ENS_VOTE_UNAVAILABLE", view.reason);
    const p = await previewEnsProposal(
      this.live.client,
      view.context.resolver,
      view.context.engine,
      b.eventId,
    );
    if (!p.ok)
      throw new VertigoError(
        "ENS_PREVIEW_FAILED",
        p.reason || "The contract rejected this import.",
      );
    // If invoked after publication, require the exact signed draft to still be canonical.
    if (b.payloadHash && b.payloadHash !== p.snapshot.payloadHash)
      throw new VertigoError(
        "ENS_RECORD_CHANGED",
        "The ENS outcome changed. Read and review the current proposal again.",
      );
    const transaction = voteTransactions.proposeFromEns(
      view.context.resolver,
      view.context.engine,
      b.eventId,
    );
    await this.live.client.call({
      account: s.wallet,
      to: transaction.to,
      data: transaction.data,
    });
    return wire({ transaction, preview: p });
  }
}
