"use client";

import type { EventHistory } from "../lib/event-history";
import type { SquadEvent } from "../lib/squad-events";

const usdc = (raw: bigint) => (Number(raw) / 1e6).toLocaleString(undefined, { maximumFractionDigits: 2 });

function ago(seconds: number) {
  const d = Math.max(0, Date.now() / 1000 - seconds);
  if (d < 60) return "now";
  if (d < 3600) return `${Math.floor(d / 60)}m`;
  if (d < 86400) return `${Math.floor(d / 3600)}h`;
  return `${Math.floor(d / 86400)}d`;
}

const shortText = (e: SquadEvent | undefined, id: number) =>
  (e?.text || `Event ${id}`).replace(/^[^:]{0,40} squad:\s*/i, "").replace(/^ETHGlobal [^:]+:\s*/i, "");

/**
 * Squad-level pulse for the globe panel: totals, the markets that moved most since opening and the
 * latest trades across every market (a parlay counts once). Built from the per-market histories the
 * panel already loads, so it adds no extra reads.
 */
export function SquadActivity({
  events,
  histories,
  onOpen,
}: {
  events: SquadEvent[];
  histories: Record<number, EventHistory>;
  onOpen: (eventId: number) => void;
}) {
  const loaded = Object.values(histories);
  if (!loaded.length) return <div className="v-skeleton" style={{ height: 96 }} />;
  const byId = new Map(events.map((e) => [e.id, e]));

  const trades = new Map<string, { time: number; eventId: number; side: number; premium: bigint; legs: number; kind: "buy" | "sell" }>();
  for (const h of loaded) {
    for (const p of h.points) {
      if (p.positionId === null) continue;
      const key = `${p.positionId}:${p.kind ?? "buy"}`;
      if (!trades.has(key)) trades.set(key, { time: p.time, eventId: h.eventId, side: p.side ?? 1, premium: p.premiumUsdc, legs: p.legs, kind: p.kind ?? "buy" });
    }
  }
  const recent = [...trades.values()].sort((a, b) => b.time - a.time).slice(0, 5);
  const volume = [...trades.values()].reduce((sum, t) => sum + t.premium, 0n);
  const movers = loaded
    .map((h) => ({ id: h.eventId, now: Number(h.currentYesWad) / 1e18 }))
    .map((m) => ({ ...m, move: (m.now - 0.5) * 100 }))
    .filter((m) => Math.abs(m.move) >= 0.05)
    .sort((a, b) => Math.abs(b.move) - Math.abs(a.move))
    .slice(0, 3);

  if (!trades.size) {
    return <p className="fine squad-activity-empty">No trades in this squad yet. Open a market to take the first side.</p>;
  }

  return (
    <section className="squad-activity" aria-label="Squad activity">
      <div className="sa-totals">
        <span>
          <b className="num">{trades.size}</b> trades
        </span>
        <span>
          <b className="num">{usdc(volume)}</b> vTEST volume
        </span>
      </div>

      {movers.length > 0 && (
        <div className="sa-block">
          <span className="mini-label">Top movers</span>
          {movers.map((m) => (
            <button key={m.id} className="sa-row" onClick={() => onOpen(m.id)}>
              <span className="sa-text">{shortText(byId.get(m.id), m.id)}</span>
              <span className="num sa-price">{(m.now * 100).toFixed(1)}%</span>
              <span className={`num sa-move ${m.move >= 0 ? "up" : "down"}`}>
                {m.move >= 0 ? "▲" : "▼"} {Math.abs(m.move).toFixed(1)}
              </span>
            </button>
          ))}
        </div>
      )}

      <div className="sa-block">
        <span className="mini-label">Recent trades</span>
        {recent.map((t, i) => (
          <button key={i} className="sa-row" onClick={() => onOpen(t.eventId)}>
            <span className={`sa-side ${t.side === 1 ? "yes" : "no"}`}>{t.kind === "sell" ? "Sold" : t.side === 1 ? "Yes" : "No"}</span>
            <span className="sa-text">
              {t.legs > 1 ? `${t.legs}-leg parlay · ` : ""}
              {shortText(byId.get(t.eventId), t.eventId)}
            </span>
            <span className="num sa-amount">{usdc(t.premium)}</span>
            <span className="sa-when">{ago(t.time)}</span>
          </button>
        ))}
      </div>
    </section>
  );
}
