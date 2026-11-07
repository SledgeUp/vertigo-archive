"use client";

import dynamic from "next/dynamic";
import { useEffect, useMemo, useState } from "react";
import type { Address } from "viem";
import {
  formatCoord,
  orbit,
  placeFor,
  type GeoPoint,
  type GlobeMarker,
} from "@vertigo/design";
import manifest from "../../../../deployments/11155111.json";
import { readSquadEvents, readSquadStats, type SquadEvent, type SquadStats } from "../lib/squad-events";
import { loadEventHistory, type EventHistory } from "../lib/event-history";
import { EventSheet, type SheetTarget } from "./EventSheet";
import { Sparkline } from "./Sparkline";
import { SquadActivity } from "./SquadActivity";

const Globe = dynamic(() => import("@vertigo/design/globe"), {
  ssr: false,
  loading: () => <div className="v-globe" />,
});

interface DeployedSquad {
  id: string;
  name: string;
  engine: Address;
  at: GeoPoint;
}

const MUMBAI = placeFor("Mumbai", "mumbai");
const SAMPLE_ID = "fx:squad";

/** Squads deployed on Sepolia; shown around the fixture sample and readable without a wallet. */
const listed = manifest as typeof manifest & {
  citySquads?: { squads: { name: string; engine: string }[] };
};
const DEPLOYED: DeployedSquad[] = [
  { name: "Public market", engine: manifest.engine as Address, isPublic: true },
  ...[
    ...manifest.hackathonSquads.squads,
    ...(listed.citySquads?.squads ?? []),
  ].map((s) => ({
    name: s.name,
    engine: s.engine as Address,
    isPublic: false,
  })),
].map(({ name, engine, isPublic }) => ({
  id: `live:${engine}`,
  name,
  engine,
  at: placeFor(name, engine, isPublic),
}));

const OUTCOME = ["No", "Yes", "Void"];
const vtest = (raw: bigint) =>
  (Number(raw) / 1e6).toLocaleString(undefined, { maximumFractionDigits: 2 });

interface FixtureEvent {
  id: number;
  question: string;
  state: number;
  outcome?: number | null;
}

