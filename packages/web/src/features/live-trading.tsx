"use client";
import { useState, useEffect, useMemo, useRef } from "react";
import {
  createWalletClient,
  createPublicClient,
  custom,
  formatUnits,
  parseUnits,
  erc20Abi,
  parseAbi,
  type Address,
  type Hex,
  type EIP1193Provider,
} from "viem";
import { sepolia } from "viem/chains";
import { createClient } from "@vertigo/protocol-client";
import { displayName } from "@vertigo/design";
import { SquadGlobe } from "../components/SquadGlobe";
import { SquadPicker } from "../components/SquadPicker";
import { PositionDialog } from "../components/PositionDialog";
import { LiveMarketGrid } from "../components/LiveMarketGrid";
import { LIVE_ENGINES, loadEngineHistory } from "../lib/event-history";
import { addMarketLeg } from "../lib/trading-selection";
import { Voting } from "./voting";
import { Activity } from "./activity";
import { EnsOutcomes } from "./ens-outcomes";
import { SquadWorkspace } from "../components/SquadWorkspace";
import { useFeedback } from "../components/Feedback";
import { Squads } from "./squads";
import { EnsPermissions } from "./ens-permissions";
const api = createClient();
const EMPTY_EVENTS: any[] = [];
const EMPTY_IDS: number[] = [];
const EMPTY_LABELS: string[] = [];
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

