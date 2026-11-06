"use client";
import { useState, type ReactNode } from "react";
const panels = [
  ["overview", "Your squad", "Members, invites & events", "01"],
  ["voting", "Voting room", "Review, challenge & decide", "02"],
  ["outcomes", "Publish a result", "Sign & share through ENS", "03"],
  ["permissions", "ENS access", "Manage publishing permissions", "04"],
  ["activity", "Activity", "Trades, results & payouts", "05"],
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
          <span className="sw-eyebrow">A space for your people</span>
          <h1>
            Better predictions.
            <br />
            <span>Made together.</span>
          </h1>
          <p>Bring friends, share ideas, and decide outcomes as a squad.</p>
        </div>
        <button
          className="primary"
          disabled={busy || !engine}
          onClick={onTrade}
        >
          Trade this squad <span aria-hidden="true">↗</span>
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
          Explore any squad. Connect and sign in with your wallet when you’re
          ready to join, create or vote.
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
          <p>
            One squad. One shared pool.
            <br />
            Everyone owns their positions.
          </p>
        </nav>
        <div className="sw-content">
          {panels.map(([id], i) => (
            <div key={id} hidden={panel !== id} className="sw-panel">
              {id === "outcomes" && (
                <ol className="sw-steps">
                  <li>
                    <b>1</b>
                    <span>
                      Sign<small>Proposer wallet</small>
                    </span>
                  </li>
                  <li>
                    <b>2</b>
                    <span>
                      Publish<small>Two ENS records</small>
                    </span>
                  </li>
                  <li>
                    <b>3</b>
                    <span>
                      Import<small>After event closes</small>
                    </span>
                  </li>
                </ol>
              )}
              {children[i]}
              {id === "outcomes" && (
                <button
                  className="secondary sw-next"
                  onClick={() => setPanel("voting")}
                  disabled={busy}
                >
                  Continue to the voting room →
                </button>
              )}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
