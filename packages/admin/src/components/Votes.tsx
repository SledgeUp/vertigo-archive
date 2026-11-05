"use client";

import { useCallback, useEffect, useState } from "react";
import { encodeFunctionData, type Address } from "viem";
import { squadVoteResolverAbi } from "@vertigo/protocol-client/abi";
import { addresses, publicClient } from "../lib/config";
import type { EngineView, EventView } from "../lib/data";
import { outcomeLabel, same, when } from "../lib/format";
import { useWallet } from "../lib/wallet";
import { Action, AddressLink, Field } from "./ui";

const PHASES = ["Not opened", "Open", "Proposed", "Challenged", "Finalized"];

interface VoteState {
  phase: number;
  proposer: Address;
  closesAt: number;
  proposedAt: number;
  challengedAt: number;
  proposal: number;
  outcome: number;
  challenger: Address;
  electorateSize: number;
  tally: readonly [number, number, number];
  evidence: string;
  challengeReason: string;
  electorate: readonly Address[];
  finalizable: boolean;
  finalizableOutcome: number;
  elector: boolean;
  voted: boolean;
}

async function loadVote(engine: Address, eventId: number, account: Address | null): Promise<VoteState> {
  const resolver = addresses.voteResolver;
  const read = <T,>(functionName: string, args: unknown[] = []) =>
    publicClient.readContract({ address: resolver, abi: squadVoteResolverAbi, functionName, args } as never) as Promise<T>;
  const [vote, electorate, ready, key] = await Promise.all([
    read<Omit<VoteState, "electorate" | "finalizable" | "finalizableOutcome" | "elector" | "voted"> & { closesAt: bigint; proposedAt: bigint; challengedAt: bigint }>("voteOf", [engine, eventId]),
    read<readonly Address[]>("electorate", [engine, eventId]),
    read<readonly [boolean, number]>("finalizable", [engine, eventId]),
    read<`0x${string}`>("keyOf", [engine, eventId]),
  ]);
  const [elector, voted] = account
    ? await Promise.all([read<boolean>("isElector", [key, account]), read<boolean>("hasVoted", [key, account])])
    : [false, false];
  return {
    ...vote,
    closesAt: Number(vote.closesAt),
    proposedAt: Number(vote.proposedAt),
    challengedAt: Number(vote.challengedAt),
    electorate,
    finalizable: ready[0],
    finalizableOutcome: ready[1],
    elector,
    voted,
  };
}

