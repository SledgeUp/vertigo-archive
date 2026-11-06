"use client";

import { useCallback, useEffect, useState } from "react";
import { addresses, publicClient } from "../lib/config";
import { loadEngines, loadSystem, type EngineView, type SystemView } from "../lib/data";
import { same, usdc } from "../lib/format";
import { useWallet } from "../lib/wallet";
import { Dashboard } from "./Dashboard";
import { CreateEvents, ParlayBuilder, ResolvePanel } from "./Events";
import { CreateSquad, MembersAndInvites } from "./Squads";
import { SystemControls, Treasury } from "./System";
import { VenuesPanel } from "./Venues";
import { VotesPanel } from "./Votes";
import { ActivityFeed, AddressLink, ConnectBar } from "./ui";

const TABS = ["Command", "Venues", "Events & parlays", "Resolve", "Votes", "Squads & invites", "Treasury", "System"] as const;
export type Tab = (typeof TABS)[number];

const HEADINGS: Record<Tab, [string, string]> = {
  Command: ["Command", "Every engine on Sepolia: collateral, liabilities and open markets."],
  Venues: ["Venues", "Choose where each engine trades: 1inch Aqua or Uniswap v4. The app follows automatically."],
  "Events & parlays": ["Events & parlays", "Define events with frozen criteria and publish parlay presets."],
  Resolve: ["Resolve", "Post final outcomes. Results are immutable once written."],
  Votes: ["Votes", "Squad resolution: proposal, challenge, vote and finalize."],
  "Squads & invites": ["Squads & invites", "Create funded squads, manage members and signed invites."],
  Treasury: ["Treasury", "Mint test collateral, fund engines, withdraw excess above reserves."],
  System: ["System", "Gate, signer, engine registration and upgrades."],
};

export function AdminConsole() {
  const { account } = useWallet();
  const [tab, setTab] = useState<Tab>("Command");
  const [engines, setEngines] = useState<EngineView[]>([]);
  const [system, setSystem] = useState<SystemView | null>(null);
  const [block, setBlock] = useState<bigint | null>(null);
  const [loading, setLoading] = useState(true);
  const [syncedAt, setSyncedAt] = useState<Date | null>(null);
  const [error, setError] = useState("");

  const refresh = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const [list, sys] = await Promise.all([loadEngines(), loadSystem().catch(() => null)]);
      setEngines(list);
      if (sys) setSystem(sys);
      setSyncedAt(new Date());
    } catch (e) {
      setError((e as Error).message.split("\n")[0] ?? "Failed to load engines");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  useEffect(() => {
    let live = true;
    const poll = () =>
      publicClient
        .getBlockNumber()
        .then((n) => live && setBlock(n))
        .catch(() => undefined);
    void poll();
    const id = setInterval(poll, 12_000);
    return () => {
      live = false;
      clearInterval(id);
    };
  }, []);

  const ownsSomething = engines.some((engine) => same(engine.owner, account));
  const tvl = engines.reduce((sum, e) => sum + e.balanceUsdc, 0n);
  const reserved = engines.reduce((sum, e) => sum + e.reservedUsdc, 0n);
  const props = { engines, refresh };
  const [title, subtitle] = HEADINGS[tab];

  return (
    <div className="cmd">
      <aside className="cmd-rail">
        <div className="cmd-brand">
          <b>VERTIGO</b>
          <span>Command</span>
        </div>
        <nav className="cmd-nav" aria-label="Sections">
          {TABS.map((name, i) => (
            <button key={name} aria-current={tab === name ? "page" : undefined} onClick={() => setTab(name)}>
              <span className="v-index">{String(i + 1).padStart(2, "0")}</span>
              {name}
            </button>
          ))}
        </nav>
        <div className="cmd-rail-foot">
          <button className="v-btn" onClick={() => void refresh()} disabled={loading}>
            {loading ? "Syncing…" : "Sync chain state"}
          </button>
          <span className="v-coord">
            {syncedAt ? `Synced ${syncedAt.toLocaleTimeString()}` : "Not synced yet"}
          </span>
          <span className="v-coord">
            Factory <AddressLink address={addresses.factory} />
          </span>
        </div>
      </aside>

      <div className="cmd-main">
        <header className="cmd-strip">
          <div className="cmd-cell">
            <small>Network</small>
            <b>
              <span className={`pulse${block === null ? " off" : ""}`} />
              Sepolia {block !== null ? `#${block.toLocaleString()}` : ""}
            </b>
          </div>
          <div className="cmd-cell">
            <small>Capacity gate</small>
            <b>{system ? (system.gatePaused ? "Paused" : "Active") : "—"}</b>
          </div>
          <div className="cmd-cell">
            <small>Engines</small>
            <b>{engines.length || "—"}</b>
          </div>
          <div className="cmd-cell">
            <small>Collateral / reserved</small>
            <b>
              {usdc(tvl)} / {usdc(reserved)}
            </b>
          </div>
          {account && (
            <div className="cmd-cell">
              <small>Authority</small>
              <b style={{ color: ownsSomething ? "var(--accent)" : "var(--warn)" }}>
                {ownsSomething ? "Operator" : "Read-only"}
              </b>
            </div>
          )}
          <div className="cmd-cell cmd-wallet">
            <ConnectBar />
          </div>
        </header>

        <main className="cmd-content">
          <div className="cmd-head">
            <div>
              <h1>{title}</h1>
              <p>{subtitle}</p>
            </div>
          </div>
          {account && !ownsSomething && engines.length > 0 && (
            <div className="banner" style={{ margin: "0 0 var(--s-5)" }}>
              This wallet owns no engine. Admin transactions will revert; reads still work.
            </div>
          )}
          {error && <div className="error">{error}</div>}
          {tab === "Command" && (
            <Dashboard engines={engines} loading={loading && !engines.length} go={setTab} refresh={refresh} />
          )}
          {tab === "Venues" && <VenuesPanel engines={engines} refresh={refresh} />}
          {tab === "Events & parlays" && (
            <div className="grid">
              <CreateEvents {...props} />
              <ParlayBuilder {...props} />
            </div>
          )}
          {tab === "Resolve" && <ResolvePanel {...props} />}
          {tab === "Votes" && <VotesPanel {...props} />}
          {tab === "Squads & invites" && (
            <div className="grid">
              <CreateSquad {...props} />
              <MembersAndInvites {...props} />
            </div>
          )}
          {tab === "Treasury" && <Treasury {...props} />}
          {tab === "System" && <SystemControls {...props} />}
        </main>
      </div>
      <ActivityFeed />
    </div>
  );
}
