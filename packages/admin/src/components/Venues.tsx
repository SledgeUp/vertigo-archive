"use client";

import { useState } from "react";
import { encodeFunctionData, type Address } from "viem";
import { displayName } from "@vertigo/design";
import { lopmmEngineAbi } from "@vertigo/protocol-client/abi";
import { addresses, explorer, uniswapPools } from "../lib/config";
import type { EngineView } from "../lib/data";
import { same } from "../lib/format";
import { useWallet } from "../lib/wallet";
import { AddressLink } from "./ui";

type Mode = 0 | 1 | 2;
const ZERO = "0x0000000000000000000000000000000000000000" as Address;

export const VENUES: Array<{ mode: Mode; label: string; detail: string }> = [
  { mode: 0, label: "1inch", detail: "Aqua · SwapVM" },
  { mode: 1, label: "Uniswap", detail: "v4 hook" },
  { mode: 2, label: "Both", detail: "one shared book" },
];

export const venueLabel = (mode: Mode) => VENUES[mode]?.label ?? "1inch";

function setVenueTx(engine: EngineView, mode: Mode) {
  const hook = (engine.uniswapHook ?? addresses.uniswapHook) || ZERO;
  if (mode !== 0 && hook === ZERO) throw new Error("No Uniswap hook deployed for this engine");
  return {
    to: engine.engine,
    data: encodeFunctionData({ abi: lopmmEngineAbi, functionName: "setVenue", args: [mode, hook] }),
  };
}

/** Segmented 1inch / Uniswap / Both switch. Sends engine.setVenue from the owner wallet. */
export function VenueSwitch({
  engine,
  refresh,
  hints = true,
}: {
  engine: EngineView;
  refresh(): Promise<void>;
  hints?: boolean;
}) {
  const { account, send } = useWallet();
  const [pending, setPending] = useState<Mode | null>(null);
  const [error, setError] = useState("");
  const isOwner = same(engine.owner, account);

  const choose = async (mode: Mode) => {
    if (mode === engine.venueMode || pending !== null) return;
    setError("");
    setPending(mode);
    try {
      await send(`Venue ${venueLabel(mode)}: ${displayName(engine.name)}`, setVenueTx(engine, mode));
      await refresh();
    } catch (e) {
      const err = e as { shortMessage?: string; message?: string };
      setError((err.shortMessage ?? err.message ?? String(e)).split("\n")[0]!.slice(0, 160));
    } finally {
      setPending(null);
    }
  };

  return (
    <div>
      <div className="venue-switch" role="radiogroup" aria-label={`Trading venue for ${displayName(engine.name)}`}>
        {VENUES.map((v) => (
          <button
            key={v.mode}
            role="radio"
            aria-checked={engine.venueMode === v.mode}
            disabled={!isOwner || pending !== null}
            className={pending === v.mode ? "is-pending" : undefined}
            onClick={() => void choose(v.mode)}
            title={isOwner ? `Switch to ${v.label}` : "Only the engine owner can switch venues"}
          >
            <b>{pending === v.mode ? "Switching…" : v.label}</b>
            <span>{v.detail}</span>
          </button>
        ))}
      </div>
      {hints && !account && <div className="muted venue-note">Connect the owner wallet to switch.</div>}
      {hints && account && !isOwner && <div className="muted venue-note">This wallet does not own this engine.</div>}
      {error && <div className="error">{error}</div>}
    </div>
  );
}

