"use client";
import { useFeedback } from "../components/Feedback";
import { useEffect, useState, useCallback, useMemo, useRef } from "react";
import {
  createWalletClient,
  createPublicClient,
  custom,
  getAddress,
  type Hex,
} from "viem";
import { sepolia } from "viem/chains";
import {
  IDKitRequestWidget,
  proofOfHuman,
  type RpContext,
} from "@worldcoin/idkit";
import { createClient } from "@vertigo/protocol-client";
import {
  parseUnits,
  type Config,
  type MarketEvent,
  type Leg,
  type Quote,
  type Position,
  type Address,
} from "@vertigo/interfaces";
import { discoverWallets, type BrowserWallet } from "../lib/wallets";
import {
  WALLET_PREFERENCE,
  selectedWallet,
  restoreWallet,
  type WalletSession,
  type WalletPreference,
} from "../lib/wallet-session";
import { worldVerificationFailure } from "../lib/world-errors";
import { LiveTrading } from "../features/live-trading";
import { EnsPermissions } from "../features/ens-permissions";

import { SquadGlobe } from "../components/SquadGlobe";
import { LiveMarketGrid } from "../components/LiveMarketGrid";
import { EventSheet, type SheetTarget } from "../components/EventSheet";
const api = createClient();
const SAMPLE: Address = "0x000000000000000000000000000000000000dEaD";
const short = [
  "ETH ↑",
  "BTC ↑",
  "ETH / BTC",
  "Base fee",
  "Activity",
  "Our pitch",
  "Live demo",
  "Attendance",
];
function money(v: string) {
  return v;
}
export default function Home() {
  const feedback = useFeedback();
  const [liveCount, setLiveCount] = useState<number | null>(null);
  const [partialCount, setPartialCount] = useState(false);

  const worldFailure = useRef("");
  const [config, setConfig] = useState<Config | null>(null),
    [markets, setMarkets] = useState<MarketEvent[]>([]),
    [legs, setLegs] = useState<Leg[]>([]),
    [budget, setBudget] = useState("2"),
    [quote, setQuote] = useState<Quote | null>(null),
    [positions, setPositions] = useState<Position[]>([]),
    [filter, setFilter] = useState("All events"),
    [notice, setNotice] = useState(""),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(""),
    [tab, setTab] = useState("Explore"),
    [demoIdentity, setDemoIdentity] = useState(false),
    [wallet, setWallet] = useState<Address | null>(null),
    [worldOpen, setWorldOpen] = useState(false),
    [worldRequest, setWorldRequest] = useState<{
      appId: string;
      action: string;
      environment: "staging" | "sandbox" | "production";
      signal: string;
      rp_context: RpContext;
    } | null>(null),
    [ensName, setEnsName] = useState(""),
    [ensRecords, setEnsRecords] = useState<Record<string, string> | null>(null),
    [recordKey, setRecordKey] = useState("org.vertigo.evidence"),
    [recordValue, setRecordValue] = useState(""),
    [receipt, setReceipt] = useState<string | null>(null);
  useEffect(() => {
    setLiveCount(null);
    setPartialCount(false);
  }, [wallet]);
  useEffect(() => {
    if (error) feedback({ id: "page", title: error, kind: "error" });
    else if (notice) feedback({ id: "page", title: notice, kind: "success" });
  }, [error, notice, feedback]);
  const [worldStatus, setWorldStatus] = useState<{
    verified: boolean;
    environment: string | null;
  } | null>(null);
  useEffect(() => {
    const stagingOpen = worldOpen && worldRequest?.environment === "staging";
    document.body.classList.toggle("vertigo-world-staging", stagingOpen);
    return () => document.body.classList.remove("vertigo-world-staging");
  }, [worldOpen, worldRequest?.environment]);
  useEffect(() => {
    setWorldStatus(null);
    if (!wallet) return;
    let active = true;
    void api
      .request<{ verified: boolean; environment: string | null }>(
        "/api/idkit/status",
      )
      .then((status) => {
        if (active) setWorldStatus(status);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [wallet]);
  const [wallets, setWallets] = useState<BrowserWallet[]>([]);
  const [connectedWallet, setConnectedWallet] = useState<BrowserWallet | null>(
    null,
  );
  const [connectedAccount, setConnectedAccount] = useState<Address | null>(
    null,
  );
  const [sessionExpiry, setSessionExpiry] = useState<number | null>(null);
  const [restoringWallet, setRestoringWallet] = useState(false);
  const connectionAttempt = useRef(0);
  const pendingLogout = useRef<Promise<unknown>>(Promise.resolve());
  async function readSession(): Promise<WalletSession | null> {
    try {
      return await api.request<WalletSession>("/api/auth/session");
    } catch (e: any) {
      if (e.status === 401) return null;
      throw e;
    }
  }
  function rememberWallet(chosen: BrowserWallet) {
    try {
      localStorage.setItem(
        WALLET_PREFERENCE,
        JSON.stringify({ name: chosen.name, rdns: chosen.rdns }),
      );
    } catch {}
  }
  function forgetWallet() {
    try {
      localStorage.removeItem(WALLET_PREFERENCE);
    } catch {}
  }
  useEffect(() => {
    if (connectedWallet || wallet) return;
    let preference: WalletPreference | null = null;
    try {
      preference = JSON.parse(
        localStorage.getItem(WALLET_PREFERENCE) || "null",
      );
    } catch {}
    const chosen = selectedWallet(wallets, preference);
    if (!chosen) return;
    let active = true;
    const attempt = connectionAttempt.current;
    setRestoringWallet(true);
    void restoreWallet(chosen, readSession)
      .then((result) => {
        if (!active || connectionAttempt.current !== attempt || !result) return;
        setConnectedWallet(chosen);
        setConnectedAccount(result.account);
        setWallet(result.authenticated ? result.account : null);
        setSessionExpiry(result.expiresAt);
      })
      .catch(() => {})
      .finally(() => {
        if (active) setRestoringWallet(false);
      });
    return () => {
      active = false;
    };
  }, [wallets, connectedWallet, wallet]);
  useEffect(() => {
    if (!wallet || !sessionExpiry) return;
    const timer = setTimeout(
      () => {
        setWallet(null);
        setSessionExpiry(null);
      },
      Math.max(0, sessionExpiry * 1000 - Date.now()),
    );
    return () => clearTimeout(timer);
  }, [wallet, sessionExpiry]);
  useEffect(() => {
    if (!connectedWallet) return;
    let active = true;
    async function check() {
      const attempt = connectionAttempt.current;
      try {
        const result = await restoreWallet(connectedWallet!, readSession);
        if (!active || connectionAttempt.current !== attempt) return;
        if (!result) {
          setWallet(null);
          setConnectedAccount(null);
          setConnectedWallet(null);
          return;
        }
        setConnectedAccount(result.account);
        setWallet(result.authenticated ? result.account : null);
        setSessionExpiry(result.expiresAt);
      } catch {} // Keep the connection through a temporary backend or RPC outage.
    }
    window.addEventListener("focus", check);
    const timer = setInterval(() => void check(), 60000);
    return () => {
      active = false;
      window.removeEventListener("focus", check);
      clearInterval(timer);
    };
  }, [connectedWallet]);
  const [walletPickerOpen, setWalletPickerOpen] = useState(false);
  const walletDialog = useRef<HTMLDialogElement>(null);
  const discovery = useRef<ReturnType<typeof discoverWallets> | null>(null);
  useEffect(() => {
    const observer = discoverWallets(window, setWallets);
    discovery.current = observer;
    window.addEventListener("focus", observer.refresh);
    window.addEventListener("online", observer.refresh);
    return () => {
      window.removeEventListener("focus", observer.refresh);
      window.removeEventListener("online", observer.refresh);
      observer.destroy();
      discovery.current = null;
    };
  }, []);
  useEffect(() => {
    const dialog = walletDialog.current;
    if (walletPickerOpen && dialog && !dialog.open) dialog.showModal();
    else if (!walletPickerOpen && dialog?.open) dialog.close();
  }, [walletPickerOpen]);
  useEffect(() => {
    const provider = connectedWallet?.provider;
    if (!provider?.on || !connectedAccount) return;
    const invalidate = (accounts: string[] = []) => {
      connectionAttempt.current++;
      setWallet(null);
      setSessionExpiry(null);
      try {
        setConnectedAccount(accounts[0] ? getAddress(accounts[0]) : null);
      } catch {
        setConnectedAccount(null);
      }
      if (!accounts[0]) {
        setConnectedWallet(null);
      }
      pendingLogout.current = api
        .request("/api/auth/logout", {})
        .catch(() => {});
      setNotice(
        accounts[0]
          ? "Account changed. Sign in to continue."
          : "Wallet disconnected.",
      );
    };
    const accountsChanged = (accounts: string[]) => {
      if (accounts[0]?.toLowerCase() !== connectedAccount.toLowerCase())
        invalidate(accounts);
    };
    const disconnected = () => invalidate();
    provider.on("accountsChanged", accountsChanged);
    provider.on("disconnect", disconnected);
    return () => {
      provider.removeListener?.("accountsChanged", accountsChanged);
      provider.removeListener?.("disconnect", disconnected);
    };
  }, [connectedWallet, connectedAccount]);
  const refresh = useCallback(async () => {
    const c = await api.config();
    setConfig(c);
    if (c.mode === "live") return;
    const [m, p] = await Promise.all([
      api.markets("mumbai"),
      api.positions(SAMPLE),
    ]);
    setConfig(c);
    setMarkets(m);
    setPositions(p);
    const identity = await api.request<{ enabled: boolean }>(
      "/api/demo/status",
    );
    setDemoIdentity(identity.enabled);
  }, []);
  useEffect(() => {
    void refresh().catch((e) => setError(e.message));
    const interval = setInterval(() => void refresh().catch(() => {}), 5000);
    return () => clearInterval(interval);
  }, [refresh]);
  useEffect(() => {
    // Live push only exists next to the standalone API server; hosted builds rely on polling.
    const wsUrl =
      process.env.NEXT_PUBLIC_WS_URL ||
      (["127.0.0.1", "localhost"].includes(window.location.hostname)
        ? "ws://127.0.0.1:4000/ws"
        : "");
    if (!wsUrl) return;
    const ws = new WebSocket(wsUrl);
    ws.onmessage = () => {
      setQuote(null);
      void refresh().catch(() => {});
    };
    ws.onerror = () => {};
    return () => ws.close();
  }, [refresh]);
  const run = async (label: string, fn: () => Promise<void>) => {
    setBusy(label);
    setError("");
    setNotice("");
    try {
      await fn();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Something went wrong.");
    } finally {
      setBusy("");
    }
  };
  const choose = (id: number, yes: boolean) => {
    setQuote(null);
    setError("");
    setLegs((prev) => {
      const existing = prev.find((l) => l.eventId === id);
      if (existing?.yes === yes) return prev.filter((l) => l.eventId !== id);
      if (!existing && prev.length === 3) {
        setError("A slip can include up to three events.");
        return prev;
      }
      return [
        ...prev.filter((l) => l.eventId !== id),
        { eventId: id, yes },
      ].sort((a, b) => a.eventId - b.eventId);
    });
  };
  async function connect(chosen: BrowserWallet) {
    const attempt = ++connectionAttempt.current;
    setRestoringWallet(false);
    const client = createWalletClient({
      chain: sepolia,
      transport: custom(chosen.provider),
    });
    await pendingLogout.current;
    const authorized = await client.getAddresses();
    const [address] = authorized.length
      ? authorized
      : await client.requestAddresses();
    if (!address) throw Error("Wallet connection was cancelled.");
    const account = getAddress(address);
    let session = await readSession();
    if (!session || session.wallet.toLowerCase() !== account.toLowerCase()) {
      const challenge = await api.request<{ id: string; message: string }>(
        "/api/auth/challenge",
        { wallet: account },
      );
      const signature = await client.signMessage({
        account,
        message: challenge.message,
      });
      session = await api.request<WalletSession>("/api/auth/verify", {
        id: challenge.id,
        signature,
      });
    }
    const current = await client.getAddresses();
    if (
      attempt !== connectionAttempt.current ||
      current[0]?.toLowerCase() !== account.toLowerCase()
    )
      throw Error("Account changed while signing in. Please try again.");
    setWallet(account);
    setConnectedAccount(account);
    setConnectedWallet(chosen);
    setSessionExpiry(session.expiresAt);
    rememberWallet(chosen);
    setWalletPickerOpen(false);
    setNotice("");
  }
  async function disconnectWallet() {
    ++connectionAttempt.current;
    forgetWallet();
    setWallet(null);
    setConnectedAccount(null);
    setConnectedWallet(null);
    setSessionExpiry(null);
    setWalletPickerOpen(false);
    setRestoringWallet(false);
    pendingLogout.current = api.request("/api/auth/logout", {});
    await pendingLogout.current;
  }
  async function startWorld() {
    worldFailure.current = "";
    setError("");
    if (!wallet) throw new Error("Connect and authenticate your wallet first.");
    const r = await api.request<NonNullable<typeof worldRequest>>(
      "/api/idkit/rp-signature",
      {},
    );
    setWorldRequest(r);
    setWorldOpen(true);
  }
  async function publishRecord() {
    if (!wallet || !connectedWallet)
      throw new Error("Connect and authenticate a wallet first.");
    const provider = connectedWallet.provider,
      client = createWalletClient({
        chain: sepolia,
        transport: custom(provider),
      }),
      publicClient = createPublicClient({
        chain: sepolia,
        transport: custom(provider),
      });
    if ((await client.getChainId()) !== 11155111)
      throw new Error("Switch your wallet to Ethereum Sepolia.");
    const accounts = await client.getAddresses();
    if (accounts[0]?.toLowerCase() !== wallet.toLowerCase())
      throw new Error(
        "Your wallet account changed. Connect and sign in again.",
      );
    const tx = await api.request<{ to: Address; data: Hex; chainId: number }>(
      "/api/ens/prepare-write",
      { name: ensName, key: recordKey, value: recordValue },
    );
    await provider.request({
      method: "eth_call",
      params: [{ from: wallet, to: tx.to, data: tx.data }, "latest"],
    });
    const hash = await client.sendTransaction({
      account: wallet,
      to: tx.to,
      data: tx.data,
    });
    const r = await publicClient.waitForTransactionReceipt({ hash });
    if (r.status !== "success") throw new Error("ENS transaction reverted.");
    setReceipt(hash);
    setNotice(
      "Record transaction confirmed on Sepolia. This does not finalize an event.",
    );
  }
  const roundFinal = markets.length > 0 && markets.every((m) => m.state === 2);
  const selected = markets.filter((m) => legs.some((l) => l.eventId === m.id));
  const filtered = markets.filter(
    (m) => filter === "All events" || m.cluster === filter,
  );
  const chainCorrect = config?.mode === "fixture";
  const chosenIds = useMemo(() => legs.map((l) => l.eventId), [legs]);
  const [sheet, setSheet] = useState<SheetTarget | null>(null);
  return (
    <main>
      <dialog
        ref={walletDialog}
        className="wallet-dialog"
        aria-labelledby="wallet-dialog-title"
        onCancel={() => setWalletPickerOpen(false)}
        onClose={() => setWalletPickerOpen(false)}
      >
        <div className="wallet-dialog-heading">
          <h2 id="wallet-dialog-title">Choose your wallet</h2>
          <button
            type="button"
            aria-label="Close wallet picker"
            onClick={() => setWalletPickerOpen(false)}
          >
            ×
          </button>
        </div>
        <p>
          Select the browser wallet you want to use for signing in and
          publishing records.
        </p>
        <div className="wallet-options">
          {wallets.map((option) => (
            <button
              key={option.id}
              type="button"
              disabled={!!busy}
              onClick={() => void run("wallet", () => connect(option))}
            >
              <span>{option.name}</span>
              <span>
                {connectedWallet?.provider === option.provider
                  ? wallet
                    ? "Connected"
                    : "Sign in"
                  : "Connect ↗"}
              </span>
            </button>
          ))}
        </div>
        {wallets.length === 0 && (
          <p>
            No browser wallets detected. Open Vertigo in the browser where your
            wallet extension is enabled, then refresh this list.
          </p>
        )}
        {busy === "wallet" && (
          <p role="status">
            Complete the connection and sign-in request in your selected wallet.
          </p>
        )}
        {connectedWallet && (
          <button
            disabled={!!busy}
            onClick={() => void run("wallet", disconnectWallet)}
          >
            Disconnect wallet
          </button>
        )}
        {error && <p role="alert">{error}</p>}
        <button
          type="button"
          className="secondary"
          disabled={!!busy}
          onClick={() => discovery.current?.refresh()}
        >
          Refresh wallet list
        </button>
      </dialog>
      <header className="topbar">
        <a className="brand" href="/" aria-label="Vertigo home">
          <span className="brand-word">VERTIGO</span>
        </a>
        <nav aria-label="Main navigation">
          {["Explore", "Positions", "Squad"].map((t) => (
            <button
              key={t}
              className={tab === t ? "nav active" : "nav"}
              onClick={() => setTab(t)}
            >
              {t === "Positions"
                ? "My predictions"
                : t === "Squad"
                  ? "Squads"
                  : t}
              {t === "Positions" &&
                (config?.mode === "live"
                  ? liveCount !== null && (liveCount > 0 || partialCount)
                  : positions.length > 0) && (
                  <span
                    className="count"
                    title={
                      partialCount
                        ? "Some squads could not be read; count is incomplete"
                        : "Open positions across all squads"
                    }
                  >
                    {config?.mode === "live"
                      ? `${liveCount}${partialCount ? "+" : ""}`
                      : positions.length}
                  </span>
                )}
            </button>
          ))}
        </nav>
        {config?.mode === "live" && (
          <button
            className="world-nav"
            disabled={!!busy || !wallet}
            onClick={() => void run("world", startWorld)}
          >
            {worldStatus?.verified
              ? "✓ World verified"
              : "Verify with World ID"}
          </button>
        )}
        <button
          className="wallet"
          disabled={!!busy}
          title={
            connectedWallet
              ? `Connected with ${connectedWallet.name}. Click to change wallet.`
              : "Choose a browser wallet"
          }
          onClick={() => {
            discovery.current?.refresh();
            setWalletPickerOpen(true);
          }}
        >
          <span className="wallet-dot" />
          {restoringWallet
            ? "Restoring wallet…"
            : wallet || connectedAccount
              ? (wallet || connectedAccount)!.slice(0, 6) +
                "…" +
                (wallet || connectedAccount)!.slice(-4)
              : "Connect wallet"}
          <span>↗</span>
        </button>
      </header>
      {config?.mode !== "live" && (
        <div className="mode-banner">
          <span className="status-dot" />
          <strong>{config ? "Sample preview" : "Connecting…"}</strong>
          <span>
            {config
              ? "Sample data. Wallet transactions are disabled."
              : "Loading markets"}
          </span>
        </div>
      )}
      {connectedAccount && !wallet && (
        <div className="session-notice" role="status">
          <span>Your wallet is connected. Sign in to continue.</span>
          <button
            disabled={!!busy}
            onClick={() =>
              connectedWallet &&
              void run("wallet", () => connect(connectedWallet))
            }
          >
            Sign in
          </button>
        </div>
      )}
      <div className="shell">
        <section
          className="heading"
          hidden={config?.mode === "live" && tab !== "Explore"}
        >
          <div>
            <h1>
              Prediction markets
              <br />
              <span>for your circle.</span>
            </h1>
            <p>
              Create a squad with friends. Predict individual events or combine
              outcomes in one position.
            </p>
          </div>
        </section>
        {error && (
          <div role="alert" className="message error">
            <span>{error}</span>
            <button aria-label="Dismiss error" onClick={() => setError("")}>
              ×
            </button>
          </div>
        )}
        {notice && (
          <div role="status" className="message success">
            {notice}
          </div>
        )}
        {config?.mode === "live" && (
          <LiveTrading
            onOpenCount={(count, partial) => {
              setLiveCount(count);
              setPartialCount(partial);
            }}
            activeTab={tab}
            onTrade={() => setTab("Explore")}
            wallet={wallet}
            provider={connectedWallet?.provider}
            onVerify={() => void run("world", startWorld)}
            parent={config.ens.parentName}
          />
        )}
        {config?.mode === "fixture" && (
          <div className="workspace">
            <div className="content">
              {tab === "Explore" && (
                <>
                  <section className="constellation">
                    <div className="panel-title">
                      <div>
                        <span className="mini-label">
                          Sample squad · Mumbai
                        </span>
                        <h2>Every squad, on the map</h2>
                      </div>
                      <span className="subtle-tag">
                        {markets.length} fixture events
                      </span>
                    </div>

                    <SquadGlobe
                      markets={markets}
                      chosen={chosenIds}
                      labels={short}
                    />
                  </section>
                  <LiveMarketGrid />
                  <section className="events-section sample-section">
                    <div className="events-heading">
                      <h2>Practice markets</h2>
                      <span>
                        {markets.length} sample events · build a demo slip
                      </span>
                    </div>
                    <div
                      className="filters"
                      role="group"
                      aria-label="Filter events"
                    >
                      {["All events", "Prices", "Ethereum", "Squad"].map(
                        (f) => (
                          <button
                            key={f}
                            className={
                              filter === f ? "filter selected-filter" : "filter"
                            }
                            onClick={() => setFilter(f)}
                          >
                            {f}
                          </button>
                        ),
                      )}
                    </div>
                    <div className="events-grid">
                      {filtered.map((m) => (
                        <article
                          className="event-card is-clickable"
                          key={m.id}
                          id={`event-${m.id}`}
                          role="button"
                          tabIndex={0}
                          aria-label={`Open market: ${m.question}`}
                          onClick={(e) => {
                            if ((e.target as HTMLElement).closest("button"))
                              return;
                            setSheet({
                              kind: "fixture",
                              eventId: m.id,
                              squad: "Mumbai builders",
                              question: m.question,
                              source: m.source,
                              state: m.state,
                              outcome: m.outcome,
                              onBuy:
                                m.state === 0
                                  ? (yes) => choose(m.id, yes)
                                  : undefined,
                            });
                          }}
                          onKeyDown={(e) => {
                            if (
                              e.target !== e.currentTarget ||
                              (e.key !== "Enter" && e.key !== " ")
                            )
                              return;
                            e.preventDefault();
                            (e.currentTarget as HTMLElement).click();
                          }}
                        >
                          <div className="card-meta">
                            <span
                              className={"category " + m.cluster.toLowerCase()}
                            >
                              {m.cluster}
                            </span>
                            <span>{m.state === 2 ? "FINAL" : "FIXTURE"}</span>
                          </div>
                          <h3>{m.question}</h3>
                          <p className="source">{m.source}</p>
                          <div className="event-bottom">
                            <div className="probability">
                              50<span>%</span>
                              <small>fresh-book Yes</small>
                            </div>
                            <div className="sides">
                              {[true, false].map((yes) => (
                                <button
                                  key={String(yes)}
                                  aria-pressed={legs.some(
                                    (l) => l.eventId === m.id && l.yes === yes,
                                  )}
                                  disabled={m.state !== 0 || !!busy}
                                  className={
                                    (yes ? "yes" : "no") +
                                    (legs.some(
                                      (l) =>
                                        l.eventId === m.id && l.yes === yes,
                                    )
                                      ? " chosen"
                                      : "")
                                  }
                                  onClick={() => choose(m.id, yes)}
                                >
                                  {yes ? "Yes" : "No"}{" "}
                                  <span>{yes ? "↗" : "↘"}</span>
                                </button>
                              ))}
                            </div>
                          </div>
                          {m.state === 2 && (
                            <div className="outcome">
                              Result:{" "}
                              {m.outcome === 2
                                ? "Void"
                                : m.outcome === 1
                                  ? "Yes"
                                  : "No"}
                            </div>
                          )}
                        </article>
                      ))}
                    </div>
                  </section>
                </>
              )}
              {tab === "Positions" && (
                <section className="plain-panel">
                  <span className="mini-label">YOUR SAMPLE WALLET</span>
                  <h2>My predictions</h2>
                  <p className="muted">
                    Demo positions are saved locally by the backend. They have
                    no onchain receipt or monetary value.
                  </p>
                  {positions.length === 0 ? (
                    <div className="empty-state">
                      No positions yet.
                      <br />
                      <button
                        className="text-button"
                        onClick={() => setTab("Explore")}
                      >
                        Build your first slip ↗
                      </button>
                    </div>
                  ) : (
                    positions.map((p) => (
                      <article className="position" key={p.id}>
                        <div>
                          <span className="subtle-tag">FIXTURE</span>
                          <h3>
                            {p.quote.legs
                              .map(
                                (l) =>
                                  short[l.eventId] +
                                  " " +
                                  (l.yes ? "Yes" : "No"),
                              )
                              .join(" + ")}
                          </h3>
                          <p>
                            Paid {money(p.quote.total)} test tokens ·{" "}
                            {p.claimed
                              ? "Claimed " + money(p.payout ?? "0")
                              : "Awaiting outcomes"}
                          </p>
                        </div>
                        <button
                          className="primary small"
                          disabled={p.claimed || !!busy}
                          onClick={() =>
                            void run("claim", async () => {
                              const result = await api.demoClaim(p.id);
                              await refresh();
                              setNotice(
                                "Demo claim recorded: " +
                                  result.payout +
                                  " test tokens. No tokens were transferred.",
                              );
                            })
                          }
                        >
                          {p.claimed ? "Claimed" : "Claim demo"}
                        </button>
                      </article>
                    ))
                  )}
                  {positions.length > 0 && (
                    <button
                      className="secondary"
                      disabled={!!busy}
                      onClick={() =>
                        void run("resolve", async () => {
                          await api.demoResolve();
                          await refresh();
                          setNotice(
                            "Controlled fixture results published. Event 3 is Void; the others are Yes.",
                          );
                        })
                      }
                    >
                      Publish controlled demo outcomes
                    </button>
                  )}
                  {roundFinal && (
                    <button
                      className="secondary"
                      disabled={!!busy}
                      onClick={() =>
                        void run("new-round", async () => {
                          await api.request("/api/demo/new-round", {});
                          setQuote(null);
                          setLegs([]);
                          await refresh();
                          setTab("Explore");
                          setNotice(
                            "Fresh fixture round opened. Earlier positions and results are preserved.",
                          );
                        })
                      }
                    >
                      Start a fresh demo round →
                    </button>
                  )}
                </section>
              )}
              {tab === "Squad" && (
                <section className="plain-panel">
                  <span className="mini-label">
                    YOUR PEOPLE, YOUR QUESTIONS
                  </span>
                  <h2>Mumbai builders</h2>
                  <p className="muted">
                    A sample room for the first Vertigo build. Live squad
                    creation and member/event names need the deployed factory
                    and an owned ENS namespace.
                  </p>
                  <div className="members">
                    <div>
                      <span className="avatar">Y</span>
                      <strong>You</strong>
                      <small>App · World · ENS</small>
                    </div>
                    <div>
                      <span className="avatar violet">A</span>
                      <strong>Engineer A</strong>
                      <small>Protocol · pricing</small>
                    </div>
                  </div>
                  <div className="callout">
                    <strong>Discovery and permissions with ENS</strong>
                    <p>
                      Read an actual configured resolver, or publish a permitted
                      record using your Sepolia wallet. Record edits do not
                      settle a market.
                    </p>
                  </div>
                  <label>
                    Squad or event name
                    <input
                      value={ensName}
                      onChange={(e) => setEnsName(e.target.value)}
                      placeholder="squad.your-parent.eth"
                    />
                  </label>
                  <button
                    className="secondary"
                    disabled={!config?.ens.configured || !!busy || !ensName}
                    onClick={() =>
                      void run("ens-read", async () => {
                        const result = await api.request<{
                          records: Record<string, string>;
                        }>(
                          `/api/ens/records?name=${encodeURIComponent(ensName)}`,
                        );
                        setEnsRecords(result.records);
                      })
                    }
                  >
                    {config?.ens.configured
                      ? "Read ENS records"
                      : "ENS connection not configured"}
                  </button>
                  {ensRecords && (
                    <dl className="records">
                      {Object.entries(ensRecords).map(([k, v]) => (
                        <div key={k}>
                          <dt>{k}</dt>
                          <dd>{v || "Not set"}</dd>
                        </div>
                      ))}
                    </dl>
                  )}
                  <label>
                    Record key
                    <select
                      value={recordKey}
                      onChange={(e) => setRecordKey(e.target.value)}
                    >
                      {[
                        "org.vertigo.chain",
                        "org.vertigo.evidence",
                        "org.vertigo.outcome",
                        "org.vertigo.engine",
                        "org.vertigo.question",
                        "org.vertigo.rule",
                      ].map((k) => (
                        <option key={k}>{k}</option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Record value
                    <input
                      value={recordValue}
                      onChange={(e) => setRecordValue(e.target.value)}
                      placeholder="Evidence reference or agreed outcome payload"
                    />
                  </label>
                  <button
                    className="secondary"
                    disabled={
                      !config?.ens.configured ||
                      !wallet ||
                      !!busy ||
                      !recordValue ||
                      !ensName
                    }
                    onClick={() => void run("ens-write", publishRecord)}
                  >
                    Simulate permission & publish record ↗
                  </button>
                  {receipt && (
                    <a
                      href={"https://sepolia.etherscan.io/tx/" + receipt}
                      target="_blank"
                      rel="noreferrer"
                    >
                      View confirmed record transaction ↗
                    </a>
                  )}
                  <EnsPermissions
                    wallet={wallet}
                    provider={connectedWallet?.provider}
                    parent={config?.ens.parentName ?? null}
                  />
                  <p className="fine">
                    Reads use ENS resolution and check the configured squad
                    resolver. Writes require the connected wallet's onchain
                    permissions. Record edits do not finalize event outcomes.
                  </p>
                </section>
              )}
            </div>
            <aside className="slip">
              <div className="slip-top">
                <div>
                  <span className="mini-label">Your prediction</span>
                  <h2>Build a slip</h2>
                </div>
                <span className="slip-count">
                  {legs.length}
                  <small>/3</small>
                </span>
              </div>
              <p className="slip-intro">
                One to three events. A payout for every possibility.
              </p>
              {legs.length === 0 ? (
                <div className="slip-empty">
                  <span>↖</span>
                  <p>Choose an event to start.</p>
                  <small>Pick Yes or No on an event to start.</small>
                </div>
              ) : (
                <div className="slip-legs">
                  {selected.map((m) => {
                    const l = legs.find((x) => x.eventId === m.id)!;
                    return (
                      <div className="slip-leg" key={m.id}>
                        <span
                          className={l.yes ? "side-pill yes" : "side-pill no"}
                        >
                          {l.yes ? "Y" : "N"}
                        </span>
                        <p>{m.question}</p>
                        <button
                          aria-label={"Remove " + m.question}
                          disabled={!!busy}
                          onClick={() => choose(m.id, l.yes)}
                        >
                          ×
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
              <label htmlFor="budget">Maximum budget</label>
              <div className="budget">
                <input
                  id="budget"
                  disabled={!!busy}
                  inputMode="decimal"
                  value={budget}
                  onChange={(e) => {
                    setBudget(e.target.value);
                    setQuote(null);
                  }}
                  aria-describedby="budget-note"
                />
                <span>vTEST</span>
              </div>
              <p id="budget-note" className="fine">
                Only the quoted cost is used. Sample prices are fixed reference
                examples.
              </p>
              <button
                className="secondary full"
                disabled={!legs.length || !!busy}
                onClick={() =>
                  void run("quote", async () =>
                    setQuote(await api.quote("mumbai", legs, budget)),
                  )
                }
              >
                {busy === "quote" ? "Getting quote…" : "Preview every outcome"}
                <span>↗</span>
              </button>
              {quote && (
                <div className="quote">
                  <div className="quote-line">
                    <span>Position cost</span>
                    <strong>{money(quote.premium)}</strong>
                  </div>
                  <div className="quote-line">
                    <span>Fee</span>
                    <strong>{money(quote.fee)}</strong>
                  </div>
                  <div className="quote-line total">
                    <span>Total</span>
                    <strong>
                      {money(quote.total)} <small>test USD</small>
                    </strong>
                  </div>
                  <details open>
                    <summary>What each outcome pays</summary>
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
                          {quote.payoutTable.map((row) => (
                            <tr key={row.pattern}>
                              <td>{row.label}</td>
                              <td>{money(row.payout)}</td>
                              <td
                                className={
                                  row.net.startsWith("-")
                                    ? "negative"
                                    : "positive"
                                }
                              >
                                {money(row.net)}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </details>
                  <p className="fine">
                    Partial matches can pay. Net includes fees. Quote expires
                    after 90 seconds.
                  </p>
                  <button
                    className="primary full"
                    disabled={
                      !demoIdentity ||
                      !!busy ||
                      Date.now() / 1000 >= quote.expiresAt
                    }
                    onClick={() =>
                      void run("trade", async () => {
                        await api.demoTrade(quote.id);
                        setQuote(null);
                        setLegs([]);
                        await refresh();
                        setTab("Positions");
                        setNotice(
                          "Sample position recorded. No wallet payment or onchain transaction occurred.",
                        );
                      })
                    }
                  >
                    Record demo position <span>→</span>
                  </button>
                </div>
              )}
              <div className="capacity">
                <div className="capacity-heading">
                  <span>◉</span>
                  <strong>Verify to trade</strong>
                </div>
                <p>
                  Verify with World ID to unlock your daily trading allowance.
                </p>
                <button
                  className="text-button"
                  disabled={!config?.world.configured || !!busy}
                  onClick={() => void run("world", startWorld)}
                >
                  {config?.world.configured
                    ? "Verify with World ID ↗"
                    : "World verification not connected"}
                </button>
                <p role="status" className="fine">
                  {worldStatus?.verified
                    ? worldStatus.environment === "sandbox"
                      ? "✓ World Sandbox proof verified for this wallet"
                      : worldStatus.environment === "staging"
                        ? "✓ World test proof verified for this wallet"
                        : worldStatus.environment === "production"
                          ? "✓ World production proof verified for this wallet"
                          : "✓ World proof previously accepted for this wallet (environment was not recorded)"
                    : wallet
                      ? "World proof not yet confirmed for this wallet"
                      : "Connect your wallet to check World verification"}
                </p>
                <div className="demo-identity">
                  <span>SEPARATE DEMO IDENTITY · NO WORLD PROOF</span>
                  <button
                    disabled={demoIdentity || !!busy}
                    onClick={() =>
                      void run("demo-identity", async () => {
                        await api.demoVerify();
                        setDemoIdentity(true);
                        setNotice(
                          "Sample identity enabled. This is not a World verification.",
                        );
                      })
                    }
                  >
                    {demoIdentity
                      ? "✓ Sample identity enabled"
                      : "Use sample demo identity →"}
                  </button>
                </div>
              </div>
              <p className="slip-disclaimer">
                No real funds. No live odds. All activity in this build is a
                labeled reference preview.
              </p>
            </aside>
          </div>
        )}
        {sheet && <EventSheet target={sheet} onClose={() => setSheet(null)} />}
        <footer>
          <span className="brand-mini">
            <strong>VERTIGO</strong>
          </span>
          <span>Shared questions. Individual perspectives.</span>
        </footer>
      </div>
      {worldRequest && (
        <IDKitRequestWidget
          key={worldRequest.rp_context.nonce}
          open={worldOpen}
          onOpenChange={setWorldOpen}
          app_id={worldRequest.appId as `app_${string}`}
          action={worldRequest.action}
          environment={worldRequest.environment}
          allow_legacy_proofs={false}
          rp_context={worldRequest.rp_context}
          preset={proofOfHuman({ signal: worldRequest.signal })}
          handleVerify={async (result) => {
            try {
              const r = await api.request<{
                verified: boolean;
                warning?: string;
                environment: string;
              }>("/api/idkit/verify", result);
              if (!r.verified) throw new Error("World proof was not verified.");
              setWorldStatus({ verified: true, environment: r.environment });
              setNotice(
                r.warning ??
                  "World identity verified. Capacity remains subject to the deployed contract.",
              );
            } catch (error) {
              const message = worldVerificationFailure(error);
              worldFailure.current = message;
              setError(message);
              setWorldOpen(false);
              throw new Error(message);
            }
          }}
          onSuccess={() => setWorldOpen(false)}
          onError={() =>
            setError(
              worldFailure.current ||
                "World verification did not complete. Protected capacity was not granted.",
            )
          }
        />
      )}
    </main>
  );
}
