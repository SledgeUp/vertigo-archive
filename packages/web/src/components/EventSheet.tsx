"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { Address } from "viem";
import { loadEventHistory, type EventHistory } from "../lib/event-history";
import { PriceChart, type ChartPoint } from "./PriceChart";

export type SheetTarget =
  | {
      kind: "live";
      engine: Address;
      positions?: Address;
      eventId: number;
      squad: string;
      /** Question shown while the onchain history loads. */
      text?: string;
      /** Adds the leg to the slip; omit when this squad is not tradable here. */
      onBuy?: (yes: boolean) => void;
      unavailable?: string;
    }
  | {
      kind: "fixture";
      eventId: number;
      squad: string;
      question: string;
      source: string;
      state: number;
      outcome?: number | null;
      onBuy?: (yes: boolean) => void;
    };

const OUTCOME = ["No", "Yes", "Void"];
const EXPLORER = "https://sepolia.etherscan.io";

function ago(seconds: number) {
  const d = Math.max(0, Date.now() / 1000 - seconds);
  if (d < 60) return "just now";
  if (d < 3600) return `${Math.floor(d / 60)}m ago`;
  if (d < 86400) return `${Math.floor(d / 3600)}h ago`;
  return `${Math.floor(d / 86400)}d ago`;
}

function countdown(closesAt: number) {
  const d = closesAt - Date.now() / 1000;
  if (d <= 0) return "Closed";
  const days = Math.floor(d / 86400);
  const hours = Math.floor((d % 86400) / 3600);
  const minutes = Math.floor((d % 3600) / 60);
  return days > 0
    ? `Closes in ${days}d ${hours}h`
    : hours > 0
      ? `Closes in ${hours}h ${minutes}m`
      : `Closes in ${minutes}m`;
}

const usdc = (raw: bigint) =>
  (Number(raw) / 1e6).toLocaleString(undefined, {
    maximumFractionDigits: 2,
    minimumFractionDigits: 2,
  });

