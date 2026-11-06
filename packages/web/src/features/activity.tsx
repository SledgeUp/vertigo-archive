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
          e instanceof Error ? e.message : "History could not be loaded.",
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
    <section aria-label="Live activity">
      <h2>Live activity</h2>
      <p>
        History for the selected pool. Includes trades, signed ENS imports,
        resolutions and claims. New transactions appear after two more blocks. A
        resolution entry may come from a vote or the engine owner's
        administrative override.
      </p>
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
        Refresh latest activity
      </button>
      {error && (
        <p role="alert">
          {error}{" "}
          <button disabled={loading} onClick={() => void load(false)}>
            Retry latest
          </button>
        </p>
      )}
      <div aria-live="polite">
        {loading
          ? "Loading onchain history…"
          : `${items.length} entries loaded.`}
      </div>
      <ol>
        {items
          .filter((i) => filter === "all" || i.kind === filter)
          .map((i) => (
            <li key={`${i.transactionHash}:${i.logIndex}`}>
              <p>{describe(i)}</p>
              <a
                href={`https://sepolia.etherscan.io/tx/${i.transactionHash}`}
                target="_blank"
                rel="noreferrer"
              >
                View transaction · block {i.blockNumber} · log {i.logIndex}
              </a>
            </li>
          ))}
      </ol>
      {!loading &&
        range &&
        !items.some((i) => filter === "all" || i.kind === filter) && (
          <p>
            No matching activity in the loaded history. Older blocks may contain
            more.
          </p>
        )}
      {range && (
        <p>
          Last scanned blocks {range.fromBlock}–{range.toBlock}. Filters apply
          to loaded entries.
        </p>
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
