"use client";
import { useState, type ReactNode } from "react";
const panels = [
  ["overview", "Members", "Members, invitations & results", "01"],
  ["voting", "Voting", "Review, challenge & decide", "02"],
  ["activity", "Activity", "Trades, results & payouts", "03"],
] as const;
export function SquadWorkspace({
  name,
  engine,
  members,
  events,
  wallet,
  busy,
  onTrade,
  picker,
  children,
}: {
  name: string;
  engine?: string;
  members: number;
  events: number;
  wallet: string | null;
  busy: boolean;
  onTrade?: () => void;
  picker: ReactNode;
  children: ReactNode[];
}) {
  const [panel, setPanel] = useState("overview");
  return (
    <div className="squad-workspace">
      <header className="sw-heading">
        <div>
          <span className="sw-eyebrow">Squads</span>
          <h1>Your squad</h1>
          <p>Members, votes and results for each squad market.</p>
        </div>
        <button
          className="primary"
          disabled={busy || !engine}
          onClick={onTrade}
        >
          View markets
        </button>
      </header>
      <div className="sw-context">
        <div className="sw-avatar" aria-hidden="true">
          {name.slice(0, 1).toUpperCase()}
        </div>
        <div className="sw-current">
          <span className="sw-eyebrow">Selected squad</span>
          {picker}
        </div>
        <div className="sw-stat">
          <strong>{members}</strong>
          <span>Members</span>
        </div>
        <div className="sw-stat">
          <strong>
            {events}
            <small> / 8</small>
          </strong>
          <span>Events</span>
        </div>
        <span className="sw-badge">
          {wallet ? "Wallet connected" : "Browsing"}
        </span>
      </div>
      {!wallet && (
        <p className="sw-callout">
          Browse any squad. Connect a wallet to join, vote or claim.
        </p>
      )}
      <div className="sw-layout">
        <nav className="sw-nav" aria-label="Squad tools">
          {panels.map(([id, title, subtitle, index]) => (
            <button
              key={id}
              aria-current={panel === id ? "page" : undefined}
              disabled={busy}
              onClick={() => setPanel(id)}
            >
              <span className="sw-nav-index">{index}</span>
              <span>
                <strong>{title}</strong>
                <small>{subtitle}</small>
              </span>
              <span aria-hidden="true">↗</span>
            </button>
          ))}
        </nav>
        <div className="sw-content">
          {panels.map(([id], i) => (
            <div key={id} hidden={panel !== id} className="sw-panel">
              {children[i]}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
