"use client";

import { useCallback, useEffect, useState } from "react";
import { addresses } from "../lib/config";
import { loadEngines, type EngineView } from "../lib/data";
import { same } from "../lib/format";
import { useWallet } from "../lib/wallet";
import { Dashboard } from "./Dashboard";
import { CreateEvents, ParlayBuilder, ResolvePanel } from "./Events";
import { CreateSquad, MembersAndInvites } from "./Squads";
import { SystemControls, Treasury } from "./System";
import { VotesPanel } from "./Votes";
import { ActivityFeed, ConnectBar } from "./ui";

const TABS = ["Dashboard", "Events & parlays", "Resolve", "Votes", "Squads & invites", "Treasury", "System"] as const;
type Tab = (typeof TABS)[number];

export function AdminConsole() {
  const { account } = useWallet();
  const [tab, setTab] = useState<Tab>("Dashboard");
  const [engines, setEngines] = useState<EngineView[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const refresh = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      setEngines(await loadEngines());
    } catch (e) {
      setError((e as Error).message.split("\n")[0] ?? "Failed to load engines");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const ownsSomething = engines.some((engine) => same(engine.owner, account));
  const props = { engines, refresh };

  return (
    <div className="shell">
      <div className="top">
        <div>
          <div className="brand">
            Vertigo <span>God Mode</span>
          </div>
          <div className="muted">
            Sepolia · factory <span className="mono">{addresses.factory}</span>
          </div>
        </div>
        <ConnectBar />
      </div>
      {account && (
        <div style={{ marginTop: 8 }}>
          <span className={`badge ${ownsSomething ? "god" : ""}`}>
            {ownsSomething ? "Admin wallet: owns engines" : "Not an engine owner: admin actions will revert"}
          </span>
        </div>
      )}
      <div className="tabs">
        {TABS.map((name) => (
          <button key={name} className={`tab ${tab === name ? "active" : ""}`} onClick={() => setTab(name)}>
            {name}
          </button>
        ))}
        <button className="tab" onClick={() => void refresh()} disabled={loading}>
          {loading ? "Loading…" : "↻ Refresh"}
        </button>
      </div>
      {error && <div className="error">{error}</div>}
      {tab === "Dashboard" && <Dashboard engines={engines} />}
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
      <ActivityFeed />
    </div>
  );
}
