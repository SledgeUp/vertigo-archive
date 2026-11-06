"use client";
import { useEffect, useState, useCallback, useRef } from "react";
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
import { LiveTrading } from "../features/live-trading";
import { EnsPermissions } from "../features/ens-permissions";
const api = createClient();
const SAMPLE: Address = "0x000000000000000000000000000000000000dEaD";
const coords = [
  [100, 100],
  [260, 72],
  [199, 204],
  [373, 160],
  [452, 77],
  [435, 287],
  [294, 337],
  [90, 302],
];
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
      environment: "staging" | "production";
      signal: string;
      rp_context: RpContext;
    } | null>(null),
    [ensName, setEnsName] = useState(""),
    [ensRecords, setEnsRecords] = useState<Record<string, string> | null>(null),
    [recordKey, setRecordKey] = useState("org.vertigo.evidence"),
    [recordValue, setRecordValue] = useState(""),
    [receipt, setReceipt] = useState<string | null>(null);
  const [worldStatus, setWorldStatus] = useState<{
    verified: boolean;
    environment: string | null;
  } | null>(null);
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
  const [walletPickerOpen, setWalletPickerOpen] = useState(false);
  const walletDialog = useRef<HTMLDialogElement>(null);
  const discovery = useRef<ReturnType<typeof discoverWallets> | null>(null);
  useEffect(() => {
    const observer = discoverWallets(window, setWallets);
    discovery.current = observer;
    return () => {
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
    if (!provider?.on || !wallet) return;
    const invalidate = () => {
      setWallet(null);
      setConnectedWallet(null);
      void run("wallet-change", async () => {
        await api.request("/api/auth/logout", {});
        setNotice(
          "Wallet account changed or disconnected. Choose a wallet and sign in again.",
        );
      });
    };
    const accountsChanged = (accounts: string[]) => {
      if (accounts[0]?.toLowerCase() !== wallet.toLowerCase()) invalidate();
    };
    provider.on("accountsChanged", accountsChanged);
    provider.on("disconnect", invalidate);
    return () => {
      provider.removeListener?.("accountsChanged", accountsChanged);
      provider.removeListener?.("disconnect", invalidate);
    };
  }, [connectedWallet, wallet]);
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
    const ws = new WebSocket("ws://127.0.0.1:4000/ws");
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
    const client = createWalletClient({
      chain: sepolia,
      transport: custom(chosen.provider),
    });
    const [address] = await client.requestAddresses();
    if (!address) throw new Error("Wallet connection was cancelled.");
    const account = getAddress(address);
    const challenge = await api.request<{ id: string; message: string }>(
      "/api/auth/challenge",
      { wallet: account },
    );
    const signature = await client.signMessage({
      account,
      message: challenge.message,
    });
    await api.request("/api/auth/verify", { id: challenge.id, signature });
    setWallet(account);
    setConnectedWallet(chosen);
    setWalletPickerOpen(false);
    setNotice(`${chosen.name} authenticated. No token transfer was requested.`);
  }
  async function startWorld() {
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
                  ? "Connected"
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
          <span className="brand-mark">v</span>vertigo
          <span className="beta">BUILD 01</span>
        </a>
        <nav aria-label="Main navigation">
          {["Explore", "Positions", "Squad"].map((t) => (
            <button
              key={t}
              className={tab === t ? "nav active" : "nav"}
              onClick={() => setTab(t)}
            >
              {t}
              {t === "Positions" && positions.length > 0 && (
                <span className="count">{positions.length}</span>
              )}
            </button>
          ))}
        </nav>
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
          {wallet
            ? wallet.slice(0, 6) + "…" + wallet.slice(-4)
            : "Connect wallet"}
          <span>↗</span>
        </button>
      </header>
      <div className="mode-banner">
        <span className="status-dot" />
        <strong>
          {config?.mode === "live"
            ? "LIVE SEPOLIA · TEST TOKENS"
            : chainCorrect
              ? "REFERENCE FIXTURE MODE"
              : "CONNECTING"}
        </strong>
        <span>
          {config?.mode === "live"
            ? "Onchain purchases and position NFTs · valueless collateral"
            : "Valueless demo · no wallet payments or onchain positions"}
        </span>
        <span className="banner-right">Sepolia is the live target</span>
      </div>
      <div className="shell">
        <section className="heading">
          <div>
            <div className="eyebrow">
              PREDICT TOGETHER. SEE THE CONNECTIONS.
            </div>
            <h1>
              Your circle.
              <br />
              <span>Every possibility.</span>
            </h1>
            <p>
              Pick a few things you believe. Explore how they connect.
              <br className="desktop" /> Know what every outcome pays before you
              commit.
            </p>
          </div>
          <div className="squad-chip">
            <span className="avatars">
              <i>A</i>
              <i>Y</i>
            </span>
            <div>
              <strong>
                {config?.mode === "live" ? "Sepolia squads" : "Mumbai builders"}
              </strong>
              <small>
                {config?.mode === "live"
                  ? "Create, join and trade with friends"
                  : "Sample squad · 2 members"}
              </small>
            </div>
            <span>⌄</span>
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
            activeTab={tab}
            onTrade={() => setTab("Explore")}
            wallet={wallet}
            provider={connectedWallet?.provider}
            onVerify={() => void run("world", startWorld)}
            parent={config.ens.parentName}
          />
        )}
        {config?.mode !== "live" && (
          <div className="workspace">
            <div className="content">
              {tab === "Explore" && (
                <>
                  <section className="constellation">
                    <div className="panel-title">
                      <div>
                        <span className="mini-label">THE BIG PICTURE</span>
                        <h2>A constellation of outcomes</h2>
                      </div>
                      <span className="subtle-tag">8 sample events</span>
                    </div>
                    <svg
                      viewBox="0 0 540 390"
                      role="img"
                      aria-label="Illustrative event constellation. All fresh-book probabilities are 50 percent. Select events using the list below."
                    >
                      <defs>
                        <radialGradient id="glow">
                          <stop stopColor="#a8e6cc" stopOpacity=".17" />
                          <stop
                            offset="1"
                            stopColor="#a8e6cc"
                            stopOpacity="0"
                          />
                        </radialGradient>
                      </defs>
                      <g className="grid-stars">
                        {Array.from({ length: 55 }, (_, i) => (
                          <circle
                            key={i}
                            cx={(i * 113 + 19) % 530}
                            cy={(i * 71 + 31) % 380}
                            r={i % 4 === 0 ? 1.4 : 0.7}
                          />
                        ))}
                      </g>
                      {[
                        [0, 1],
                        [0, 2],
                        [1, 2],
                        [2, 3],
                        [3, 4],
                        [3, 5],
                        [5, 6],
                        [6, 7],
                        [7, 0],
                      ].map(([a, b]) => (
                        <line
                          key={a + ":" + b}
                          x1={coords[a!]![0]}
                          y1={coords[a!]![1]}
                          x2={coords[b!]![0]}
                          y2={coords[b!]![1]}
                          className={
                            legs.some((l) => l.eventId === a) &&
                            legs.some((l) => l.eventId === b)
                              ? "edge selected"
                              : "edge"
                          }
                        />
                      ))}
                      {coords.map(([x, y], i) => (
                        <g key={i}>
                          <circle
                            cx={x}
                            cy={y}
                            r={legs.some((l) => l.eventId === i) ? 55 : 34}
                            fill="url(#glow)"
                          />
                          <circle
                            cx={x}
                            cy={y}
                            r={legs.some((l) => l.eventId === i) ? 10 : 6}
                            className={
                              i < 3
                                ? "node price"
                                : i < 5
                                  ? "node chain"
                                  : "node squad-node"
                            }
                          />
                          <text
                            x={x}
                            y={y! - 20}
                            textAnchor="middle"
                            className="node-label"
                          >
                            {short[i]}
                          </text>
                          <text
                            x={x}
                            y={y! + 29}
                            textAnchor="middle"
                            className="node-prob"
                          >
                            50%
                          </text>
                        </g>
                      ))}
                    </svg>
                    <div className="graph-caption">
                      <span>
                        <i className="legend price" />
                        Prices <i className="legend chain" />
                        Ethereum <i className="legend squad-node" />
                        Squad
                      </span>
                      <span>
                        Illustrative links · not measured correlations
                      </span>
                    </div>
                  </section>
                  <section className="events-section">
                    <div className="events-heading">
                      <h2>What happens next?</h2>
                      <span>{markets.length} events</span>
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
                        <article className="event-card" key={m.id}>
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
                  <h2>Every position, every outcome.</h2>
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
                  <span className="mini-label">YOUR NEXT MOVE</span>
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
                  <p>Find your angle.</p>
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
              <label htmlFor="budget">
                Maximum budget <span>TEST TOKENS</span>
              </label>
              <div className="budget">
                <span>◈</span>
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
                <span>test USD</span>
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
                  <strong>A fair share for every human</strong>
                </div>
                <p>
                  Verified people get one allowance. More wallets should not
                  mean more capacity.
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
                    ? worldStatus.environment === "staging"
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
        <footer>
          <span className="brand-mini">
            v <strong>vertigo</strong>
          </span>
          <span>Built for the connections between things.</span>
          <span>ETHGlobal Mumbai · testnet prototype</span>
        </footer>
      </div>
      {worldRequest && (
        <IDKitRequestWidget
          open={worldOpen}
          onOpenChange={setWorldOpen}
          app_id={worldRequest.appId as `app_${string}`}
          action={worldRequest.action}
          environment={worldRequest.environment}
          allow_legacy_proofs={false}
          rp_context={worldRequest.rp_context}
          preset={proofOfHuman({ signal: worldRequest.signal })}
          handleVerify={async (result) => {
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
          }}
          onSuccess={() => setWorldOpen(false)}
          onError={() =>
            setError(
              "World verification did not complete. Protected capacity was not granted.",
            )
          }
        />
      )}
    </main>
  );
}
