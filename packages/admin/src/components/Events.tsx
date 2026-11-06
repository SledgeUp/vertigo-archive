"use client";

import { useEffect, useMemo, useState } from "react";
import { encodeFunctionData, keccak256, toBytes, type Address } from "viem";
import { lopmmEngineAbi, vertigoRegistryAbi } from "@vertigo/protocol-client/abi";
import { addresses, publicClient } from "../lib/config";
import type { EngineView } from "../lib/data";
import { asAddress, outcomeLabel, pct, same, stateLabel, when } from "../lib/format";
import { useWallet } from "../lib/wallet";
import { Action, Field } from "./ui";

interface Props {
  engines: EngineView[];
  refresh(): Promise<void>;
}

function EngineSelect({ engines, value, onChange }: { engines: EngineView[]; value: string; onChange(v: string): void }) {
  return (
    <select value={value} onChange={(e) => onChange(e.target.value)}>
      {engines.map((e) => (
        <option key={e.engine} value={e.engine}>
          {e.name} ({e.events.filter((x) => x.defined).length}/{e.eventCount} events)
        </option>
      ))}
    </select>
  );
}

/** Defines events with frozen criteria and publishes their readable text to the registry. */
export function CreateEvents({ engines, refresh }: Props) {
  const { account, send } = useWallet();
  const [engine, setEngine] = useState(engines[0]?.engine ?? "");
  const [questions, setQuestions] = useState("");
  const [minutes, setMinutes] = useState("30");
  const [resolver, setResolver] = useState("");
  const [resolverMode, setResolverMode] = useState<"me" | "vote" | "custom">("me");
  const target = engines.find((e) => same(e.engine, engine));
  const free = target?.events.filter((e) => !e.defined).map((e) => e.id) ?? [];
  useEffect(() => {
    if (!engine && engines[0]) setEngine(engines[0].engine);
  }, [engines, engine]);

  async function create() {
    if (!target) throw new Error("Pick an engine");
    const lines = questions.split("\n").map((l) => l.trim()).filter(Boolean);
    if (!lines.length) throw new Error("Enter at least one question");
    if (lines.length > free.length) throw new Error(`Only ${free.length} free event slots on this engine`);
    const closesAt = BigInt(Math.floor(Date.now() / 1000) + Math.max(1, Number(minutes)) * 60);
    const who =
      resolverMode === "vote"
        ? addresses.voteResolver
        : resolverMode === "custom"
          ? asAddress(resolver)
          : (account as Address);
    if (!who) throw new Error("Squad voting resolver is not deployed yet");
    for (const [i, text] of lines.entries()) {
      const id = free[i]!;
      await send(`Define event #${id}`, {
        to: target.engine,
        data: encodeFunctionData({
          abi: lopmmEngineAbi,
          functionName: "defineEvent",
          args: [id, keccak256(toBytes(text)), closesAt, who],
        }),
      });
      if (addresses.registry) {
        await send(`Publish text #${id}`, {
          to: addresses.registry,
          data: encodeFunctionData({ abi: vertigoRegistryAbi, functionName: "setEventText", args: [target.engine, id, text] }),
        });
      }
    }
    setQuestions("");
    await refresh();
  }

  return (
    <div className="card">
      <h3>Create mock events</h3>
      <div className="sub">One question per line. Each becomes an individual event; combine them into parlays below.</div>
      <Field label="Engine">
        <EngineSelect engines={engines} value={engine} onChange={setEngine} />
      </Field>
      <Field label={`Questions (free slots: ${free.join(", ") || "none"})`}>
        <textarea value={questions} onChange={(e) => setQuestions(e.target.value)} placeholder={"Will ETH close above $4k today?\nWill the demo finish in 5 minutes?"} />
      </Field>
      <div className="row">
        <Field label="Closes in (minutes)">
          <input value={minutes} onChange={(e) => setMinutes(e.target.value)} />
        </Field>
        <Field label="Resolver">
          <select value={resolverMode} onChange={(e) => setResolverMode(e.target.value as "me" | "vote" | "custom")}>
            <option value="me">Me (god mode / manual)</option>
            {addresses.voteResolver && <option value="vote">Squad vote (members decide)</option>}
            <option value="custom">Custom address</option>
          </select>
        </Field>
        {resolverMode === "custom" && (
          <Field label="Resolver address">
            <input value={resolver} onChange={(e) => setResolver(e.target.value)} placeholder="0x…" />
          </Field>
        )}
      </div>
      <Action label="Create events" run={create} disabled={!account} />
      {target && !same(target.owner, account) && <div className="banner">Only the engine owner can define events.</div>}
    </div>
  );
}

