"use client";

import { useMemo, useState } from "react";
import { displayName } from "@vertigo/design";
import type { EngineView } from "../lib/data";
import { outcomeLabel, pct, stateLabel, usdc, when } from "../lib/format";
import type { Tab } from "./AdminConsole";
import { AddressLink } from "./ui";

const TONE = ["no", "yes", "void"] as const;

function ratio(part: bigint, whole: bigint) {
  return whole > 0n ? Number((part * 10_000n) / whole) / 100 : 0;
}

export function Dashboard({
  engines,
  loading,
  go,
  refresh,
}: {
  engines: EngineView[];
  loading: boolean;
  go: (tab: Tab) => void;
  refresh(): Promise<void>;
}) {
  const [selected, setSelected] = useState<string | null>(null);
  const active = engines.find((e) => e.engine === selected) ?? null;

  const totals = useMemo(() => {
    const funds = engines.reduce((s, e) => s + e.balanceUsdc, 0n);
    const reserved = engines.reduce((s, e) => s + e.reservedUsdc, 0n);
    const open = engines.reduce((s, e) => s + e.events.filter((ev) => ev.defined && ev.state === 0).length, 0);
    const positions = engines.reduce((s, e) => s + Number(e.nextPositionId - 1n), 0);
    return { funds, reserved, open, positions };
  }, [engines]);

  return (
    <>
      <section className="command">
        <div className="command-stats">
          {[
            ["Total collateral", loading ? "—" : `${usdc(totals.funds)} vTEST`, `Across ${engines.length} engines`],
            ["Reserved for payouts", loading ? "—" : `${usdc(totals.reserved)} vTEST`, "Covered by engine balances"],
            ["Open markets", loading ? "—" : String(totals.open), "Trading is closed in the app"],
            ["Positions", loading ? "—" : String(totals.positions), "Minted across all engines"],
          ].map(([label, value, note]) => (
            <div key={label} className="v-stat">
              <span className="v-stat__label">{label}</span>
              <span className="v-stat__value">{value}</span>
              <span className="muted">{note}</span>
            </div>
          ))}
        </div>

        <aside className="drawer" aria-live="polite">
          {active ? (
            <EngineDrawer engine={active} go={go} onClose={() => setSelected(null)} />
          ) : (
            <Overview engines={engines} loading={loading} onPick={setSelected} />
          )}
        </aside>
      </section>

      <div className="ledger-wrap">
        <table className="ledger">
          <thead>
            <tr>
              <th>Engine</th>
              <th>Collateral</th>
              <th>Reserved</th>
              <th>Utilisation</th>
              <th>Positions</th>
              <th>Members</th>
              <th>Open</th>
            </tr>
          </thead>
          <tbody>
            {engines.map((e) => {
              const util = ratio(e.reservedUsdc, e.balanceUsdc);
              return (
                <tr
                  key={e.engine}
                  aria-selected={e.engine === selected}
                  tabIndex={0}
                  onClick={() => setSelected(e.engine)}
                  onKeyDown={(ev) => (ev.key === "Enter" || ev.key === " ") && setSelected(e.engine)}
                >
                  <td>
                    {displayName(e.name)} <span className="badge">{e.promotional ? "public" : "squad"}</span>
                  </td>
                  <td className="num">{usdc(e.balanceUsdc)}</td>
                  <td className="num">{usdc(e.reservedUsdc)}</td>
                  <td>
                    <span className="util">
                      <span className="meter">
                        <i style={{ width: `${Math.min(100, util)}%` }} />
                      </span>
                      <span className="num muted">{util.toFixed(1)}%</span>
                    </span>
                  </td>
                  <td className="num">{(e.nextPositionId - 1n).toString()}</td>
                  <td className="num">{e.members.length}</td>
                  <td className="num">{e.events.filter((ev) => ev.defined && ev.state === 0).length}</td>
                </tr>
              );
            })}
            {loading &&
              [0, 1, 2].map((i) => (
                <tr key={i}>
                  <td colSpan={7}>
                    <div className="v-skeleton" style={{ height: 14 }} />
                  </td>
                </tr>
              ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

function Overview({
  engines,
  loading,
  onPick,
}: {
  engines: EngineView[];
  loading: boolean;
  onPick: (id: string) => void;
}) {
  const ranked = [...engines].sort((a, b) => (b.balanceUsdc > a.balanceUsdc ? 1 : -1));
  return (
    <>
      <div className="drawer-sec">
        <span className="v-index">Engines</span>
        <h2>All engines</h2>
        <p className="muted" style={{ margin: "var(--s-2) 0 0" }}>
          Select an engine here or in the ledger to inspect its markets and act on it.
        </p>
      </div>
      <div className="drawer-sec">
        {loading && <div className="v-skeleton" style={{ height: 120 }} />}
        {ranked.map((e, i) => (
          <button key={e.engine} className="event-line" style={rowButton} onClick={() => onPick(e.engine)}>
            <span className="v-index">{String(i + 1).padStart(3, "0")}</span>
            <span>{displayName(e.name)}</span>
            <span className="num muted">{usdc(e.balanceUsdc)}</span>
          </button>
        ))}
      </div>
    </>
  );
}

const rowButton = {
  width: "100%",
  background: "none",
  border: 0,
  borderBottom: "1px solid var(--line)",
  color: "inherit",
  font: "inherit",
  textAlign: "left" as const,
  cursor: "pointer",
};

function EngineDrawer({
  engine,
  go,
  onClose,
}: {
  engine: EngineView;
  go: (tab: Tab) => void;
  onClose: () => void;
}) {
  const util = ratio(engine.reservedUsdc, engine.balanceUsdc);
  const excess = engine.balanceUsdc > engine.reservedUsdc ? engine.balanceUsdc - engine.reservedUsdc : 0n;
  const events = engine.events.filter((e) => e.defined);
  return (
    <>
      <div className="drawer-sec">
        <div style={{ display: "flex", justifyContent: "space-between", gap: 8 }}>
          <span className="v-index">{engine.promotional ? "Public engine · promotional" : "Squad engine · private pool"}</span>
          <button className="v-btn v-btn--ghost" style={{ minHeight: 24, padding: "0 6px" }} onClick={onClose}>
            Close
          </button>
        </div>
        <h2>{displayName(engine.name)}</h2>
        {engine.name !== displayName(engine.name) && <span className="v-coord">{engine.name}</span>}
        <div className="muted" style={{ marginTop: "var(--s-3)", fontSize: "var(--fs-12)" }}>
          Engine <AddressLink address={engine.engine} /> · owner <AddressLink address={engine.owner} />
        </div>
      </div>

      <div className="drawer-sec">
        <div className="drawer-stats">
          <div className="v-stat">
            <span className="v-stat__value">{usdc(engine.balanceUsdc)}</span>
            <span className="v-stat__label">Collateral</span>
          </div>
          <div className="v-stat">
            <span className="v-stat__value">{usdc(excess)}</span>
            <span className="v-stat__label">Withdrawable excess</span>
          </div>
          <div className="v-stat">
            <span className="v-stat__value">{(engine.nextPositionId - 1n).toString()}</span>
            <span className="v-stat__label">Positions</span>
          </div>
          <div className="v-stat">
            <span className="v-stat__value">{engine.members.length}</span>
            <span className="v-stat__label">Members</span>
          </div>
        </div>
        <div className="meter" style={{ marginTop: "var(--s-4)" }}>
          <i style={{ width: `${Math.min(100, util)}%` }} />
        </div>
        <div className="meter-legend">
          <span>Reserved {usdc(engine.reservedUsdc)}</span>
          <span>{util.toFixed(1)}% of collateral</span>
        </div>
      </div>

      <div className="drawer-sec">
        <span className="v-index">Actions</span>
        <div className="quick" style={{ marginTop: "var(--s-2)" }}>
          <button className="v-btn" onClick={() => go("Treasury")}>Fund or withdraw</button>
          <button className="v-btn" onClick={() => go("Events & parlays")}>Define event</button>
          <button className="v-btn" onClick={() => go("Resolve")}>Resolve</button>
          <button className="v-btn" onClick={() => go("Votes")}>Open vote</button>
        </div>
      </div>

      <div className="drawer-sec">
        <span className="v-index">Markets · {events.length}</span>
        {events.length === 0 && <p className="muted">No events defined yet.</p>}
        {events.map((ev) => {
          const yes = ev.yesWad === null ? 0 : Number(ev.yesWad) / 1e16;
          return (
            <div key={ev.id} className="event-line">
              <span className="v-index">{String(ev.id).padStart(2, "0")}</span>
              <span title={ev.text}>{ev.text || <span className="mono muted">{ev.criteriaHash.slice(0, 14)}…</span>}</span>
              {ev.resolved ? (
                <span className={`badge ${TONE[ev.outcome]}`}>{outcomeLabel(ev.outcome)}</span>
              ) : (
                <span className="num">{pct(ev.yesWad)}</span>
              )}
              {!ev.resolved && (
                <span className="bar" title={`${stateLabel(ev.state)} · closes ${when(ev.closesAt)}`}>
                  <i style={{ width: `${yes}%` }} />
                </span>
              )}
            </div>
          );
        })}
      </div>
    </>
  );
}
