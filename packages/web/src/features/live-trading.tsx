"use client";
import { useState, useEffect, useMemo, useRef } from "react";
import {
  createWalletClient,
  createPublicClient,
  custom,
  formatUnits,
  type Address,
  type Hex,
  type EIP1193Provider,
} from "viem";
import { sepolia } from "viem/chains";
import { createClient } from "@vertigo/protocol-client";
import { SquadPicker } from "../components/SquadPicker";
import { PositionDialog } from "../components/PositionDialog";
import { LiveMarketGrid } from "../components/LiveMarketGrid";
import { MarketOverview } from "../components/MarketOverview";
import { LIVE_ENGINES } from "../lib/event-history";
import { Voting } from "./voting";
import { Activity } from "./activity";
import { SquadWorkspace } from "../components/SquadWorkspace";
import { useFeedback } from "../components/Feedback";
import { Squads } from "./squads";
const api = createClient();

type Tx = { to: Address; data: Hex; value?: string };
export function LiveTrading({
  wallet,
  provider,
  activeTab = "Explore",
  onTrade,
  onOpenCount,
}: {
  wallet: Address | null;
  provider?: EIP1193Provider;
  activeTab?: string;
  onTrade?: () => void;
  onOpenCount?: (count: number | null, partial: boolean) => void;
}) {
  const feedback = useFeedback();
  const [portfolioScope, setPortfolioScope] = useState("all");
  const [detailKey, setDetailKey] = useState<string | null>(null);
  const [failedSquads, setFailedSquads] = useState<string[]>([]);
  const countCallback = useRef(onOpenCount);
  countCallback.current = onOpenCount;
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
  const [engine, setEngine] = useState("mumbai"),
    [market, setMarket] = useState<any>(null),
    [positions, setPositions] = useState<any[]>([]),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [notice, setNotice] = useState(""),
    [hash, setHash] = useState<Hex | null>(null);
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
    feedback({
      id: "action",
      title: "Preparing your request…",
      kind: "progress",
    });
    try {
      await fn();
      feedback({ id: "action", title: "Request completed.", kind: "success" });
    } catch (e) {
      const message = e instanceof Error ? e.message : "Transaction failed";
      setError(message);
      feedback({ id: "action", title: message, kind: "error" });
    } finally {
      setBusy(false);
    }
  }
  function clients() {
    if (!wallet || !provider)
      throw new Error("Connect and sign in with your wallet.");
    return {
      wc: createWalletClient({ chain: sepolia, transport: custom(provider) }),
      pc: createPublicClient({ chain: sepolia, transport: custom(provider) }),
    };
  }
  async function send(
    tx: Tx,
    onSubmitted?: (hash: `0x${string}`) => void,
    label = "Transaction",
  ) {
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
    feedback({
      id: "action",
      title: `${label}: confirm in your wallet.`,
      kind: "progress",
    });
    const h = await wc.sendTransaction({
      account: wallet!,
      to: tx.to,
      data: tx.data,
      value: BigInt(tx.value ?? 0),
    });
    setHash(h);
    feedback({
      id: "action",
      title: `${label} submitted. Waiting for confirmation…`,
      kind: "progress",
      hash: h,
    });
    onSubmitted?.(h);
    const r = await pc.waitForTransactionReceipt({ hash: h });
    if (r.status !== "success")
      throw new Error("Transaction reverted.");
    feedback({
      id: "action",
      title: `${label} confirmed.`,
      kind: "success",
      hash: h,
    });
    return h;
  }
  useEffect(() => {
    if (notice)
      feedback({
        id: "result",
        title: notice,
        kind: "success",
        hash: hash || undefined,
      });
  }, [notice, feedback]);
  const [positionsLoading, setPositionsLoading] = useState(false);
  const [positionsError, setPositionsError] = useState("");
  const positionsGeneration = useRef(0);
  const portfolioRequest = useRef(0);
  useEffect(() => {
    const generation = ++positionsGeneration.current;
    setPositions([]);
    setPositionsError("");
    setFailedSquads([]);
    setPortfolioScope("all");
    countCallback.current?.(null, false);
    if (!wallet) {
      setPositionsLoading(false);
      return;
    }
    void list(true, generation).catch(() => {});
    const timer = setInterval(() => {
      void list(true, generation).catch(() => {});
    }, 60000);
    return () => {
      clearInterval(timer);
      positionsGeneration.current++;
    };
  }, [wallet]);
  async function list(
    _reset = false,
    generation = positionsGeneration.current,
  ) {
    if (!wallet) return;
    const request = ++portfolioRequest.current;
    setPositionsLoading(true);
    setPositionsError("");
    try {
      const r = await api.request<any>("/api/live/portfolio");
      if (
        generation !== positionsGeneration.current ||
        request !== portfolioRequest.current
      )
        return;
      setPositions(r.positions);
      setFailedSquads(r.failedSquads);
      countCallback.current?.(r.openCount, r.failedSquads.length > 0);
    } catch (e) {
      if (
        generation === positionsGeneration.current &&
        request === portfolioRequest.current
      )
        setPositionsError(
          "Positions could not be loaded. Please retry in a moment.",
        );
      throw e;
    } finally {
      if (
        generation === positionsGeneration.current &&
        request === portfolioRequest.current
      )
        setPositionsLoading(false);
    }
  }
  const positionKey = (p: any) => `${p.engine.toLowerCase()}:${p.positionId}`;
  async function claim(p: any) {
    await send(p.claim, undefined, "Payout claim");
    await list(true);
    await load();
    setNotice("Claim confirmed and position refreshed.");
  }

  const engines: any[] = squadData?.engines || [
    { id: "mumbai", name: "Mumbai squad", address: "mumbai" },
    { id: "public", name: "Public market", address: "public" },
  ];
  const current = engines.find((e) => e.id === engine);
  const livePools = useMemo(
    () =>
      squadData?.engines?.map((e: any) => ({
        name: e.name,
        engine: e.address as Address,
      })) || LIVE_ENGINES,
    [squadData],
  );
  const poolEngines = useMemo(
    () => livePools.map((p: { engine: Address }) => p.engine),
    [livePools],
  );
  const shownPositions = positions.filter(
    (p) =>
      portfolioScope === "all" || p.engine.toLowerCase() === portfolioScope,
  );
  return (
    <section className="live-trading">
      {(busy || error || notice || hash) && (
        <div className="lt-messages">
          {busy && (
            <p role="status" className="message">
              Waiting for confirmation…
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
              View transaction
            </a>
          )}
        </div>
      )}

      <div className="lt-explore" hidden={activeTab !== "Explore"}>
        <header className="lt-section-head">
          <div>
            <span className="mini-label">Markets</span>
            <h2>Every squad market</h2>
            <p className="fine">
              Trading is closed. Prices and history stay visible, and resolved
              positions can be claimed from My predictions.
            </p>
          </div>
        </header>
        <MarketOverview engines={poolEngines} />
        <LiveMarketGrid pools={livePools} />
      </div>

      <div className="lt-positions" hidden={activeTab !== "Positions"}>
        <div className="lt-section-head">
          <div>
            <span className="mini-label">Portfolio</span>
            <h2>My predictions</h2>
            <p className="fine">
              {portfolioScope === "all"
                ? "All squads"
                : engines.find(
                    (e) => e.address.toLowerCase() === portfolioScope,
                  )?.name}{" "}
              · {positions.length} loaded
            </p>
          </div>
          <div className="lt-toolbar">
            <button
              className="secondary"
              disabled={busy || !wallet}
              onClick={() => void run(() => list(true))}
            >
              Refresh positions
            </button>
          </div>
        </div>
        <div
          className="market-categories squad-chips"
          role="group"
          aria-label="Positions by squad"
        >
          <button
            aria-pressed={portfolioScope === "all"}
            onClick={() => setPortfolioScope("all")}
          >
            All squads
          </button>
          {engines.map((e) => (
            <button
              aria-pressed={portfolioScope === e.address.toLowerCase()}
              disabled={busy}
              key={e.id}
              onClick={() => setPortfolioScope(e.address.toLowerCase())}
            >
              {e.name}
            </button>
          ))}
        </div>
        {failedSquads.length > 0 && (
          <p role="status" className="message">
            Some squads could not be read: {failedSquads.join(", ")}. Positions
            and counts may be incomplete.{" "}
            <button
              onClick={() => void list(true).catch(() => {})}
              disabled={positionsLoading}
            >
              Retry squads
            </button>
          </p>
        )}
        {positionsError && (
          <div className="message error" role="alert">
            {positionsError}{" "}
            <button
              disabled={positionsLoading}
              onClick={() => void list(true).catch(() => {})}
            >
              Retry positions
            </button>
          </div>
        )}
        {positionsLoading && <p role="status">Loading your positions…</p>}
        {!positionsLoading &&
          !positionsError &&
          !failedSquads.length &&
          shownPositions.length === 0 && (
            <div className="empty-state">
              {wallet
                ? portfolioScope === "all"
                  ? "This wallet holds no positions."
                  : "This wallet holds no positions in this squad."
                : "Connect a wallet to see its positions and claim resolved payouts."}
            </div>
          )}
        <div className="lt-position-grid">
          {shownPositions.map((p) => (
            <article key={positionKey(p)} className="position position-card">
              <div
                className="position-preview"
                onClick={() => setDetailKey(positionKey(p))}
              >
                <header>
                  <span className="v-index">Position</span>
                  <span
                    className={`state state-${String(p.status).toLowerCase()}`}
                  >
                    {p.status}
                  </span>
                </header>
                <span className="mini-label">{p.squadName}</span>
                <h3 className="num">#{p.positionId}</h3>

                <ul className="position-legs">
                  {p.legs.map((leg: any) => (
                    <li key={leg.eventId}>
                      <span className={leg.yes ? "pos" : "neg"}>
                        {leg.yes ? "Yes" : "No"}
                      </span>
                      <span>{leg.question || `Event ${leg.eventId}`}</span>
                    </li>
                  ))}
                </ul>
                <p className="fine">
                  Paid {formatUnits(BigInt(p.paidUsdc), 6)} vTEST
                </p>
                <button
                  type="button"
                  className="position-expand-label"
                  aria-haspopup="dialog"
                  onClick={(e) => {
                    e.stopPropagation();
                    setDetailKey(positionKey(p));
                  }}
                >
                  <span>View details & payouts</span>
                  <span aria-hidden="true">↗</span>
                </button>
              </div>
              {detailKey === positionKey(p) && (
                <PositionDialog
                  eyebrow={p.squadName}
                  title={`#${p.positionId}`}
                  status={String(p.status)}
                  onClose={() => setDetailKey(null)}
                >
                  <ul className="position-legs">
                    {p.legs.map((leg: any) => (
                      <li key={leg.eventId}>
                        <span className={leg.yes ? "pos" : "neg"}>
                          {leg.yes ? "Yes" : "No"}
                        </span>
                        <span>{leg.question || `Event ${leg.eventId}`}</span>
                      </li>
                    ))}
                  </ul>
                  <div className="position-metrics">
                    <div>
                      <span>Amount paid</span>
                      <strong>
                        {formatUnits(BigInt(p.paidUsdc), 6)}{" "}
                        <small>vTEST</small>
                      </strong>
                    </div>
                    <div>
                      <span>Maximum payout</span>
                      <strong>
                        {formatUnits(
                          p.payoutsWad.reduce(
                            (max: bigint, value: string) =>
                              BigInt(value) > max ? BigInt(value) : max,
                            0n,
                          ) /
                            10n ** 12n,
                          6,
                        )}{" "}
                        <small>vTEST</small>
                      </strong>
                    </div>
                    <div>
                      <span>Owner</span>
                      <strong className="position-owner">
                        {String(p.owner).slice(0, 6)}…
                        {String(p.owner).slice(-4)}
                      </strong>
                    </div>
                  </div>
                  <p className="fine">Payouts were fixed when this position was bought.</p>
                  <section className="position-payouts">
                    <h4>Possible payouts</h4>
                    <div className="payout-scroll">
                      <table>
                        <thead>
                          <tr>
                            <th>Event outcomes</th>
                            {p.legs.length > 1 && <th>Legs right</th>}
                            <th>Payout · vTEST</th>
                            <th>Net · vTEST</th>
                          </tr>
                        </thead>
                        <tbody>
                          {p.payoutsWad
                            .map((value: string, pattern: number) => ({
                              value,
                              pattern,
                            }))
                            .sort((a: any, b: any) =>
                              BigInt(b.value) > BigInt(a.value)
                                ? 1
                                : BigInt(b.value) < BigInt(a.value)
                                  ? -1
                                  : 0,
                            )
                            .map(
                              ({
                                value,
                                pattern,
                              }: {
                                value: string;
                                pattern: number;
                              }) => (
                                <tr key={pattern}>
                                  <td>
                                    {p.legs
                                      .map(
                                        (leg: any, index: number) =>
                                          `#${leg.eventId} ${(pattern >> (p.legs.length - 1 - index)) & 1 ? "Yes" : "No"}`,
                                      )
                                      .join(" · ")}
                                  </td>
                                  {p.legs.length > 1 && (
                                    <td className="num">
                                      {
                                        p.legs.filter(
                                          (leg: any, index: number) =>
                                            (((pattern >>
                                              (p.legs.length - 1 - index)) &
                                              1) ===
                                              1) ===
                                            leg.yes,
                                        ).length
                                      }{" "}
                                      of {p.legs.length}
                                    </td>
                                  )}
                                  <td>
                                    {formatUnits(BigInt(value) / 10n ** 12n, 6)}
                                  </td>
                                  <td>
                                    {formatUnits(
                                      BigInt(value) / 10n ** 12n -
                                        BigInt(p.paidUsdc),
                                      6,
                                    )}
                                  </td>
                                </tr>
                              ),
                            )}
                        </tbody>
                      </table>
                    </div>
                    <p className="fine">
                      Payout is the amount received. Net subtracts what you
                      paid, so a payout can still be a net loss.
                    </p>
                  </section>

                  <p>
                    {p.status === "sold"
                      ? `Sold for ${formatUnits(BigInt(p.payoutUsdc), 6)} vTEST (paid ${formatUnits(BigInt(p.paidUsdc), 6)}).`
                      : p.payoutUsdc === null
                        ? "The payout is known once every event in this position resolves."
                        : `${p.status === "claimed" ? "Paid" : "Final payout"}: ${formatUnits(BigInt(p.payoutUsdc), 6)} vTEST`}
                  </p>
                  {p.status === "sold" ? null : (
                    <>
                      <button
                        className={
                          p.canClaim ? "primary full" : "secondary full"
                        }
                        disabled={busy || !p.canClaim}
                        onClick={() => void run(() => claim(p))}
                      >
                        {p.status === "lost"
                          ? "Close zero-payout position"
                          : p.status === "claimed"
                            ? "Claimed"
                            : "Claim payout"}
                      </button>
                      <p className="fine">
                        {p.status === "open"
                          ? "You can claim once every event in this position resolves."
                          : "Claiming sends the payout to the wallet holding this position."}
                      </p>
                    </>
                  )}
                </PositionDialog>
              )}
            </article>
          ))}
        </div>
      </div>

      <div className="lt-squad" hidden={activeTab !== "Squad" && !joinMode}>
        <SquadWorkspace
          name={current?.name || "Your squad"}
          engine={market?.engine}
          members={market?.squad?.members?.length ?? 0}
          events={market?.events?.length ?? 0}
          wallet={wallet}
          busy={busy}
          onTrade={onTrade}
          picker={
            <SquadPicker
              value={engine}
              disabled={busy}
              onChange={setEngine}
              options={engines.map((e: any) => ({
                id: e.id,
                name: e.name,
                note: e.id === "public" ? "Public pool" : undefined,
              }))}
            />
          }
        >
          <Squads
            wallet={wallet}
            engine={engine}
            market={market}
            data={squadData}
            clients={clients}
            choose={(id: string) =>
              setEngine(
                squadData?.engines.find(
                  (e: any) =>
                    e.id === id || e.address.toLowerCase() === id.toLowerCase(),
                )?.id || id,
              )
            }
            send={send}
            run={run}
            busy={busy}
            refresh={async () => {
              await refreshSquads();
              await load();
            }}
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
          <Activity
            engine={engine}
            active={activeTab === "Squad" || joinMode}
          />
        </SquadWorkspace>
      </div>
    </section>
  );
}
