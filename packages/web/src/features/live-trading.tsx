"use client";
import { useState, useEffect } from "react";
import {
  createWalletClient,
  createPublicClient,
  custom,
  formatUnits,
  erc20Abi,
  type Address,
  type Hex,
  type EIP1193Provider,
} from "viem";
import { sepolia } from "viem/chains";
import { createClient } from "@vertigo/protocol-client";
import { Squads } from "./squads";
import { EnsPermissions } from "./ens-permissions";
const api = createClient();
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
  async function send(tx: Tx) {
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
  return (
    <section className="live-trading">
      <div hidden={activeTab === "Squad"}>
        {!market && !error && (
          <p role="status">Loading contract state from Sepolia…</p>
        )}
        <h2>Live Sepolia prediction market</h2>
        <p>
          Real contract quotes and wallet transactions using valueless test
          tokens. World verification is a test proof; event outcomes are
          controlled by their onchain resolvers.
        </p>
        <label>
          Market
          <select
            value={engine}
            disabled={busy}
            onChange={(e) => {
              setError("");
              setEngine(e.target.value);
            }}
          >
            {(
              squadData?.engines || [
                { id: "mumbai", name: "Mumbai squad" },
                { id: "public", name: "Public market" },
              ]
            ).map((e: any) => (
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
          Refresh market
        </button>
        <button
          className="secondary"
          disabled={busy || !wallet}
          onClick={onVerify}
        >
          Verify with World ID
        </button>
        {market && (
          <>
            <p>
              Engine: {market.engine} · Wallet balance:{" "}
              {market.balance === null
                ? "Connect wallet"
                : formatUnits(BigInt(market.balance), 6) + " test tokens"}
            </p>
            <button
              className="secondary"
              disabled={busy || !wallet}
              onClick={() =>
                void run(async () => {
                  await send(
                    await api.request<Tx>(
                      `/api/live/mint?engine=${engine}`,
                      {},
                    ),
                  );
                  await load();
                  setNotice("20 valueless test tokens minted to your wallet.");
                })
              }
            >
              Get 20 test tokens
            </button>
            {market.squad && (
              <p>
                {market.squad.members.length} squad members ·{" "}
                {market.squad.parlays.length} shared slips
              </p>
            )}
            {market.squad?.parlays.map((p: any) => (
              <button
                key={p.index}
                className="secondary"
                disabled={busy}
                onClick={() => {
                  const eventIds = Array.from(
                    { length: 8 },
                    (_, id) => id,
                  ).filter((id) => (p.mask & (1 << id)) !== 0);
                  if (
                    !eventIds.length ||
                    eventIds.length > 3 ||
                    eventIds.some(
                      (id: number) =>
                        market.events.find((e: any) => e.id === id)?.state !==
                        0,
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
                }}
              >
                Use shared slip: {p.title}
              </button>
            ))}
            <div className="live-events">
              {market.events.map((e: any) => (
                <article key={e.id}>
                  <h3>{e.publishedText || e.question}</h3>
                  {e.publishedText && (
                    <p className="fine">
                      Published squad description. Frozen criteria: {e.question}
                    </p>
                  )}
                  <p>
                    Yes: {(Number(e.probability) * 100).toFixed(2)}% ·{" "}
                    {e.resolved
                      ? "Resolved"
                      : Date.now() / 1000 >= Number(e.closesAt)
                        ? "Closed"
                        : "Open"}{" "}
                    · Closes{" "}
                    {new Date(Number(e.closesAt) * 1000).toLocaleString()}
                  </p>
                  <p className="fine">
                    Criteria: {e.criteriaHash} · Resolver: {e.resolver}
                  </p>
                  {[true, false].map((yes) => (
                    <button
                      key={String(yes)}
                      className="secondary"
                      aria-pressed={legs.some(
                        (l) => l.eventId === e.id && l.yes === yes,
                      )}
                      disabled={busy || e.state !== 0}
                      onClick={() => select(e.id, yes)}
                    >
                      {yes ? "Yes" : "No"}
                      {legs.some((l) => l.eventId === e.id && l.yes === yes)
                        ? " ✓"
                        : ""}
                    </button>
                  ))}
                </article>
              ))}
            </div>
          </>
        )}
        <p>
          Select one to three events and enter an amount. Review what each
          outcome pays before buying. The amount includes fees; any unused
          tokens stay in your wallet.
        </p>
        <label>
          Amount to spend (test tokens)
          <input
            value={budget}
            inputMode="decimal"
            disabled={busy}
            onChange={(e) => {
              setBudget(e.target.value);
              setQuote(null);
            }}
          />
        </label>
        <button
          className="primary"
          disabled={busy || !wallet || !legs.length}
          onClick={() =>
            void run(async () => {
              setQuote(null);
              setQuote(
                await api.request("/api/live/quote", {
                  engineId: engine,
                  legs,
                  budget: budget.trim(),
                }),
              );
            })
          }
        >
          Get real quote and payouts
        </button>
        {quote && (
          <div>
            <h3>Total: {quote.total} test tokens</h3>
            <p>
              Amount entered: {quote.budget} · Price: {quote.premium} · Fee:{" "}
              {quote.fee}
            </p>
            {quote.warnings?.map((warning: string) => (
              <p key={warning}>{warning}</p>
            ))}
            <p>
              Expires {new Date(quote.expiresAt * 1000).toLocaleTimeString()} ·
              World environment: {quote.authorizationEnvironment}
            </p>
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
                    <td>{r.payout}</td>
                    <td>{r.net}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <button
              className="primary"
              disabled={
                busy || quote.owner.toLowerCase() !== wallet?.toLowerCase()
              }
              onClick={() =>
                void run(async () => {
                  if (Date.now() / 1000 >= quote.expiresAt)
                    throw new Error("Quote expired. Review a fresh quote.");
                  const { pc } = clients();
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
                  setNotice(
                    "Purchase confirmed. Position NFT is held by your wallet.",
                  );
                })
              }
            >
              Approve if needed, then buy position
            </button>
          </div>
        )}
        {confirmedTrade && (
          <button
            className="secondary"
            disabled={busy || !wallet}
            onClick={() =>
              void run(async () => {
                await api.request("/api/live/confirm", confirmedTrade);
                await load();
                await list(true);
                setNotice(
                  "Confirmed purchase verified and positions refreshed.",
                );
              })
            }
          >
            Verify confirmed purchase
          </button>
        )}
        <h3>Your onchain positions</h3>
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
        {positions.map((p) => (
          <article key={p.positionId}>
            <h3>Position #{p.positionId}</h3>
            <p>
              Owner: {p.owner} · Status: {p.status} · Payouts (test tokens):{" "}
              {p.payoutsWad
                .map((v: string) => formatUnits(BigInt(v), 18))
                .join(", ")}
            </p>
            <p>
              {p.payoutUsdc === null
                ? "Exact payout will be known when all selected events resolve."
                : `${p.status === "claimed" ? "Paid" : "Final payout"}: ${formatUnits(BigInt(p.payoutUsdc), 6)} test tokens`}
            </p>
            <button
              className="secondary"
              disabled={busy || !p.canClaim}
              onClick={() =>
                void run(async () => {
                  await send(p.claim);
                  await list(true);
                  await load();
                  setNotice("Claim confirmed and position refreshed.");
                })
              }
            >
              Simulate and claim
            </button>
            <p className="fine">
              Claims require every selected event to be resolved and the
              connected wallet to hold this NFT.
            </p>
          </article>
        ))}
      </div>
      {busy && <p role="status">Waiting for the RPC or your wallet…</p>}
      {error && <p role="alert">{error}</p>}
      {notice && <p role="status">{notice}</p>}
      {hash && (
        <a
          href={`https://sepolia.etherscan.io/tx/${hash}`}
          target="_blank"
          rel="noreferrer"
        >
          View latest transaction
        </a>
      )}
      <div hidden={activeTab !== "Squad" && !joinMode}>
        <button disabled={busy} onClick={onTrade}>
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
        <EnsPermissions wallet={wallet} provider={provider} parent={parent} />
      </div>
    </section>
  );
}
