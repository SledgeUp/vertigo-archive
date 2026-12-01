"use client";
import { useEffect, useState } from "react";
import { formatUnits, type Address } from "viem";
import { readSquadStats } from "../lib/squad-stats";

type Totals = {
  balance: bigint;
  reserved: bigint;
  open: number;
  positions: number;
  squads: number;
};

const points = (raw: bigint) =>
  Number(formatUnits(raw, 6)).toLocaleString(undefined, {
    maximumFractionDigits: 0,
  });

/** Totals across every squad pool, read directly from the engines. */
export function MarketOverview({ engines }: { engines: Address[] }) {
  const [totals, setTotals] = useState<Totals | null>(null);
  const [failed, setFailed] = useState(false);
  const key = engines.join(",");
  useEffect(() => {
    let active = true;
    setFailed(false);
    readSquadStats(engines)
      .then((stats) => {
        if (!active) return;
        setTotals(
          stats.reduce<Totals>(
            (t, s) => ({
              balance: t.balance + s.balanceUsdc,
              reserved: t.reserved + s.reservedUsdc,
              open: t.open + s.openMarkets,
              positions: t.positions + s.positions,
              squads: t.squads + 1,
            }),
            { balance: 0n, reserved: 0n, open: 0, positions: 0, squads: 0 },
          ),
        );
        setFailed(stats.length < engines.length);
      })
      .catch(() => active && setFailed(true));
    return () => {
      active = false;
    };
    // `key` captures the engine list without re-running on a new array identity.
  }, [key]);

  const items: [string, string][] = [
    ["Squads", totals ? String(totals.squads) : "—"],
    ["Open markets", totals ? String(totals.open) : "—"],
    ["Positions", totals ? totals.positions.toLocaleString() : "—"],
    ["Pool balance", totals ? `${points(totals.balance)} vTEST` : "—"],
    ["Reserved for payouts", totals ? `${points(totals.reserved)} vTEST` : "—"],
  ];
  return (
    <section className="overview" aria-label="Market overview">
      <dl className="overview-stats">
        {items.map(([label, value]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd className="num">{value}</dd>
          </div>
        ))}
      </dl>
      {failed && (
        <p className="fine">
          Some squads could not be read; totals may be incomplete.
        </p>
      )}
    </section>
  );
}
