"use client";
import { useState, useEffect } from "react";
import {
  createWalletClient,
  createPublicClient,
  custom,
  formatUnits,
  erc20Abi,
  parseAbi,
  type Address,
  type Hex,
  type EIP1193Provider,
} from "viem";
import { sepolia } from "viem/chains";
import { createClient } from "@vertigo/protocol-client";
import dynamic from "next/dynamic";
import {
  displayName,
  formatCoord,
  orbit,
  placeFor,
  type GlobeMarker,
} from "@vertigo/design";
import { Voting } from "./voting";
import { Activity } from "./activity";
import { EnsOutcomes } from "./ens-outcomes";
import { Squads } from "./squads";
import { EventSheet, type SheetTarget } from "../components/EventSheet";
import { LiveMarketGrid } from "../components/LiveMarketGrid";
import { EnsPermissions } from "./ens-permissions";
const api = createClient();
const permit2Abi = [
  {
    type: "function",
    name: "allowance",
    stateMutability: "view",
    inputs: [
      { name: "user", type: "address" },
      { name: "token", type: "address" },
      { name: "spender", type: "address" },
    ],
    outputs: [
      { name: "amount", type: "uint160" },
      { name: "expiration", type: "uint48" },
      { name: "nonce", type: "uint48" },
    ],
  },
] as const;
const Globe = dynamic(() => import("@vertigo/design/globe"), {
  ssr: false,
  loading: () => <div className="v-globe" />,
});
type Tx = { to: Address; data: Hex; value?: string };
export function LiveTrading({
  wallet,
  provider,
  onVerify,
  parent,
  activeTab = "Explore",
  onTrade,
}: {
  wallet: Address | null;
  provider?: EIP1193Provider;
  onVerify: () => void;
  parent: string | null;
  activeTab?: string;
  onTrade?: () => void;
}) {
  const [joinMode, setJoinMode] = useState(false);
  useEffect(
    () => setJoinMode(new URLSearchParams(window.location.search).has("e")),
    [],
  );
  const [squadData, setSquadData] = useState<any>(null);
  async function refreshSquads() {
    setSquadData(await api.request("/api/live/squads"));
  }
  useEffect(() => {
    void refreshSquads().catch((e) => setError(e.message));
  }, []);
  const [sheet, setSheet] = useState<SheetTarget | null>(null);
  const [sales, setSales] = useState<Record<string, any>>({});
  // Squad clicked on the globe: a small panel over the map lists its events.
  const [squadPanel, setSquadPanel] = useState(false);
  // A Buy from the all-squads grid: switch to that squad, then add the leg once it loads.
  const [pendingLeg, setPendingLeg] = useState<{
    engine: string;
    eventId: number;
    yes: boolean;
  } | null>(null);
  const [engine, setEngine] = useState("mumbai"),
    [market, setMarket] = useState<any>(null),
    [legs, setLegs] = useState<{ eventId: number; yes: boolean }[]>([]),
    [budget, setBudget] = useState("2"),
    [quote, setQuote] = useState<any>(null),
    [positions, setPositions] = useState<any[]>([]),
    [cursor, setCursor] = useState<number | null>(1),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [notice, setNotice] = useState(""),
    [hash, setHash] = useState<Hex | null>(null),
    [confirmedTrade, setConfirmedTrade] = useState<{
      quoteId: string;
      hash: Hex;
    } | null>(null);
  const [preferencesReady, setPreferencesReady] = useState(false);
  useEffect(() => {
    try {
      const saved = localStorage.getItem("vertigo:selected-pool");
      if (saved && /^(mumbai|public|0x[0-9a-fA-F]{40})$/.test(saved))
        setEngine(saved);
    } catch {}
    setPreferencesReady(true);
  }, []);
  useEffect(() => {
    if (preferencesReady) {
      try {
        localStorage.setItem("vertigo:selected-pool", engine);
      } catch {}
    }
  }, [engine, preferencesReady]);

  async function load() {
    setMarket(
      await api.request(
        `/api/live/market?${new URLSearchParams({ engine, ...(wallet ? { wallet } : {}) })}`,
      ),
    );
  }
  useEffect(() => {
    setQuote(null);
    setLegs([]);
    setPositions([]);
    setCursor(1);
    setMarket(null);
    let active = true;
    api
      .request(
        `/api/live/market?${new URLSearchParams({ engine, ...(wallet ? { wallet } : {}) })}`,
      )
      .then((m) => {
        if (active) setMarket(m);
      })
      .catch((e) => {
        if (active) setError(e.message);
      });
    return () => {
      active = false;
    };
  }, [engine, wallet]);
  async function run(fn: () => Promise<void>) {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await fn();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Transaction failed");
    } finally {
      setBusy(false);
    }
  }
  function clients() {
    if (!wallet || !provider)
      throw new Error("Connect and sign in with your trading wallet.");
    return {
      wc: createWalletClient({ chain: sepolia, transport: custom(provider) }),
      pc: createPublicClient({ chain: sepolia, transport: custom(provider) }),
    };
  }
  async function send(tx: Tx, onSubmitted?: (hash: `0x${string}`) => void) {
    const { wc, pc } = clients();
    if ((await wc.getChainId()) !== 11155111)
      throw new Error("Switch your selected wallet to Sepolia.");
    const accounts = await wc.getAddresses();
    if (accounts[0]?.toLowerCase() !== wallet!.toLowerCase())
      throw new Error("Wallet changed. Connect and sign in again.");
    await pc.call({
      account: wallet!,
      to: tx.to,
      data: tx.data,
      value: BigInt(tx.value ?? 0),
    });
    const h = await wc.sendTransaction({
      account: wallet!,
      to: tx.to,
      data: tx.data,
      value: BigInt(tx.value ?? 0),
    });
    setHash(h);
    onSubmitted?.(h);
    const r = await pc.waitForTransactionReceipt({ hash: h });
    if (r.status !== "success")
      throw new Error("Transaction reverted. Review a fresh quote.");
    return h;
  }
  async function list(reset = false) {
    const r = await api.request<any>(
      `/api/live/positions?engine=${engine}&cursor=${reset ? 1 : (cursor ?? 1)}`,
    );
    setPositions((p) =>
      reset
        ? r.positions
        : [
            ...p,
            ...r.positions.filter(
              (n: any) => !p.some((old) => old.positionId === n.positionId),
            ),
          ],
    );
    setCursor(r.nextCursor);
  }
  function select(eventId: number, yes: boolean) {
    setQuote(null);
    setLegs((old) => {
      const found = old.find((l) => l.eventId === eventId);
      if (found?.yes === yes) return old.filter((l) => l.eventId !== eventId);
      if (!found && old.length >= 3) return old;
      return [
        ...old.filter((l) => l.eventId !== eventId),
        { eventId, yes },
      ].sort((a, b) => a.eventId - b.eventId);
    });
  }
  async function mint() {
    await send(await api.request<Tx>(`/api/live/mint?engine=${engine}`, {}));
    await load();
    setNotice("20 vTEST added to your wallet.");
  }
  function applySharedSlip(p: any) {
    const eventIds = Array.from({ length: 8 }, (_, id) => id).filter(
      (id) => (p.mask & (1 << id)) !== 0,
    );
    if (
      !eventIds.length ||
      eventIds.length > 3 ||
      eventIds.some(
        (id: number) =>
          market.events.find((e: any) => e.id === id)?.state !== 0,
      )
    ) {
      setError(
        "This shared slip includes unavailable events. Choose open events instead.",
      );
      return;
    }
    setQuote(null);
    setLegs(
      eventIds.map((eventId: number, i: number) => ({
        eventId,
        yes: ((p.side >> (eventIds.length - 1 - i)) & 1) === 1,
      })),
    );
  }
  async function getQuote() {
    setQuote(null);
    setQuote(
      await api.request("/api/live/quote", {
        engineId: engine,
        legs,
        budget: budget.trim(),
      }),
    );
  }
  async function buy() {
    if (Date.now() / 1000 >= quote.expiresAt)
      throw new Error("Quote expired. Review a fresh quote.");
    const { pc } = clients();
    // The engine's venue is chosen by the operator in the admin portal; the backend returns the
    // matching transactions, so the member never picks one.
    if (quote.venue === "uniswap") {
      // Uniswap v4: collateral -> Permit2 -> Universal Router, each only when missing.
      for (const a of quote.approvals ?? []) {
        const needed = BigInt(a.amount);
        if (a.kind === "erc20") {
          const current = await pc.readContract({
            address: a.token,
            abi: erc20Abi,
            functionName: "allowance",
            args: [wallet!, a.spender],
          });
          if (current < needed) await send(a.tx);
        } else {
          const [amount, expiration] = await pc.readContract({
            address: a.permit2,
            abi: permit2Abi,
            functionName: "allowance",
            args: [wallet!, a.token, a.spender],
          });
          if (amount < needed || expiration <= Math.floor(Date.now() / 1000))
            await send(a.tx);
        }
      }
      if (Date.now() / 1000 >= quote.expiresAt)
        throw new Error(
          "Approvals succeeded but the quote expired. Get a fresh quote; approvals remain onchain.",
        );
    } else {
      await pc.call({
        account: wallet!,
        to: quote.quote.to,
        data: quote.quote.data,
      });
      const allowance = await pc.readContract({
        address: market.collateral,
        abi: erc20Abi,
        functionName: "allowance",
        args: [wallet!, market.router],
      });
      if (allowance < BigInt(quote.totalPaymentUsdc)) {
        await send(quote.approve);
      }
      if (Date.now() / 1000 >= quote.expiresAt)
        throw new Error(
          "Approval succeeded but quote expired. Get a fresh quote; approval remains onchain.",
        );
      await pc.call({
        account: wallet!,
        to: quote.quote.to,
        data: quote.quote.data,
      });
    }
    const h = await send(quote.transaction);
    setConfirmedTrade({ quoteId: quote.id, hash: h });
    setQuote(null);
    await api.request("/api/live/confirm", {
      quoteId: quote.id,
      hash: h,
    });
    setQuote(null);
    await load();
    await list(true);
    setNotice("Purchase confirmed. Position NFT is held by your wallet.");
  }
  async function verifyConfirmed() {
    await api.request("/api/live/confirm", confirmedTrade);
    await load();
    await list(true);
    setNotice("Confirmed purchase verified and positions refreshed.");
  }
  async function claim(p: any) {
    await send(p.claim);
    await list(true);
    await load();
    setNotice("Claim confirmed and position refreshed.");
  }
  async function priceSale(p: any) {
    const sale = await api.request("/api/live/sell", {
      engineId: engine,
      positionId: String(p.positionId),
    });
    setSales((all) => ({ ...all, [String(p.positionId)]: sale }));
  }
  async function sell(p: any) {
    const id = String(p.positionId);
    let sale = sales[id];
    if (!sale || Date.now() / 1000 >= sale.expiresAt) {
      await priceSale(p);
      throw new Error("The sale price refreshed. Check it and sell again.");
    }
    const { pc } = clients();
    // One position approval to the contract that moves it: the 1inch router or the engine.
    const approved = await pc.readContract({
      address: market.positions,
      abi: parseAbi(["function getApproved(uint256) view returns (address)"]),
      functionName: "getApproved",
      args: [BigInt(id)],
    });
    if (approved.toLowerCase() !== String(sale.spender).toLowerCase()) await send(sale.approve);
    try {
      await send(sale.transaction);
    } catch (e) {
      // The price moved between quote and signature; drop the stale quote so the next click reprices.
      setSales((all) => ({ ...all, [id]: undefined }));
      throw e;
    }
    setSales((all) => ({ ...all, [id]: undefined }));
    await list(true);
    await load();
    setNotice(
      `Sold position #${id} for ${sale.refund} test tokens via ${sale.venue === "uniswap" ? "Uniswap v4" : "1inch Aqua"}.`,
    );
  }

  const engines: any[] = squadData?.engines || [
    { id: "mumbai", name: "Mumbai squad", address: "mumbai" },
    { id: "public", name: "Public market", address: "public" },
  ];
  const current = engines.find((e) => e.id === engine);
  function openEvent(e: any) {
    if (!market) return;
    setSheet({
      kind: "live",
      engine: market.engine,
      positions: market.positions,
      eventId: e.id,
      squad: displayName(current?.ensName || current?.name || engine),
      text: e.title || e.publishedText || e.question,
      onBuy: e.state === 0 && !busy ? (yes) => select(e.id, yes) : undefined,
      unavailable: "This market is no longer open.",
    });
  }
  function tradeFromGrid(address: string, eventId: number, yes: boolean) {
    const target =
      engines.find((e) => String(e.address).toLowerCase() === address.toLowerCase())?.id ??
      (String(market?.engine).toLowerCase() === address.toLowerCase() ? engine : address);
    setPendingLeg({ engine: address.toLowerCase(), eventId, yes });
    setEngine(target);
  }
  useEffect(() => {
    if (!pendingLeg || !market || String(market.engine).toLowerCase() !== pendingLeg.engine) return;
    select(pendingLeg.eventId, pendingLeg.yes);
    setPendingLeg(null);
    document.querySelector(".lt-slip, .slip")?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [market, pendingLeg]);

  const [search, setSearch] = useState("");
  const [category, setCategory] = useState("All");
  useEffect(() => {
    setSearch("");
    setCategory("All");
  }, [engine]);
  const categories = [
    ...new Set<string>(
      (market?.events || []).map((e: any) => e.category).filter(Boolean),
    ),
  ];
  const shownEvents = (market?.events || []).filter(
    (e: any) =>
      (category === "All" || e.category === category) &&
      `${e.title || e.publishedText || e.question}`
        .toLowerCase()
        .includes(search.toLowerCase()),
  );

  const center = placeFor(
    current?.name ?? engine,
    current?.address ?? engine,
    engine === "public",
  );
  const openEvents: any[] = market?.events ?? [];
  const markers: GlobeMarker[] = [
    ...engines.map((e) => {
      const at = placeFor(e.name, e.address ?? e.id, e.id === "public");
      return {
        id: e.id,
        lat: at.lat,
        lng: at.lng,
        label: displayName(e.ensName || e.name),
        kind: e.id === "public" ? ("public" as const) : ("squad" as const),
        tone: e.id === engine ? ("accent" as const) : ("silver" as const),
        weight: e.id === engine ? 0.9 : 0.4,
        pinned: true,
      };
    }),
    ...openEvents.map((e, i) => {
      const at = orbit(center, i, openEvents.length);
      return {
        id: `event:${e.id}`,
        lat: at.lat,
        lng: at.lng,
        label: (
          e.title ||
          e.publishedText ||
          e.question ||
          `Event ${e.id}`
        ).slice(0, 44),
        detail: `Yes ${(Number(e.probability) * 100).toFixed(1)}%`,
        kind: "event" as const,
        tone: legs.some((l) => l.eventId === e.id)
          ? ("accent" as const)
          : ("silver" as const),
      };
    }),
  ];
  const arcs = legs.slice(1).map((l, i) => ({
    from: `event:${legs[i]!.eventId}`,
    to: `event:${l.eventId}`,
  }));
  const eventName = (id: number) => {
    const e = openEvents.find((x) => x.id === id);
    return e ? e.title || e.publishedText || e.question : `Event ${id}`;
  };
  const stateOf = (e: any) =>
    e.resolved
      ? "Resolved"
      : Date.now() / 1000 >= Number(e.closesAt)
        ? "Closed"
        : "Open";

  return (
    <section className="live-trading">
      {(busy || error || notice || hash) && (
        <div className="lt-messages">
          {busy && (
            <p role="status" className="message">
              Waiting for the RPC or your wallet…
            </p>
          )}
          {error && (
            <p role="alert" className="message error">
              {error}
            </p>
          )}
          {notice && (
            <p role="status" className="message success">
              {notice}
            </p>
          )}
          {hash && (
            <a
              className="lt-tx"
              href={`https://sepolia.etherscan.io/tx/${hash}`}
              target="_blank"
              rel="noreferrer"
            >
              View latest transaction ↗
            </a>
          )}
        </div>
      )}

      <div className="lt-explore" hidden={activeTab !== "Explore"}>
        <div className="lt-main">
          <div className={`lt-stage v-survey${squadPanel ? " has-panel" : ""}`}>
            <Globe
              markers={markers}
              arcs={arcs}
              selectedId={engine}
              distance={3.8}
              zoom
              onSelect={(id) => {
                if (!id || busy) return;
                if (id.startsWith("event:")) {
                  const e = openEvents.find((x) => `event:${x.id}` === id);
                  if (e) openEvent(e);
                  return;
                }
                setError("");
                setEngine(id);
                setSquadPanel(true);
              }}
              ariaLabel="Globe of live markets. Select a squad to trade its events."
              fallback={<span className="fine">3D view unavailable</span>}
            />
            {squadPanel && (
              <aside
                className="squad-panel"
                aria-label={`${displayName(current?.ensName || current?.name || engine)} events`}
              >
                <header>
                  <div>
                    <span className="mini-label">Live on Sepolia</span>
                    <h3>{displayName(current?.ensName || current?.name || engine)}</h3>
                    <span className="v-coord">{formatCoord(center)}</span>
                  </div>
                  <button
                    className="text-button"
                    onClick={() => setSquadPanel(false)}
                    aria-label="Close squad panel"
                  >
                    ×
                  </button>
                </header>
                {!market ? (
                  <div className="squad-panel-loading">
                    <div className="v-skeleton" style={{ height: 14 }} />
                    <div className="v-skeleton" style={{ height: 14, width: "70%" }} />
                    <div className="v-skeleton" style={{ height: 14, width: "85%" }} />
                  </div>
                ) : openEvents.length === 0 ? (
                  <p className="fine">No events defined yet.</p>
                ) : (
                  <ol className="squad-events">
                    {openEvents.map((e) => (
                      <li key={e.id}>
                        <button
                          className="squad-event"
                          onClick={() => openEvent(e)}
                          aria-label={`Open market: ${e.title || e.publishedText || e.question || `event ${e.id}`}`}
                        >
                          <span className="v-index">{String(e.id).padStart(2, "0")}</span>
                          <div>
                            <p>{e.title || e.publishedText || e.question || `Event ${e.id}`}</p>
                            <span className="fine">
                              {e.resolved
                                ? `Final: ${["No", "Yes", "Void"][e.outcome] ?? "—"}`
                                : e.state === 1
                                  ? "Closed"
                                  : "Open"}{" "}
                              · closes{" "}
                              {new Date(Number(e.closesAt) * 1000).toLocaleString(undefined, {
                                month: "short",
                                day: "numeric",
                                hour: "2-digit",
                                minute: "2-digit",
                              })}
                            </span>
                          </div>
                          <span className="squad-yes-col">
                            <span className="num squad-yes">
                              {(Number(e.probability) * 100).toFixed(1)}%
                            </span>
                          </span>
                        </button>
                      </li>
                    ))}
                  </ol>
                )}
                <p className="fine">Select a market to see its price history, activity and Buy Yes / No.</p>
              </aside>
            )}
            <div className="lt-hud" aria-hidden="true">
              <div>
                <span className="v-index">Market</span>
                <strong>
                  {displayName(current?.ensName || current?.name || engine)}
                </strong>
                <span className="v-coord">{formatCoord(center)}</span>
              </div>
              <div className="lt-hud-right">
                <span className="v-index">Open events</span>
                <strong className="num">
                  {openEvents.filter((e) => e.state === 0).length}
                </strong>
              </div>
            </div>
          </div>

          <div className="lt-toolbar">
            <label className="lt-market">
              <span>Market</span>
              <select
                value={engine}
                disabled={busy}
                onChange={(e) => {
                  setError("");
                  setEngine(e.target.value);
                }}
              >
                {!engines.some((e: any) => e.id === engine) && (
                  <option value={engine}>Loading saved pool…</option>
                )}
                {engines.map((e: any) => (
                  <option key={e.id} value={e.id}>
                    {e.name}
                  </option>
                ))}
              </select>
            </label>
            <button
              className="secondary"
              disabled={busy}
              onClick={() => void run(load)}
            >
              Refresh
            </button>
            <button
              className="secondary"
              disabled={busy || !wallet}
              onClick={onVerify}
            >
              Verify with World ID
            </button>
            {market && (
              <button
                className="secondary"
                disabled={busy || !wallet}
                onClick={() => void run(mint)}
              >
                Get 20 vTEST
              </button>
            )}
          </div>

          {squadData?.featuredPools?.length > 0 && (
            <div className="featured-pools" aria-label="New event collections">
              {squadData.featuredPools.map((p: any) => (
                <button
                  key={p.engine}
                  disabled={busy}
                  aria-pressed={engine.toLowerCase() === p.engine.toLowerCase()}
                  onClick={() => setEngine(p.engine.toLowerCase())}
                >
                  <span className="mini-label">
                    New collection · {p.count} events
                  </span>
                  <strong>{p.name}</strong>
                  <span>Explore →</span>
                </button>
              ))}
            </div>
          )}
          {!market && !error && (
            <p role="status" className="lt-loading">
              Loading contract state from Sepolia…
            </p>
          )}

          {market?.squad && market.squad.parlays.length > 0 && (
            <div className="lt-shared">
              <span className="mini-label">
                Shared slips · {market.squad.members.length} members
              </span>
              <div className="lt-chips">
                {market.squad.parlays.map((p: any) => (
                  <button
                    key={p.index}
                    className="chip"
                    disabled={busy}
                    onClick={() => applySharedSlip(p)}
                  >
                    {p.title}
                  </button>
                ))}
              </div>
            </div>
          )}

          {market && (
            <div className="market-browser">
              <div className="market-browser-head">
                <div>
                  <span className="mini-label">
                    {current?.name || "Markets"}
                  </span>
                  <h2>
                    Explore events <small>{market.events.length}</small>
                  </h2>
                </div>
                <label className="market-search">
                  <span className="sr-only">Search this pool</span>
                  <input
                    type="search"
                    placeholder="Search this pool…"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                  />
                </label>
              </div>
              {categories.length > 0 && (
                <div className="category-filters" aria-label="Event categories">
                  {["All", ...categories].map((c) => (
                    <button
                      key={c}
                      aria-pressed={category === c}
                      onClick={() => setCategory(c)}
                    >
                      {c}
                    </button>
                  ))}
                </div>
              )}
              {!shownEvents.length && (
                <p role="status">
                  No matching events. Try another search or category.
                </p>
              )}
            </div>
          )}
          {market && (
            <div className="live-events">
              {shownEvents.map((e: any, index: number) => {
                const prob = Number(e.probability) * 100;
                const chosen = legs.find((l) => l.eventId === e.id);
                return (
                  <article
                    key={e.id}
                    id={`live-event-${e.id}`}
                    className={`is-clickable${chosen ? " is-chosen" : ""}`}
                    role="button"
                    tabIndex={0}
                    aria-label={`Open market: ${e.publishedText || e.question}`}
                    onClick={(ev) => {
                      if ((ev.target as HTMLElement).closest("button, a")) return;
                      openEvent(e);
                    }}
                    onKeyDown={(ev) => {
                      if (ev.target !== ev.currentTarget || (ev.key !== "Enter" && ev.key !== " ")) return;
                      ev.preventDefault();
                      (ev.currentTarget as HTMLElement).click();
                    }}
                  >
                    <header>
                      <span className="v-index">
                        {e.category || `Event ${e.id}`}
                      </span>
                      <span
                        className={`state state-${stateOf(e).toLowerCase()}`}
                      >
                        {stateOf(e)}
                      </span>
                    </header>
                    <h3>{e.title || e.publishedText || e.question}</h3>
                    {e.measurementDate && (
                      <p className="fine">
                        English Wikipedia views ·{" "}
                        {new Date(
                          `${e.measurementDate}T00:00:00Z`,
                        ).toLocaleDateString(undefined, {
                          day: "numeric",
                          month: "short",
                          timeZone: "UTC",
                        })}{" "}
                        UTC
                      </p>
                    )}
                    <details className="event-rules">
                      <summary>How this resolves</summary>
                      <p>{e.publishedText || e.question}</p>
                      <p className="mono">
                        Resolver {e.resolver} · Criteria {e.criteriaHash}
                      </p>
                    </details>
                    <div className="prob">
                      <span className="num">{prob.toFixed(1)}</span>
                      <small>% Yes</small>
                      <span className="prob-bar">
                        <i style={{ width: `${Math.min(100, prob)}%` }} />
                      </span>
                    </div>
                    <div className="sides">
                      {[true, false].map((yes) => (
                        <button
                          key={String(yes)}
                          className={`side ${yes ? "yes" : "no"}`}
                          aria-pressed={legs.some(
                            (l) => l.eventId === e.id && l.yes === yes,
                          )}
                          disabled={busy || e.state !== 0}
                          onClick={() => select(e.id, yes)}
                        >
                          {yes ? "Yes" : "No"}
                        </button>
                      ))}
                    </div>
                    <p className="fine meta">
                      Closes{" "}
                      {new Date(Number(e.closesAt) * 1000).toLocaleString()}
                    </p>
                  </article>
                );
              })}
            </div>
          )}
        </div>

        <aside className="lt-console" aria-label="Funds console">
          <div className="lt-console-head">
            <span className="mini-label">Your prediction</span>
            <span className="slip-count">
              {legs.length}
              <small>/3</small>
            </span>
          </div>
          <div className="lt-balance">
            <span className="fine">Wallet balance</span>
            <strong className="num">
              {market?.balance == null
                ? "—"
                : formatUnits(BigInt(market.balance), 6)}
            </strong>
            <span className="fine">
              {wallet ? "vTEST" : "Connect a wallet to trade"} ·{" "}
              {displayName(current?.ensName || current?.name || engine)}
            </span>
          </div>

          <div className="lt-legs">
            {legs.length === 0 ? (
              <p className="slip-empty">
                Select one to three events. Every outcome's payout is shown
                before you buy.
              </p>
            ) : (
              legs.map((l, i) => (
                <div className="lt-leg" key={l.eventId}>
                  <span className="v-index">
                    {String(i + 1).padStart(2, "0")}
                  </span>
                  <span className="lt-leg-name">{eventName(l.eventId)}</span>
                  <button
                    className={`side-pill ${l.yes ? "yes" : "no"}`}
                    disabled={busy}
                    onClick={() => select(l.eventId, !l.yes)}
                    title="Switch side"
                  >
                    {l.yes ? "Yes" : "No"}
                  </button>
                  <button
                    className="text-button"
                    aria-label="Remove leg"
                    disabled={busy}
                    onClick={() => select(l.eventId, l.yes)}
                  >
                    ×
                  </button>
                </div>
              ))
            )}
          </div>

          <label className="lt-amount">
            <span>Amount to spend</span>
            <div className="lt-amount-field">
              <input
                value={budget}
                inputMode="decimal"
                disabled={busy}
                onChange={(e) => {
                  setBudget(e.target.value);
                  setQuote(null);
                }}
              />
              <span>vTEST</span>
            </div>
          </label>
          <p className="fine">
            Includes fees. Any unused tokens stay in your wallet.
          </p>

          <button
            className="primary full"
            disabled={busy || !wallet || !legs.length}
            onClick={() => void run(getQuote)}
          >
            Get real quote and payouts
          </button>

          {quote && (
            <div className="lt-quote">
              <div className="lt-total">
                <span className="fine">Total</span>
                <strong className="num">{quote.total}</strong>
                <span className="fine">test tokens</span>
              </div>
              <dl className="lt-breakdown">
                <div>
                  <dt>Entered</dt>
                  <dd className="num">{quote.budget}</dd>
                </div>
                <div>
                  <dt>Price</dt>
                  <dd className="num">{quote.premium}</dd>
                </div>
                <div>
                  <dt>Fee</dt>
                  <dd className="num">{quote.fee}</dd>
                </div>
              </dl>
              {quote.warnings?.map((warning: string) => (
                <p key={warning} className="message">
                  {warning}
                </p>
              ))}
              <div className="payout-scroll">
                <table>
                  <thead>
                    <tr>
                      <th>Outcome</th>
                      <th>Payout</th>
                      <th>Net</th>
                    </tr>
                  </thead>
                  <tbody>
                    {quote.rows.map((r: any) => (
                      <tr key={r.scenario}>
                        <td>{r.scenario}</td>
                        <td className="num">{r.payout}</td>
                        <td
                          className={`num ${String(r.net).startsWith("-") ? "neg" : "pos"}`}
                        >
                          {r.net}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="fine">
                Expires {new Date(quote.expiresAt * 1000).toLocaleTimeString()}{" "}
                · World {quote.authorizationEnvironment}
              </p>
              <button
                className="primary full"
                disabled={
                  busy || quote.owner.toLowerCase() !== wallet?.toLowerCase()
                }
                onClick={() => void run(buy)}
              >
                Approve if needed, then buy position
              </button>
            </div>
          )}
          {confirmedTrade && (
            <button
              className="secondary full"
              disabled={busy || !wallet}
              onClick={() => void run(verifyConfirmed)}
            >
              Verify confirmed purchase
            </button>
          )}
          <p className="slip-disclaimer">Sepolia · vTEST has no cash value.</p>
        </aside>
      </div>
        <LiveMarketGrid onBuy={tradeFromGrid} />

      <div className="lt-positions" hidden={activeTab !== "Positions"}>
        <div className="lt-section-head">
          <div>
            <span className="mini-label">Portfolio</span>
            <h2>Your positions</h2>
          </div>
          <div className="lt-toolbar">
            <button
              className="secondary"
              disabled={busy || !wallet}
              onClick={() => void run(() => list(true))}
            >
              Refresh owned positions
            </button>
            {cursor !== null && (
              <button
                className="secondary"
                disabled={busy || !wallet}
                onClick={() => void run(() => list())}
              >
                Scan next positions
              </button>
            )}
          </div>
        </div>
        {positions.length === 0 && (
          <div className="empty-state">
            {wallet
              ? "No positions loaded yet. Refresh to scan this market."
              : "Connect a wallet to see its positions."}
          </div>
        )}
        <div className="lt-position-grid">
          {positions.map((p) => (
            <article key={p.positionId} className="position">
              <header>
                <span className="v-index">Position</span>
                <span
                  className={`state state-${String(p.status).toLowerCase()}`}
                >
                  {p.status}
                </span>
              </header>
              <h3 className="num">#{p.positionId}</h3>
              <p className="fine mono">Owner {String(p.owner).slice(0, 10)}…</p>
              <div className="lt-payouts">
                {p.payoutsWad.map((v: string, i: number) => (
                  <span key={i} className="num">
                    {Number(formatUnits(BigInt(v), 18)).toLocaleString(
                      undefined,
                      {
                        maximumFractionDigits: 4,
                      },
                    )}
                  </span>
                ))}
              </div>
              <p>
                {p.status === "sold"
                  ? `Sold for ${formatUnits(BigInt(p.payoutUsdc), 6)} test tokens (paid ${formatUnits(BigInt(p.paidUsdc), 6)}).`
                  : p.payoutUsdc === null
                    ? "Exact payout will be known when all selected events resolve."
                    : `${p.status === "claimed" ? "Paid" : "Final payout"}: ${formatUnits(BigInt(p.payoutUsdc), 6)} test tokens`}
              </p>
              {p.canSell ? (
                <>
                  {sales[String(p.positionId)] ? (
                    <button
                      className="primary full"
                      disabled={busy}
                      onClick={() => void run(() => sell(p))}
                    >
                      Sell for {sales[String(p.positionId)].refund} test tokens
                    </button>
                  ) : (
                    <button
                      className="secondary full"
                      disabled={busy}
                      onClick={() => void run(() => priceSale(p))}
                    >
                      Get sell price
                    </button>
                  )}
                  <p className="fine">
                    {sales[String(p.positionId)]
                      ? `Paid ${sales[String(p.positionId)].paid} · fee ${sales[String(p.positionId)].fee} · via ${sales[String(p.positionId)].venue === "uniswap" ? "Uniswap v4" : "1inch Aqua"}. The price holds until someone else trades.`
                      : "Sell back to the market before the event closes, or hold to resolution."}
                  </p>
                </>
              ) : p.status === "sold" ? null : (
                <>
                  <button
                    className={p.canClaim ? "primary full" : "secondary full"}
                    disabled={busy || !p.canClaim}
                    onClick={() => void run(() => claim(p))}
                  >
                    {p.status === "lost"
                      ? "Close zero-payout position"
                      : "Simulate and claim"}
                  </button>
                  <p className="fine">
                    {p.status === "open" && p.legs.length > 1
                      ? "Multi-event positions are held to resolution."
                      : "Claims need every selected event resolved and this wallet to hold the NFT."}
                  </p>
                </>
              )}
            </article>
          ))}
        </div>
      </div>

      <div className="lt-squad" hidden={activeTab !== "Squad" && !joinMode}>
        <button className="secondary" disabled={busy} onClick={onTrade}>
          Trade the selected squad
        </button>
        <Squads
          wallet={wallet}
          engine={engine}
          market={market}
          data={squadData}
          clients={clients}
          send={send}
          run={run}
          busy={busy}
          refresh={async () => {
            await refreshSquads();
            await load();
          }}
          choose={(id: string) =>
            setEngine(
              squadData?.engines.find(
                (e: any) =>
                  e.id === id || e.address.toLowerCase() === id.toLowerCase(),
              )?.id || id,
            )
          }
        />
        <Voting
          engine={engine}
          market={market}
          wallet={wallet}
          send={send}
          run={run}
          busy={busy}
          active={activeTab === "Squad"}
          refresh={async () => {
            await load();
            if (wallet) await list(true);
          }}
        />
        <EnsOutcomes
          engine={engine}
          market={market}
          wallet={wallet}
          clients={clients}
          send={send}
          run={run}
          busy={busy}
        />
        <EnsPermissions wallet={wallet} provider={provider} parent={parent} />
      </div>
      <Activity
        engine={engine}
        active={activeTab === "Squad" || activeTab === "Positions"}
      />
      {sheet && <EventSheet target={sheet} onClose={() => setSheet(null)} />}
    </section>
  );
}