/** Featured multi-leg selections stored in the registry for the trading app. */
export function ParlayBuilder({ engines, refresh }: Props) {
  const { account, send } = useWallet();
  const [engine, setEngine] = useState(engines[0]?.engine ?? "");
  const [legs, setLegs] = useState<Record<number, "Y" | "N" | "">>({});
  const [title, setTitle] = useState("");
  const [presets, setPresets] = useState<readonly { mask: number; side: number; active: boolean; title: string }[]>([]);
  const target = engines.find((e) => same(e.engine, engine));
  const open = target?.events.filter((e) => e.defined && e.state === 0) ?? [];

  useEffect(() => {
    if (!engine || !addresses.registry) return;
    publicClient
      .readContract({ address: addresses.registry, abi: vertigoRegistryAbi, functionName: "parlaysOf", args: [engine as Address] })
      .then(setPresets)
      .catch(() => setPresets([]));
  }, [engine, engines]);

  const selection = useMemo(() => {
    const chosen = Object.entries(legs)
      .filter(([, side]) => side)
      .map(([id, side]) => ({ id: Number(id), yes: side === "Y" }))
      .sort((a, b) => a.id - b.id);
    let mask = 0;
    let side = 0;
    for (const leg of chosen) {
      mask |= 1 << leg.id;
      side = side * 2 + (leg.yes ? 1 : 0);
    }
    return { chosen, mask, side };
  }, [legs]);

  async function add() {
    if (!target) throw new Error("Pick an engine");
    if (selection.chosen.length < 1 || selection.chosen.length > 3) throw new Error("Choose one to three legs");
    if (!title.trim()) throw new Error("Give the parlay a title");
    await send("Add parlay", {
      to: addresses.registry,
      data: encodeFunctionData({
        abi: vertigoRegistryAbi,
        functionName: "addParlay",
        args: [target.engine, selection.mask, selection.side, title.trim()],
      }),
    });
    setLegs({});
    setTitle("");
    await refresh();
  }

  return (
    <div className="card">
      <h3>Parlay builder</h3>
      <div className="sub">Pick 1–3 open events and a side for each. Payouts still follow LOPMM scenario rows.</div>
      <Field label="Engine">
        <EngineSelect engines={engines} value={engine} onChange={(v) => { setEngine(v); setLegs({}); }} />
      </Field>
      <table>
        <tbody>
          {open.map((e) => (
            <tr key={e.id}>
              <td>#{e.id}</td>
              <td>{e.text || <span className="muted">criteria {e.criteriaHash.slice(0, 10)}…</span>}</td>
              <td style={{ width: 110 }}>
                <select value={legs[e.id] ?? ""} onChange={(ev) => setLegs({ ...legs, [e.id]: ev.target.value as "Y" | "N" | "" })}>
                  <option value="">—</option>
                  <option value="Y">Yes</option>
                  <option value="N">No</option>
                </select>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {!open.length && <div className="muted">No open events on this engine.</div>}
      <div className="row" style={{ marginTop: 10 }}>
        <Field label="Title">
          <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Clean sweep" />
        </Field>
        <Action label={`Add parlay (mask ${selection.mask}, side ${selection.side})`} run={add} disabled={!account || !addresses.registry} />
      </div>
      {presets.length > 0 && (
        <table style={{ marginTop: 10 }}>
          <thead>
            <tr><th>#</th><th>Title</th><th>Mask/side</th><th /></tr>
          </thead>
          <tbody>
            {presets.map((p, i) => (
              <tr key={i} style={{ opacity: p.active ? 1 : 0.4 }}>
                <td>{i}</td>
                <td>{p.title}</td>
                <td className="mono">{p.mask}/{p.side}</td>
                <td>
                  {p.active && (
                    <Action
                      label="Remove"
                      variant="secondary"
                      run={async () => {
                        await send("Remove parlay", {
                          to: addresses.registry,
                          data: encodeFunctionData({ abi: vertigoRegistryAbi, functionName: "removeParlay", args: [engine as Address, BigInt(i)] }),
                        });
                        await refresh();
                      }}
                    />
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}

/** One-click resolution: owner closes and resolves immediately; a resolver resolves after close. */
export function ResolvePanel({ engines, refresh }: Props) {
  const { account, send } = useWallet();
  const [order, setOrder] = useState<"asc" | "desc">("asc");
  const rows = engines
    .flatMap((engine) => engine.events.filter((e) => e.defined).map((event) => ({ engine, event })))
    .sort(
      (a, b) =>
        (order === "asc" ? 1 : -1) * (a.event.closesAt - b.event.closesAt) ||
        a.engine.name.localeCompare(b.engine.name) ||
        a.event.id - b.event.id,
    );

  async function settle(engine: EngineView, id: number, outcome: number) {
    const isOwner = same(engine.owner, account);
    const isResolver = same(engine.events[id]?.resolver, account);
    if (!isOwner && !isResolver) throw new Error("Connect the engine owner or the event's resolver");
    const closed = (engine.events[id]?.closesAt ?? 0) <= Math.floor(Date.now() / 1000);
    const useOverride = isOwner && (!isResolver || !closed);
    await send(`${useOverride ? "Close & resolve" : "Resolve"} #${id} → ${outcomeLabel(outcome)}`, {
      to: engine.engine,
      data: encodeFunctionData({
        abi: lopmmEngineAbi,
        functionName: useOverride ? "closeAndResolve" : "resolve",
        args: [id, outcome],
      }),
    });
    await refresh();
  }

  return (
    <div className="card">
      <h3>Resolution control</h3>
      <div className="sub">
        God mode: as engine owner, one click ends trading now and posts the final outcome. Results are final and
        cannot be changed afterwards.
      </div>
      <table>
        <thead>
          <tr>
            <th>Engine</th>
            <th>#</th>
            <th>Question</th>
            <th>Yes</th>
            <th>State</th>
            <th aria-sort={order === "asc" ? "ascending" : "descending"}>
              <button
                type="button"
                className="sort-head"
                onClick={() => setOrder((o) => (o === "asc" ? "desc" : "asc"))}
                title="Sort by close time"
              >
                Closes (IST) {order === "asc" ? "↑" : "↓"}
              </button>
            </th>
            <th>Outcome</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(({ engine, event }) => (
            <tr key={`${engine.engine}-${event.id}`}>
              <td>{engine.name}</td>
              <td>{event.id}</td>
              <td>{event.text || <span className="muted">{event.criteriaHash.slice(0, 10)}…</span>}</td>
              <td>{pct(event.yesWad)}</td>
              <td>{stateLabel(event.state)}</td>
              <td className="muted">{when(event.closesAt)}</td>
              <td>
                {event.resolved ? (
                  <span className={`badge ${["no", "yes", "void"][event.outcome]}`}>{outcomeLabel(event.outcome)}</span>
                ) : (
                  <span className="row">
                    <Action label="Yes" variant="yes" run={() => settle(engine, event.id, 1)} disabled={!account} />
                    <Action label="No" variant="no" run={() => settle(engine, event.id, 0)} disabled={!account} />
                    <Action label="Void" variant="void" run={() => settle(engine, event.id, 2)} disabled={!account} />
                  </span>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
