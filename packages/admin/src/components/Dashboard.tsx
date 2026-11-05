"use client";

import type { EngineView } from "../lib/data";
import { outcomeLabel, pct, stateLabel, usdc, when } from "../lib/format";
import { AddressLink } from "./ui";

export function Dashboard({ engines }: { engines: EngineView[] }) {
  return (
    <div className="grid">
      {engines.map((engine) => (
        <div className="card" key={engine.engine}>
          <h3>
            {engine.name}{" "}
            <span className="badge">{engine.promotional ? "public · promotional" : "squad · private pool"}</span>
          </h3>
          <div className="sub">
            engine <AddressLink address={engine.engine} /> · owner <AddressLink address={engine.owner} /> · positions{" "}
            <AddressLink address={engine.positions} />
          </div>
          <div className="stats">
            <div className="stat"><b>{usdc(engine.balanceUsdc)}</b><span>collateral</span></div>
            <div className="stat"><b>{usdc(engine.reservedUsdc)}</b><span>reserved</span></div>
            <div className="stat"><b>{(engine.nextPositionId - 1n).toString()}</b><span>positions</span></div>
            <div className="stat"><b>{engine.stateVersion.toString()}</b><span>state version</span></div>
            <div className="stat"><b>{engine.members.length}</b><span>members</span></div>
            <div className="stat"><b>{(Number(engine.liquidityWad) / 1e18).toFixed(0)}</b><span>liquidity b</span></div>
          </div>
          <table>
            <thead>
              <tr><th>#</th><th>Event</th><th>Yes</th><th>State</th><th>Closes</th></tr>
            </thead>
            <tbody>
              {engine.events.filter((e) => e.defined).map((event) => (
                <tr key={event.id}>
                  <td>{event.id}</td>
                  <td>{event.text || <span className="muted mono">{event.criteriaHash.slice(0, 12)}…</span>}</td>
                  <td>{pct(event.yesWad)}</td>
                  <td>
                    {event.resolved ? (
                      <span className={`badge ${["no", "yes", "void"][event.outcome]}`}>{outcomeLabel(event.outcome)}</span>
                    ) : (
                      stateLabel(event.state)
                    )}
                  </td>
                  <td className="muted">{when(event.closesAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {!engine.events.some((e) => e.defined) && <div className="muted">No events yet.</div>}
        </div>
      ))}
    </div>
  );
}