export function SquadGlobe({
  markets,
  chosen,
  labels,
  liveMode = false,
  pools,
  onBuy,
}: {
  markets: FixtureEvent[];
  /** Event ids in the current slip, in order. */
  chosen: number[];
  labels: string[];
  liveMode?: boolean;
  pools?: { name: string; engine: Address }[];
  onBuy?: (engine: Address, eventId: number, yes: boolean) => void;
}) {
  const [selected, setSelected] = useState<string | null>(null);
  const [events, setEvents] = useState<SquadEvent[] | null>(null);
  const [error, setError] = useState("");
  const [sheet, setSheet] = useState<SheetTarget | null>(null);
  const [histories, setHistories] = useState<Record<number, EventHistory>>({});
  const [stats, setStats] = useState<Map<string, SquadStats>>(new Map());

  const deployed = useMemo(
    () =>
      pools
        ? pools.map((p) => ({
            ...p,
            id: `live:${p.engine}`,
            at: placeFor(
              p.name,
              p.engine,
              p.engine.toLowerCase() === manifest.engine.toLowerCase(),
            ),
          }))
        : DEPLOYED,
    [pools],
  );
  const openEvent = (id: number) => {
    if (!squad) return;
    setSheet({
      kind: "live",
      engine: squad.engine,
      eventId: id,
      text: events?.find((event) => event.id === id)?.text,
      squad: squad.name,
      onBuy: onBuy ? (yes) => onBuy(squad.engine, id, yes) : undefined,
    });
  };
  const squad = deployed.find((s) => s.id === selected) ?? null;

  // Collateral, liabilities and activity per squad, for marker sizes and the HUD (as in admin).
  useEffect(() => {
    let live = true;
    const load = () =>
      readSquadStats(deployed.map((s) => s.engine))
        .then((list) => live && setStats(new Map(list.map((x) => [x.engine.toLowerCase(), x]))))
        .catch(() => undefined);
    void load();
    const timer = setInterval(load, 60_000);
    return () => {
      live = false;
      clearInterval(timer);
    };
  }, [deployed]);
  const totals = useMemo(() => {
    const all = [...stats.values()];
    return {
      funds: all.reduce((a, x) => a + x.balanceUsdc, 0n),
      reserved: all.reduce((a, x) => a + x.reservedUsdc, 0n),
      open: all.reduce((a, x) => a + x.openMarkets, 0),
      positions: all.reduce((a, x) => a + x.positions, 0),
      engines: all.length,
    };
  }, [stats]);

  useEffect(() => {
    setEvents(null);
    setError("");
    if (!squad) return;
    let live = true;
    readSquadEvents(squad.engine)
      .then((list) => live && setEvents(list))
      .catch(
        () =>
          live &&
          setError(
            "Could not read this squad from Sepolia. Try again shortly.",
          ),
      );
    return () => {
      live = false;
    };
  }, [squad]);

  useEffect(() => {
    setHistories({});
    if (!squad || !events?.length) return;
    let live = true;
    for (const e of events) {
      loadEventHistory(squad.engine, e.id)
        .then((h) => {
          if (!live) return;
          setHistories((t) => ({ ...t, [e.id]: h }));
        })
        .catch(() => undefined);
    }
    return () => {
      live = false;
    };
  }, [squad, events]);

  const markers = useMemo<GlobeMarker[]>(() => {
    const max = [...stats.values()].reduce((m, x) => (x.balanceUsdc > m ? x.balanceUsdc : m), 1n);
    const list: GlobeMarker[] = deployed.map((s) => {
      const st = stats.get(s.engine.toLowerCase());
      const isPublic = s.engine.toLowerCase() === manifest.engine.toLowerCase();
      return {
        id: s.id,
        lat: s.at.lat,
        lng: s.at.lng,
        label: s.name,
        detail: st ? `${vtest(st.balanceUsdc)} vTEST` : "Squad markets",
        kind: isPublic ? "public" : "squad",
        tone: isPublic ? "silver" : "accent",
        weight: st ? Math.max(0.2, Number((st.balanceUsdc * 100n) / max) / 100) : 0.35,
        pinned: true,
      };
    });
    if (!liveMode)
      list.push({
        id: SAMPLE_ID,
        lat: MUMBAI.lat,
        lng: MUMBAI.lng,
        label: "Mumbai builders",
        detail: "Sample squad",
        kind: "squad",
        weight: 0.8,
        pinned: true,
      });
    if (!liveMode)
      markets.forEach((m, i) => {
        const at = orbit(MUMBAI, i, markets.length, 6);
        list.push({
          id: `fx:${m.id}`,
          lat: at.lat,
          lng: at.lng,
          label: labels[m.id] ?? m.question,
          detail: m.state === 2 ? "Final" : "Yes 50%",
          kind: "event",
          tone: chosen.includes(m.id) ? "accent" : "silver",
          pinned: chosen.includes(m.id),
        });
      });
    if (squad && events) {
      events.forEach((e, i) => {
        const at = orbit(squad.at, i, events.length, 5);
        list.push({
          id: `ev:${e.id}`,
          lat: at.lat,
          lng: at.lng,
          label: (e.text || `Event ${e.id}`).slice(0, 44),
          detail: e.resolved
            ? OUTCOME[e.outcome]
            : e.yes === null
              ? undefined
              : `Yes ${(e.yes * 100).toFixed(1)}%`,
          kind: "event",
          tone: e.resolved
            ? (["no", "yes", "void"] as const)[e.outcome]
            : "silver",
        });
      });
    }
    return list;
  }, [markets, chosen, labels, selected, squad, events, deployed, liveMode, stats]);

  const select = (id: string | null) => {
    if (!id) return setSelected(null);
    if (id.startsWith("fx:") && id !== SAMPLE_ID) {
      document
        .getElementById(`event-${id.slice(3)}`)
        ?.scrollIntoView({ behavior: "smooth", block: "center" });
      return;
    }
    if (id.startsWith("ev:")) {
      const eventId = Number(id.slice(3));
      if (events?.some((event) => event.id === eventId)) openEvent(eventId);
      return;
    }
    setSelected((prev) => (prev === id ? null : id));
  };

  const focus = squad?.at ?? (selected === SAMPLE_ID ? MUMBAI : null);

  return (
    <>
      <div className="constellation-stage v-survey">
        <Globe
          markers={markers}
          arcs={chosen
            .slice(1)
            .map((id, i) => ({ from: `fx:${chosen[i]}`, to: `fx:${id}` }))}
          selectedId={selected}
          onSelect={select}
          zoom
          ariaLabel="Globe of squads. Select a squad name to zoom in and see its events."
          fallback={<span className="fine">3D view unavailable</span>}
        />
        <div className="globe-hud" aria-hidden="true">
          <div className="tl">
            <span className="v-index">Total collateral</span>
            <span className="big">{totals.engines ? vtest(totals.funds) : "—"}</span>
            <span className="v-coord">vTEST across {totals.engines || deployed.length} squads</span>
          </div>
          <div className="tr">
            <span className="v-index">Open markets</span>
            <span className="big">{totals.engines ? totals.open : "—"}</span>
            <span className="v-coord">{totals.positions} positions bought</span>
          </div>
          <div className="bl">
            <span className="v-coord">{focus ? formatCoord(focus) : "Drag to survey · select a squad"}</span>
          </div>
          <div className="br">
            <span className="v-coord">Liabilities reserved {vtest(totals.reserved)}</span>
          </div>
        </div>
        {selected && (
          <aside
            className="squad-panel"
            aria-label={squad ? `${squad.name} events` : "Sample squad"}
          >
            <header>
              <div>
                <span className="mini-label">
                  {squad ? "Squad markets" : "Sample squad · fixture"}
                </span>
                <h3>{squad ? squad.name : "Mumbai builders"}</h3>
                {focus && <span className="v-coord">{formatCoord(focus)}</span>}
              </div>
              <button
                className="text-button"
                onClick={() => setSelected(null)}
                aria-label="Close squad panel"
              >
                ×
              </button>
            </header>
            {squad ? (
              <>
                {error && <p className="message error">{error}</p>}
                {!events && !error && (
                  <div className="squad-panel-loading">
                    <div className="v-skeleton" style={{ height: 14 }} />
                    <div
                      className="v-skeleton"
                      style={{ height: 14, width: "70%" }}
                    />
                    <div
                      className="v-skeleton"
                      style={{ height: 14, width: "85%" }}
                    />
                  </div>
                )}
                {events && events.length === 0 && (
                  <p className="fine">No events defined yet.</p>
                )}
                {events && events.length > 0 && (
                  <SquadActivity
                    events={events}
                    histories={histories}
                    onOpen={openEvent}
                  />
                )}
                {events && (
                  <ol className="squad-events">
                    {events.map((e) => (
                      <li key={e.id} id={`squad-ev:${e.id}`}>
                        <button
                          className="squad-event"
                          onClick={() => openEvent(e.id)}
                          aria-label={`Open market: ${e.text || `event ${e.id}`}`}
                        >
                          <span className="v-index">
                            {String(e.id).padStart(2, "0")}
                          </span>
                          <div>
                            <p>
                              {e.text || (
                                <span className="mono fine">
                                  {e.criteriaHash.slice(0, 18)}…
                                </span>
                              )}
                            </p>
                            <span className="fine">
                              {e.resolved
                                ? `Final: ${OUTCOME[e.outcome]}`
                                : e.state === 1
                                  ? "Closed"
                                  : "Open"}{" "}
                              · closes{" "}
                              {new Date(e.closesAt * 1000).toLocaleString(
                                undefined,
                                {
                                  month: "short",
                                  day: "numeric",
                                  hour: "2-digit",
                                  minute: "2-digit",
                                },
                              )}
                            </span>
                          </div>
                          <span className="squad-yes-col">
                            <span className="num squad-yes">
                              {e.yes === null
                                ? "—"
                                : `${(e.yes * 100).toFixed(1)}%`}
                            </span>
                            {histories[e.id] && (
                              <Sparkline
                                values={
                                  histories[e.id]!.points.length
                                    ? histories[e.id]!.points.map(
                                        (p) => Number(p.yesWad) / 1e18,
                                      )
                                    : [
                                        Number(histories[e.id]!.currentYesWad) /
                                          1e18,
                                      ]
                                }
                              />
                            )}
                          </span>
                        </button>
                      </li>
                    ))}
                  </ol>
                )}
                <p className="fine">
                  Squad markets. Select a market to see its price history and
                  activity.
                </p>
              </>
            ) : (
              <>
                <p className="fine">
                  {markets.length} fixture events orbit this squad. Pick sides
                  in the list below.
                </p>
                <ol className="squad-events">
                  {markets.map((m) => (
                    <li key={m.id}>
                      <span className="v-index">
                        {String(m.id).padStart(2, "0")}
                      </span>
                      <div>
                        <p>{m.question}</p>
                        <span className="fine">
                          {m.state === 2
                            ? `Final: ${OUTCOME[m.outcome ?? 0]}`
                            : "Open · fixture"}
                        </span>
                      </div>
                      <span className="num squad-yes">50%</span>
                    </li>
                  ))}
                </ol>
              </>
            )}
          </aside>
        )}
      </div>
      {sheet && <EventSheet target={sheet} onClose={() => setSheet(null)} />}
      <div className="graph-caption">
        <span>
          Select a squad to explore its markets
        </span>
        <span className="v-coord">{formatCoord(focus ?? MUMBAI)}</span>
      </div>
    </>
  );
}
