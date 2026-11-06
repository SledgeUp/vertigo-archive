"use client";
import { useEffect, useRef, useState } from "react";
import { formatUnits } from "viem";
import { createClient } from "@vertigo/protocol-client";
const api = createClient();
const result = (v: number) => ["No", "Yes", "Void"][v] || "Unknown";
const amount = (v: string) => `${formatUnits(BigInt(v), 6)} test tokens`;
const short = (v: string) => `${v.slice(0, 6)}…${v.slice(-4)}`;
function describe(i: any) {
  if (i.kind === "trade")
    return `${short(i.trader)} bought position #${i.positionId} for ${amount(i.paidUsdc)}.`;
  if (i.kind === "claim")
    return `${short(i.owner)} settled position #${i.positionId}: ${amount(i.amountUsdc)}.`;
  if (i.kind === "ens-import")
    return `Signed ENS outcome imported for event ${i.eventId}. This starts the challenge period.`;
  return `Event ${i.eventId} resolved ${result(i.outcome)}.`;
}
export function Activity({
  engine,
  active,
}: {
  engine: string;
  active: boolean;
}) {
  const [items, setItems] = useState<any[]>([]),
    [cursor, setCursor] = useState<string | null>(null),
    [range, setRange] = useState<any>(null),
    [error, setError] = useState(""),
    [loading, setLoading] = useState(false),
    [filter, setFilter] = useState("all");
  const generation = useRef(0),
    inFlight = useRef(false);
  async function load(older: boolean, expected = generation.current) {
    if (inFlight.current) return;
    inFlight.current = true;
    setLoading(true);
    setError("");
    try {
      const page = await api.request<any>(
        `/api/live/activity?engine=${encodeURIComponent(engine)}${older && cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`,
      );
      if (expected !== generation.current) return;
      setItems((old) =>
        older
          ? [
              ...old,
              ...page.items.filter(
                (i: any) =>
                  !old.some(
                    (o) =>
                      o.transactionHash === i.transactionHash &&
                      o.logIndex === i.logIndex,
                  ),
              ),
            ]
          : page.items,
      );
      setCursor(page.nextCursor);
      setRange(page);
    } catch (e) {
      if (expected === generation.current)
        setError(
          e instanceof Error &&
            e.message !== "The request could not be completed."
            ? e.message
            : "History is temporarily unavailable. Please retry shortly.",
        );
    } finally {
      if (expected === generation.current) {
        inFlight.current = false;
        setLoading(false);
      }
    }
  }
  useEffect(() => {
    const id = ++generation.current;
    inFlight.current = false;
    setItems([]);
    setCursor(null);
    setRange(null);
    setError("");
    setFilter("all");
    if (active) void load(false, id);
    return () => {
      ++generation.current;
      inFlight.current = false;
    };
  }, [engine, active]);
  // Refresh explicitly so automatic polling never removes a user's expanded history.
  if (!active) return null;
  return (
    <section className="activity-feed" aria-label="Live activity">
      <header className="af-heading">
        <div>
          <span className="sw-eyebrow">Squad history</span>
          <h2>What’s happening</h2>
        </div>
        <span className="sw-badge">Onchain</span>
      </header>
      <p>
        Trades, published results and payouts for the selected squad. New
        activity appears after two confirmations.
      </p>
      <div className="af-controls">
        <label>
          Activity type{" "}
          <select value={filter} onChange={(e) => setFilter(e.target.value)}>
            <option value="all">All activity</option>
            <option value="trade">Trades</option>
            <option value="ens-import">ENS imports</option>
            <option value="resolution">Resolutions</option>
            <option value="claim">Claims</option>
          </select>
        </label>
        <button disabled={loading} onClick={() => void load(false)}>
          {loading ? "Refreshing…" : "Refresh activity"}
        </button>
      </div>
      {error && (
        <p role="alert">
          {error}{" "}
          <button disabled={loading} onClick={() => void load(false)}>
            Retry latest
          </button>
        </p>
      )}
      <div className="af-count" aria-live="polite">
        {loading
          ? "Loading onchain history…"
          : `${items.length} entries loaded.`}
      </div>
      <ol className="af-timeline">
        {items
          .filter((i) => filter === "all" || i.kind === filter)
          .map((i) => (
            <li key={`${i.transactionHash}:${i.logIndex}`}>
              <span className={`af-dot af-${i.kind}`} aria-hidden="true">
                {i.kind === "trade"
                  ? "↗"
                  : i.kind === "claim"
                    ? "↓"
                    : i.kind === "ens-import"
                      ? "↳"
                      : "✓"}
              </span>
              <div className="af-entry">
                <span className="af-kind">
                  {i.kind === "trade"
                    ? "Position purchased"
                    : i.kind === "claim"
                      ? "Position settled"
                      : i.kind === "ens-import"
                        ? "ENS result imported"
                        : "Event resolved"}
                </span>
                <p>{describe(i)}</p>
                <a
                  href={`https://sepolia.etherscan.io/tx/${i.transactionHash}`}
                  target="_blank"
                  rel="noreferrer"
                >
                  View transaction ↗
                </a>
                <span className="af-block">Block {i.blockNumber}</span>
              </div>
            </li>
          ))}
      </ol>
      {!loading &&
        range &&
        !items.some((i) => filter === "all" || i.kind === filter) && (
          <div className="af-empty">
            <strong>No activity to show yet</strong>
            <p>
              Try another filter or load older history. New trades and results
              will appear here.
            </p>
          </div>
        )}
      {range && (
        <details className="af-details">
          <summary>About this history</summary>
          <p>
            Scanned blocks {range.fromBlock}–{range.toBlock}. Filters apply to
            loaded entries. Resolution entries may come from a squad vote or the
            engine owner’s administrative override.
          </p>
        </details>
      )}
      {cursor && (
        <button disabled={loading} onClick={() => void load(true)}>
          Load older history
        </button>
      )}
      {range && !cursor && <p>Reached the deployment block.</p>}
    </section>
  );
}