/** Slide-over detail for one market: price, chart, three facts, recent updates and Buy Yes / No. */
export function EventSheet({
  target,
  onClose,
}: {
  target: SheetTarget;
  onClose: () => void;
}) {
  const [history, setHistory] = useState<EventHistory | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(target.kind === "live");
  const closeRef = useRef<HTMLButtonElement>(null);

  const load = useCallback(
    (fresh = false) => {
      if (target.kind !== "live") return;
      setLoading(true);
      setError("");
      loadEventHistory(target.engine, target.eventId, fresh)
        .then(setHistory)
        .catch(() => setError("Couldn't read this market from Sepolia."))
        .finally(() => setLoading(false));
    },
    [target],
  );

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", onKey);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = overflow;
    };
  }, [onClose]);

  const live = target.kind === "live" ? history : null;
  const fullTitle =
    target.kind === "fixture"
      ? target.question
      : live?.text || target.text || `Event ${target.eventId}`;
  const title = fullTitle.split(/\s+Resolve YES if/)[0];
  const yes =
    target.kind === "fixture"
      ? 0.5
      : live
        ? Number(live.currentYesWad) / 1e18
        : null;
  const opening = 0.5;
  const change = yes === null ? null : (yes - opening) * 100;
  const resolved =
    target.kind === "fixture" ? target.state === 2 : !!live?.resolved;
  const outcome =
    target.kind === "fixture" ? (target.outcome ?? 0) : (live?.outcome ?? 0);
  const closesAt = live?.closesAt ?? 0;
  const status = resolved
    ? `Final: ${OUTCOME[outcome]}`
    : live && live.state === 1
      ? "Closed"
      : "Open";

  const points: ChartPoint[] = (live?.points ?? []).map((p) => ({
    time: p.time,
    yes: Number(p.yesWad) / 1e18,
    note:
      p.positionId === null
        ? "Market opened"
        : `${p.side === 1 ? "Yes" : "No"} ${p.kind === "sell" ? "sold" : "bought"} · ${usdc(p.premiumUsdc)} vTEST${p.legs > 1 ? ` · ${p.legs}-leg parlay` : ""}`,
  }));
  const updates = [...(live?.points ?? [])].reverse().slice(0, 5);
  const until = closesAt
    ? Math.min(Date.now() / 1000, closesAt)
    : Date.now() / 1000;

  return (
    <div className="sheet-root" role="presentation">
      <button
        className="sheet-backdrop"
        aria-label="Close market details"
        tabIndex={-1}
        onClick={onClose}
      />
      <aside
        className="sheet"
        role="dialog"
        aria-modal="true"
        aria-labelledby="sheet-title"
      >
        <header className="sheet-head">
          <div className="sheet-kicker">
            <span>{target.squad}</span>
            <span className="v-index">
              #{String(target.eventId).padStart(2, "0")}
            </span>
            {target.kind === "fixture" && (
              <span className="subtle-tag">Fixture</span>
            )}
          </div>
          <button
            ref={closeRef}
            className="sheet-close"
            aria-label="Close"
            onClick={onClose}
          >
            ×
          </button>
        </header>

        <h2 id="sheet-title" className="sheet-title">
          {title}
        </h2>
        <div className="sheet-meta">
          <span
            className={`sheet-pill ${resolved ? `is-final-${OUTCOME[outcome]!.toLowerCase()}` : status === "Closed" ? "is-closed" : "is-open"}`}
          >
            {status}
          </span>
          {closesAt > 0 && !resolved && (
            <span className="fine">{countdown(closesAt)}</span>
          )}
        </div>

        <section className="sheet-price" aria-label="Current price">
          {yes === null ? (
            <div className="v-skeleton" style={{ height: 44, width: 180 }} />
          ) : (
            <>
              <div>
                <span className="sheet-yes num">{(yes * 100).toFixed(1)}%</span>
                <span className="sheet-label">Yes</span>
              </div>
              <div className="sheet-no">
                <span className="num">{((1 - yes) * 100).toFixed(1)}%</span>
                <span className="sheet-label">No</span>
              </div>
              {change !== null && Math.abs(change) >= 0.05 && (
                <span
                  className={`sheet-change num ${change >= 0 ? "up" : "down"}`}
                >
                  {change >= 0 ? "+" : ""}
                  {change.toFixed(1)} pts since open
                </span>
              )}
            </>
          )}
        </section>

        <section className="sheet-chart" aria-label="Yes price history">
          {loading ? (
            <div className="v-skeleton" style={{ height: 220 }} />
          ) : error ? (
            <div className="message error">
              <span>{error}</span>
              <button className="text-button" onClick={() => load(true)}>
                Retry
              </button>
            </div>
          ) : (
            <PriceChart points={points} until={until} />
          )}
          {live && !live.consistent && (
            <p className="fine">
              History couldn't be verified against the engine; showing the live
              price only.
            </p>
          )}
        </section>

        <dl className="sheet-facts">
          <div>
            <dt>Trades</dt>
            <dd className="num">
              {target.kind === "fixture" ? "—" : (live?.tradeCount ?? "…")}
            </dd>
          </div>
          <div>
            <dt>Volume</dt>
            <dd className="num">
              {target.kind === "fixture"
                ? "—"
                : live
                  ? `${usdc(live.volumeUsdc)} vTEST`
                  : "…"}
            </dd>
          </div>
          <div>
            <dt>Closes</dt>
            <dd className="num">
              {closesAt
                ? new Date(closesAt * 1000).toLocaleString(undefined, {
                    month: "short",
                    day: "numeric",
                    hour: "2-digit",
                    minute: "2-digit",
                  })
                : "—"}
            </dd>
          </div>
        </dl>

        <div className="sheet-actions">
          {target.onBuy ? (
            <>
              <button
                className="side yes"
                disabled={loading || !!error || resolved || status === "Closed"}
                onClick={() => {
                  target.onBuy!(true);
                  onClose();
                }}
              >
                Choose Yes{" "}
                <span className="num">
                  {yes !== null ? `${(yes * 100).toFixed(1)}%` : ""}
                </span>
              </button>
              <button
                className="side no"
                disabled={loading || !!error || resolved || status === "Closed"}
                onClick={() => {
                  target.onBuy!(false);
                  onClose();
                }}
              >
                Choose No{" "}
                <span className="num">
                  {yes !== null ? `${((1 - yes) * 100).toFixed(1)}%` : ""}
                </span>
              </button>
            </>
          ) : (
            <p className="fine">
              {target.kind === "live"
                ? (target.unavailable ??
                  "Trading for this squad opens in live mode.")
                : ""}
            </p>
          )}
        </div>

        {target.kind === "live" && (
          <section className="sheet-updates" aria-label="Recent updates">
            <h3>Recent updates</h3>
            {loading && <div className="v-skeleton" style={{ height: 60 }} />}
            {!loading && updates.length === 0 && (
              <p className="fine">
                No trades yet. Be the first to take a side.
              </p>
            )}
            <ol>
              {updates.map((p, i) => (
                <li key={i}>
                  <span
                    className={`dot ${p.positionId === null ? "" : p.side === 1 ? "yes" : "no"}`}
                    aria-hidden="true"
                  />
                  <span className="what">
                    {p.positionId === null
                      ? "Market opened at 50%"
                      : `${p.side === 1 ? "Yes" : "No"} ${p.kind === "sell" ? "sold" : "bought"} · ${usdc(p.premiumUsdc)} vTEST${p.legs > 1 ? ` · ${p.legs}-leg` : ""}`}
                  </span>
                  <span className="num price">
                    {(Number(p.yesWad) / 1e16).toFixed(1)}%
                  </span>
                  <span className="when">
                    {p.positionId !== null && target.positions ? (
                      <a
                        href={`${EXPLORER}/nft/${target.positions}/${p.positionId}`}
                        target="_blank"
                        rel="noreferrer"
                      >
                        {ago(p.time)}
                      </a>
                    ) : (
                      ago(p.time)
                    )}
                  </span>
                </li>
              ))}
            </ol>
          </section>
        )}

        <details className="sheet-details">
          <summary>Resolution details</summary>
          {target.kind === "fixture" ? (
            <p className="fine">
              {target.source}. Reference fixture: prices are fixed at 50% and
              positions are not onchain.
            </p>
          ) : (
            <p className="fine">
              {live?.text ? `Frozen criteria: “${live.text}”. ` : ""}
              {live ? (
                <>
                  Resolved by{" "}
                  <a
                    href={`${EXPLORER}/address/${live.resolver}`}
                    target="_blank"
                    rel="noreferrer"
                    className="mono"
                  >
                    {live.resolver.slice(0, 6)}…{live.resolver.slice(-4)}
                  </a>
                  . Outcomes are final once posted onchain.
                </>
              ) : null}
            </p>
          )}
        </details>
      </aside>
    </div>
  );
}