type Tx = { to: Address; data: Hex; value?: string };
export function LiveTrading({
  wallet,
  provider,
  onVerify,
  parent,
  activeTab = "Explore",
  onTrade,
  onOpenCount,
}: {
  wallet: Address | null;
  provider?: EIP1193Provider;
  onVerify: () => void;
  parent: string | null;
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
  const [sales, setSales] = useState<Record<string, any>>({});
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
    setLegs([]);
  }, [engine]);
  useEffect(() => {
    setQuote(null);
    setSales({});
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
      throw new Error("Connect and sign in with your trading wallet.");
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
      throw new Error("Transaction reverted. Review a fresh quote.");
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
      setCursor(null);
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
    feedback({
      id: "action",
      title: "Calculating price and every scenario payout…",
      kind: "progress",
    });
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
          if (current < needed) await send(a.tx, undefined, "Token approval");
        } else {
          const [amount, expiration] = await pc.readContract({
            address: a.permit2,
            abi: permit2Abi,
            functionName: "allowance",
            args: [wallet!, a.token, a.spender],
          });
          if (amount < needed || expiration <= Math.floor(Date.now() / 1000))
            await send(a.tx, undefined, "Token approval");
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
        await send(quote.approve, undefined, "Token approval");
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
    const h = await send(quote.transaction, undefined, "Purchase");
    setConfirmedTrade({ quoteId: quote.id, hash: h });
    setQuote(null);
    await api.request("/api/live/confirm", {
      quoteId: quote.id,
      hash: h,
    });
    setQuote(null);
    await load();
    await list(true);
    void loadEngineHistory(market.engine, true)
      .then(() => setHistoryRevision((v) => v + 1))
      .catch(() => {});
    setNotice("Purchase confirmed. Position NFT is held by your wallet.");
  }
  async function verifyConfirmed() {
    await api.request("/api/live/confirm", confirmedTrade);
    await load();
    await list(true);
    setNotice("Confirmed purchase verified and positions refreshed.");
  }
  async function claim(p: any) {
    await send(p.claim, undefined, "Payout claim");
    await list(true);
    await load();
    setNotice("Claim confirmed and position refreshed.");
  }
  async function priceSale(p: any) {
    const sale = await api.request("/api/live/sell", {
      engineId: p.engine,
      positionId: String(p.positionId),
    });
    setSales((all) => ({ ...all, [positionKey(p)]: sale }));
  }
  async function sell(p: any) {
    const id = String(p.positionId);
    const key = positionKey(p);
    let sale = sales[key];
    if (!sale || Date.now() / 1000 >= sale.expiresAt) {
      await priceSale(p);
      throw new Error("The sale price refreshed. Check it and sell again.");
    }
    const { pc } = clients();
    // One position approval to the contract that moves it: the 1inch router or the engine.
    const approved = await pc.readContract({
      address: p.positionContract,
      abi: parseAbi(["function getApproved(uint256) view returns (address)"]),
      functionName: "getApproved",
      args: [BigInt(id)],
    });
    if (approved.toLowerCase() !== String(sale.spender).toLowerCase())
      await send(sale.approve);
    try {
      await send(sale.transaction);
    } catch (e) {
      // The price moved between quote and signature; drop the stale quote so the next click reprices.
      setSales((all) => ({ ...all, [key]: undefined }));
      throw e;
    }
    setSales((all) => ({ ...all, [key]: undefined }));
    await list(true);
    await load();
    void loadEngineHistory(p.engine, true)
      .then(() => setHistoryRevision((v) => v + 1))
      .catch(() => {});
    setNotice(
      `Sold position #${id} for ${sale.refund} test tokens via ${sale.venue === "uniswap" ? "Uniswap v4" : "1inch Aqua"}.`,
    );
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
  const [incoming, setIncoming] = useState<{
    engine: Address;
    eventId: number;
    yes: boolean;
  } | null>(null);
  const [switchRequest, setSwitchRequest] = useState<typeof incoming>(null);
  const [historyRevision, setHistoryRevision] = useState(0);
  function applyMarket(target: NonNullable<typeof incoming>) {
    setIncoming(target);
    setQuote(null);
    setEngine(
      squadData?.engines.find(
        (e: any) => e.address.toLowerCase() === target.engine.toLowerCase(),
      )?.id || target.engine.toLowerCase(),
    );
  }
  function queueMarket(address: Address, eventId: number, yes: boolean) {
    if (busy) {
      setError("Finish the current wallet action first.");
      return;
    }
    const target = { engine: address, eventId, yes };
    if (
      legs.length &&
      market?.engine?.toLowerCase() !== address.toLowerCase()
    ) {
      setSwitchRequest(target);
      return;
    }
    applyMarket(target);
  }
  useEffect(() => {
    if (
      !incoming ||
      !market ||
      market.engine.toLowerCase() !== incoming.engine.toLowerCase()
    )
      return;
    const event = market.events.find((e: any) => e.id === incoming.eventId);
    if (
      !event ||
      event.state !== 0 ||
      Number(event.closesAt) <= Date.now() / 1000
    )
      setError("This event is closed or unavailable. Choose an open market.");
    else {
      try {
        setLegs(addMarketLeg(legs, incoming.eventId, incoming.yes));
        setError("");
        document
          .getElementById("trading-slip")
          ?.scrollIntoView({ behavior: "smooth", block: "center" });
      } catch (e) {
        setError((e as Error).message);
      }
    }
    setIncoming(null);
  }, [incoming, market]);

  const shownPositions = positions.filter(
    (p) =>
      portfolioScope === "all" || p.engine.toLowerCase() === portfolioScope,
  );
  const openEvents: any[] = market?.events ?? [];
  const eventName = (id: number) => {
    const e = openEvents.find((x) => x.id === id);
    return e ? e.title || e.publishedText || e.question : `Event ${id}`;
  };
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
              View latest transaction ↗
            </a>
          )}
        </div>
      )}

      {switchRequest && (
        <div className="message" role="status">
          <p>
            This market is in another pool. Replace your current slip to switch?
          </p>
          <button
            disabled={busy}
            onClick={() => {
              setLegs([]);
              applyMarket(switchRequest);
              setSwitchRequest(null);
            }}
          >
            Replace slip and switch
          </button>
          <button onClick={() => setSwitchRequest(null)}>
            Keep current slip
          </button>
        </div>
      )}
      <div className="lt-explore" hidden={activeTab !== "Explore"}>
        <div className="lt-main">
          <SquadGlobe
            markets={EMPTY_EVENTS}
            chosen={EMPTY_IDS}
            labels={EMPTY_LABELS}
            liveMode
            pools={livePools}
            onBuy={queueMarket}
          />
          {!market && !error && (
            <p role="status" className="lt-loading">
              Loading market…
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

          <LiveMarketGrid
            pools={livePools}
            onBuy={queueMarket}
            revision={historyRevision}
          />
        </div>

        <aside
          id="trading-slip"
          className="lt-console"
          aria-label="Funds console"
        >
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

          <button
            className="secondary full lt-funding"
            disabled={busy || !wallet || !market}
            onClick={() => void run(mint)}
          >
            + Get 20 vTEST
          </button>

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
            Review prediction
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
              <p className="fine">
                {quote.targetRule === "graded"
                  ? "Graded contract payouts: each correct leg adds the same increment. Read the zero-match row too; a base payout can remain on previously traded books."
                  : quote.targetRule === "proportional"
                    ? "Legacy payouts: partial outcomes can share a base payout. Review every scenario before buying."
                    : "Review every outcome below. These payouts are fixed when you buy."}
              </p>
              <div className="payout-scroll">
                <table>
                  <thead>
                    <tr>
                      <th>Outcome</th>
                      {quote.legs.length > 1 && <th>Legs right</th>}
                      <th>Payout</th>
                      <th>Net</th>
                    </tr>
                  </thead>
                  <tbody>
                    {[...quote.rows]
                      .sort((a: any, b: any) => {
                        const x = parseUnits(a.payout, 6);
                        const y = parseUnits(b.payout, 6);
                        return x < y ? 1 : x > y ? -1 : 0;
                      })
                      .map((r: any) => (
                        <tr key={r.scenario}>
                          <td>{r.scenario}</td>
                          {quote.legs.length > 1 && (
                            <td className="num">
                              {
                                [...String(r.scenario)].filter(
                                  (c, i) => (c === "Y") === quote.legs[i]?.yes,
                                ).length
                              }{" "}
                              of {quote.legs.length}
                            </td>
                          )}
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
                Confirm prediction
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
        </aside>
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
            {cursor !== null && positions.length > 0 && (
              <button
                className="secondary"
                disabled={busy || !wallet}
                onClick={() => void run(() => list())}
              >
                Load more positions
              </button>
            )}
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
                  ? "No positions yet. Choose a market to make your first prediction."
                  : "No positions in this squad yet. Choose a market to make your first prediction."
                : "Connect a wallet to see its positions."}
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
                  {p.legs.length > 1 && (
                    <p className="fine">
                      {p.payoutRule === "graded"
                        ? "Graded payout rule · fixed at purchase"
                        : p.payoutRule === "proportional"
                          ? "Legacy payout rule · original terms preserved"
                          : "Stored contract payouts · fixed at purchase"}
                    </p>
                  )}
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
                      Payout is the gross amount received. Net subtracts your
                      purchase cost. A payout can still be a loss, even when it
                      is above zero.
                    </p>
                  </section>

                  <p>
                    {p.status === "sold"
                      ? `Sold for ${formatUnits(BigInt(p.payoutUsdc), 6)} test tokens (paid ${formatUnits(BigInt(p.paidUsdc), 6)}).`
                      : p.payoutUsdc === null
                        ? "Exact payout will be known when all selected events resolve."
                        : `${p.status === "claimed" ? "Paid" : "Final payout"}: ${formatUnits(BigInt(p.payoutUsdc), 6)} test tokens`}
                  </p>
                  {p.canSell ? (
                    <>
                      {sales[positionKey(p)] ? (
                        <button
                          className="primary full"
                          disabled={busy}
                          onClick={() => void run(() => sell(p))}
                        >
                          Sell for {sales[positionKey(p)].refund} test tokens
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
                        {sales[positionKey(p)]
                          ? `Paid ${sales[positionKey(p)].paid} · fee ${sales[positionKey(p)].fee} · via ${sales[positionKey(p)].venue === "uniswap" ? "Uniswap v4" : "1inch Aqua"}. The price holds until someone else trades.`
                          : "Sell back to the market before the event closes, or hold to resolution."}
                      </p>
                    </>
                  ) : p.status === "sold" ? null : (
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
                        {p.status === "open" && p.legs.length > 1
                          ? "Multi-event positions are held to resolution."
                          : "Claims need every selected event resolved and this wallet to hold the NFT."}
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
          <Activity
            engine={engine}
            active={activeTab === "Squad" || joinMode}
          />
        </SquadWorkspace>
      </div>
    </section>
  );
}