/** Venues page: every engine's switch, bulk apply and the live Uniswap wiring. */
export function VenuesPanel({ engines, refresh }: { engines: EngineView[]; refresh(): Promise<void> }) {
  const { account, send } = useWallet();
  const [bulk, setBulk] = useState<Mode | null>(null);
  const [error, setError] = useState("");
  const owned = engines.filter((e) => same(e.owner, account));

  const applyAll = async (mode: Mode) => {
    setError("");
    setBulk(mode);
    try {
      for (const engine of owned) {
        if (engine.venueMode === mode) continue;
        await send(`Venue ${venueLabel(mode)}: ${displayName(engine.name)}`, setVenueTx(engine, mode));
      }
      await refresh();
    } catch (e) {
      const err = e as { shortMessage?: string; message?: string };
      setError((err.shortMessage ?? err.message ?? String(e)).split("\n")[0]!.slice(0, 160));
    } finally {
      setBulk(null);
    }
  };

  const counts = [0, 1, 2].map((m) => engines.filter((e) => e.venueMode === m).length);

  return (
    <>
      <section className="venue-overview">
        <div className="card">
          <span className="v-index">How it works</span>
          <h3>Two venues, one engine</h3>
          <p className="muted">
            Every trade runs the same pricing, World ID allowance, reserve and position NFT inside the engine. The
            venue only decides which front door may reach it. The engine enforces the mode onchain, so a disabled
            venue reverts.
          </p>
          <div className="venue-legend">
            <div>
              <b>1inch</b>
              <span>Official Aqua registry · SwapVM router · opcode 0x20 Extruction</span>
            </div>
            <div>
              <b>Uniswap</b>
              <span>v4 PoolManager · Universal Router · VertigoUniswapHook beforeSwap</span>
            </div>
            <div>
              <b>Both</b>
              <span>Either door; one book and stateVersion, so a stale quote on one reverts on the other</span>
            </div>
          </div>
        </div>
        <div className="card">
          <span className="v-index">Uniswap v4 wiring</span>
          <h3>Live on Sepolia</h3>
          <div className="venue-facts">
            <span>Hook</span>
            {addresses.uniswapHook ? <AddressLink address={addresses.uniswapHook} /> : <span className="muted">Not deployed</span>}
            <span>PoolManager</span>
            {addresses.poolManager ? <AddressLink address={addresses.poolManager} /> : <span className="muted">—</span>}
            <span>Pools</span>
            <span className="mono">{Object.keys(uniswapPools).length} registered</span>
            <span>Engines</span>
            <span className="mono">
              {counts[0]} 1inch · {counts[1]} Uniswap · {counts[2]} both
            </span>
          </div>
          <div className="row" style={{ marginTop: "var(--s-4)" }}>
            {VENUES.map((v) => (
              <button
                key={v.mode}
                className="btn secondary"
                disabled={!owned.length || bulk !== null}
                onClick={() => void applyAll(v.mode)}
              >
                {bulk === v.mode ? "Applying…" : `All owned → ${v.label}`}
              </button>
            ))}
          </div>
          {!owned.length && <div className="muted venue-note">Connect the owner wallet to apply to all engines.</div>}
          {error && <div className="error">{error}</div>}
        </div>
      </section>

      <div className="ledger-wrap">
        <table className="venue-table">
          <thead>
            <tr>
              <th>Engine</th>
              <th>Current</th>
              <th>Switch venue</th>
              <th>Uniswap pool</th>
            </tr>
          </thead>
          <tbody>
            {engines.map((engine) => {
              const pool = uniswapPools[engine.engine.toLowerCase()];
              return (
                <tr key={engine.engine}>
                  <td>
                    {displayName(engine.name)}
                    <div className="muted mono" style={{ fontSize: "var(--fs-11)" }}>
                      <AddressLink address={engine.engine} />
                    </div>
                  </td>
                  <td>
                    <span className={`badge venue-${engine.venueMode}`}>{venueLabel(engine.venueMode)}</span>
                  </td>
                  <td style={{ minWidth: 330 }}>
                    <VenueSwitch engine={engine} refresh={refresh} hints={false} />
                  </td>
                  <td className="mono muted" style={{ fontSize: "var(--fs-11)" }}>
                    {pool ? (
                      <a href={`${explorer}/address/${addresses.poolManager}`} target="_blank" rel="noreferrer" title={pool}>
                        {pool.slice(0, 10)}…{pool.slice(-6)}
                      </a>
                    ) : (
                      "—"
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </>
  );
}