function VoteCard({ engine, event, refresh }: { engine: EngineView; event: EventView; refresh(): Promise<void> }) {
  const { account, send } = useWallet();
  const [state, setState] = useState<VoteState | null>(null);
  const [proposer, setProposer] = useState("");
  const [evidence, setEvidence] = useState("");
  const [reason, setReason] = useState("");
  const reload = useCallback(
    () => loadVote(engine.engine, event.id, account).then(setState).catch(() => setState(null)),
    [engine.engine, event.id, account],
  );
  useEffect(() => {
    void reload();
  }, [reload]);
  const run = async (label: string, data: `0x${string}`) => {
    await send(label, { to: addresses.voteResolver, data });
    await reload();
    await refresh();
  };
  const fn = (functionName: string, args: unknown[]) =>
    encodeFunctionData({ abi: squadVoteResolverAbi, functionName, args } as never);
  const now = Math.floor(Date.now() / 1000);
  const majority = state ? Math.floor(state.electorateSize / 2) + 1 : 0;

  return (
    <div className="card">
      <h3>
        {engine.name} · #{event.id} <span className="badge">{state ? PHASES[state.phase] : "…"}</span>
      </h3>
      <div className="sub">{event.text || event.criteriaHash}</div>
      {state && state.phase === 0 && (
        <>
          <div className="muted">Freezes the electorate: squad members verified at the gate (min 3).</div>
          <div className="row">
            <Field label="Proposer (default: you)">
              <input value={proposer} onChange={(e) => setProposer(e.target.value)} placeholder={account ?? "0x…"} />
            </Field>
            <Action
              label="Open vote"
              disabled={!account}
              run={() => run(`Open vote #${event.id}`, fn("openVote", [engine.engine, event.id, (proposer.trim() || account) as Address]))}
            />
          </div>
        </>
      )}
      {state && state.phase > 0 && (
        <>
          <div className="stats">
            <div className="stat"><b>{state.electorateSize}</b><span>electors (majority {majority})</span></div>
            <div className="stat"><b>{state.tally[1]}/{state.tally[0]}/{state.tally[2]}</b><span>yes / no / void</span></div>
            <div className="stat"><b>{state.phase === 4 ? outcomeLabel(state.outcome) : state.phase >= 2 ? outcomeLabel(state.proposal) : "—"}</b><span>{state.phase === 4 ? "final" : "proposal"}</span></div>
          </div>
          <div className="muted" style={{ fontSize: 12 }}>
            Proposer <AddressLink address={state.proposer} /> · closes {when(state.closesAt)} · propose by{" "}
            {when(state.closesAt + 600)}
            {state.proposedAt > 0 && <> · challenge by {when(state.proposedAt + 120)}</>}
            {state.challengedAt > 0 && <> · vote by {when(state.challengedAt + 300)}</>}
          </div>
          {state.evidence && <div className="muted">Evidence: {state.evidence}</div>}
          {state.challengeReason && (
            <div className="muted">
              Challenged by <AddressLink address={state.challenger} />: {state.challengeReason}
            </div>
          )}
          {account && (
            <div className="muted" style={{ marginTop: 6 }}>
              You are {state.elector ? "an elector" : "not an elector"}
              {state.elector && state.voted ? " and have voted" : ""}.
            </div>
          )}
        </>
      )}
      {state?.phase === 1 && same(state.proposer, account) && now >= state.closesAt && (
        <div className="row" style={{ marginTop: 8 }}>
          <Field label="Evidence (link or note)">
            <input value={evidence} onChange={(e) => setEvidence(e.target.value)} />
          </Field>
          <Action label="Propose Yes" variant="yes" run={() => run("Propose Yes", fn("propose", [engine.engine, event.id, 1, evidence]))} />
          <Action label="Propose No" variant="no" run={() => run("Propose No", fn("propose", [engine.engine, event.id, 0, evidence]))} />
        </div>
      )}
      {state?.phase === 1 && now < state.closesAt && <div className="muted">Proposal opens when the event closes.</div>}
      {state?.phase === 2 && state.elector && (
        <div className="row" style={{ marginTop: 8 }}>
          <Field label="Challenge reason">
            <input value={reason} onChange={(e) => setReason(e.target.value)} />
          </Field>
          <Action label="Challenge" variant="secondary" run={() => run("Challenge", fn("challenge", [engine.engine, event.id, reason]))} />
        </div>
      )}
      {state?.phase === 3 && state.elector && !state.voted && (
        <div className="row" style={{ marginTop: 8 }}>
          <Action label="Vote Yes" variant="yes" run={() => run("Vote Yes", fn("vote", [engine.engine, event.id, 1]))} />
          <Action label="Vote No" variant="no" run={() => run("Vote No", fn("vote", [engine.engine, event.id, 0]))} />
          <Action label="Vote Void" variant="void" run={() => run("Vote Void", fn("vote", [engine.engine, event.id, 2]))} />
        </div>
      )}
      {state && state.phase > 0 && state.phase < 4 && (
        <div style={{ marginTop: 10 }}>
          <Action
            label={state.finalizable ? `Finalize → ${outcomeLabel(state.finalizableOutcome)}` : "Not finalizable yet"}
            disabled={!account || !state.finalizable}
            run={() => run("Finalize vote", fn("finalize", [engine.engine, event.id]))}
          />
        </div>
      )}
    </div>
  );
}

export function VotesPanel({ engines, refresh }: { engines: EngineView[]; refresh(): Promise<void> }) {
  if (!addresses.voteResolver) {
    return <div className="card">The squad voting resolver is not deployed yet.</div>;
  }
  const rows = engines.flatMap((engine) =>
    engine.events.filter((e) => e.defined && same(e.resolver, addresses.voteResolver)).map((event) => ({ engine, event })),
  );
  return (
    <div>
      <div className="muted" style={{ marginBottom: 10 }}>
        Events whose resolver is the squad vote <span className="mono">{addresses.voteResolver}</span>. Create one in
        Events &amp; parlays with resolver “Squad vote”, before its close time.
      </div>
      {!rows.length && <div className="card">No squad-vote events yet.</div>}
      <div className="grid">
        {rows.map(({ engine, event }) => (
          <VoteCard key={`${engine.engine}-${event.id}`} engine={engine} event={event} refresh={refresh} />
        ))}
      </div>
    </div>
  );
}
