"use client";

import { useEffect, useMemo, useState } from "react";
import type { Address } from "viem";
import { LIVE_ENGINES, loadEngineHistory, type EventHistory } from "../lib/event-history";
import { EventSheet, type SheetTarget } from "./EventSheet";
import { Sparkline } from "./Sparkline";

interface Card {
  squad: string;
  engine: Address;
  history: EventHistory;
}

const OUTCOME = ["No", "Yes", "Void"];

function closesIn(closesAt: number) {
  const d = closesAt - Date.now() / 1000;
  if (d <= 0) return "Closed";
  const days = Math.floor(d / 86400);
  const hours = Math.floor((d % 86400) / 3600);
  return days > 0 ? `${days}d ${hours}h left` : `${hours}h ${Math.floor((d % 3600) / 60)}m left`;
}

const cleanText = (text: string, id: number) =>
  (text || `Event ${id}`).replace(/^[^:]{0,40} squad:\s*/i, "").replace(/^ETHGlobal [^:]+:\s*/i, "");

/**
 * The real markets on Sepolia: live Yes price, move since open, sparkline, trades and volume,
 * read straight from the engines (no backend needed). Most active first; filter by squad.
 * Clicking a card opens the market sheet; with `onBuy` (live mode) its Buy Yes / No switches the
 * trading slip to that squad and adds the leg.
 */
export function LiveMarketGrid({ onBuy }: { onBuy?: (engine: Address, eventId: number, yes: boolean) => void } = {}) {
  const [cards, setCards] = useState<Card[]>([]);
  const [failed, setFailed] = useState(0);
  const [loading, setLoading] = useState(true);
  const [squad, setSquad] = useState("All");
  const [sheet, setSheet] = useState<SheetTarget | null>(null);
  const [expanded, setExpanded] = useState(false);

  useEffect(() => {
    let live = true;
    setLoading(true);
    Promise.allSettled(
      LIVE_ENGINES.map((e) =>
        loadEngineHistory(e.engine).then((list) => list.map((history) => ({ squad: e.name, engine: e.engine, history }))),
      ),
    ).then((results) => {
      if (!live) return;
      setCards(results.flatMap((r) => (r.status === "fulfilled" ? r.value : [])));
      setFailed(results.filter((r) => r.status === "rejected").length);
      setLoading(false);
    });
    return () => {
      live = false;
    };
  }, []);

  const target = (c: Card): SheetTarget => ({
    kind: "live",
    engine: c.engine,
    eventId: c.history.eventId,
    squad: c.squad,
    onBuy:
      onBuy && c.history.state === 0 ? (yes: boolean) => onBuy(c.engine, c.history.eventId, yes) : undefined,
  });
  const squads = useMemo(() => ["All", ...LIVE_ENGINES.map((e) => e.name).filter((n) => cards.some((c) => c.squad === n))], [cards]);
  const shown = useMemo(
    () =>
      cards
        .filter((c) => squad === "All" || c.squad === squad)
        .filter((c) => c.history.state !== 2 || squad !== "All")
        .sort((a, b) => b.history.tradeCount - a.history.tradeCount || a.history.closesAt - b.history.closesAt),
    [cards, squad],
  );
  const totals = useMemo(
    () => ({
      trades: new Set(cards.flatMap((c) => c.history.points.filter((p) => p.positionId !== null).map((p) => `${c.engine}:${p.positionId}`))).size,
      open: cards.filter((c) => c.history.state === 0).length,
    }),
    [cards],
  );

  return (
    <section className="live-grid-section">
      <div className="events-heading">
        <h2>Live markets</h2>
        <span>
          {loading ? "Reading Sepolia…" : `${totals.open} open · ${totals.trades} trades onchain`}
        </span>
      </div>
      <div className="filters live-filters" role="group" aria-label="Filter by squad">
        {squads.map((name) => (
          <button
            key={name}
            className={squad === name ? "filter selected-filter" : "filter"}
            onClick={() => {
              setSquad(name);
              setExpanded(false);
            }}
          >
            {name}
          </button>
        ))}
      </div>

      {loading ? (
        <div className="events-grid">
          {Array.from({ length: 6 }, (_, i) => (
            <article key={i} className="event-card">
              <div className="v-skeleton" style={{ height: 12, width: "40%" }} />
              <div className="v-skeleton" style={{ height: 40 }} />
              <div className="v-skeleton" style={{ height: 28, width: "60%" }} />
            </article>
          ))}
        </div>
      ) : (
        <div className="events-grid">
          {(squad === "All" && !expanded ? shown.slice(0, 12) : shown).map((c) => {
            const h = c.history;
            const yes = Number(h.currentYesWad) / 1e18;
            const move = (yes - 0.5) * 100;
            const values = h.points.length ? h.points.map((p) => Number(p.yesWad) / 1e18) : [yes];
            const status = h.resolved ? `Final: ${OUTCOME[h.outcome]}` : h.state === 1 ? "Closed" : closesIn(h.closesAt);
            return (
              <article
                key={`${c.engine}:${h.eventId}`}
                className="event-card live-card is-clickable"
                role="button"
                tabIndex={0}
                aria-label={`Open market: ${h.text}`}
                onClick={() => setSheet(target(c))}
                onKeyDown={(e) => {
                  if (e.key !== "Enter" && e.key !== " ") return;
                  e.preventDefault();
                  setSheet(target(c));
                }}
              >
                <div className="card-meta">
                  <span className="category squad">{c.squad}</span>
                  <span>{status}</span>
                </div>
                <h3>{cleanText(h.text, h.eventId)}</h3>
                <div className="live-card-stats">
                  <span>
                    {h.tradeCount} {h.tradeCount === 1 ? "trade" : "trades"} · {(Number(h.volumeUsdc) / 1e6).toLocaleString(undefined, { maximumFractionDigits: 1 })} vTEST
                  </span>
                </div>
                <div className="event-bottom">
                  <div className="probability">
                    {(yes * 100).toFixed(1)}
                    <span>%</span>
                    <small className={move >= 0.05 ? "up" : move <= -0.05 ? "down" : ""}>
                      {Math.abs(move) < 0.05 ? "Yes · no moves yet" : `Yes ${move > 0 ? "▲" : "▼"} ${Math.abs(move).toFixed(1)}`}
                    </small>
                  </div>
                  <Sparkline values={values} width={88} height={28} />
                </div>
              </article>
            );
          })}
        </div>
      )}
      {!loading && squad === "All" && !expanded && shown.length > 12 && (
        <button className="secondary live-more" onClick={() => setExpanded(true)}>
          Show all {shown.length} markets
        </button>
      )}
      {failed > 0 && !loading && <p className="fine">Some squads couldn't be read from Sepolia right now.</p>}
      <p className="fine live-grid-note">
        {onBuy
          ? "Read live from Sepolia. Open any market for its chart and activity, and buy straight into your slip."
          : "Read live from Sepolia. Open a market for its chart and activity; trading from this local build uses the sample markets below."}
      </p>
      {sheet && <EventSheet target={sheet} onClose={() => setSheet(null)} />}
    </section>
  );
}
