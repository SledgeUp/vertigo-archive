"use client";

import { useState, type ReactNode } from "react";
import { explorer } from "../lib/config";
import { short } from "../lib/format";
import { useWallet } from "../lib/wallet";

export function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="field">
      <label>{label}</label>
      {children}
    </div>
  );
}

/** Runs an async action, disabling itself while busy and showing any error under it. */
export function Action({
  label,
  run,
  variant,
  disabled,
}: {
  label: string;
  run: () => Promise<unknown>;
  variant?: "secondary" | "yes" | "no" | "void";
  disabled?: boolean;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  return (
    <span>
      <button
        className={`btn ${variant ?? ""}`}
        disabled={busy || disabled}
        onClick={async () => {
          setBusy(true);
          setError("");
          try {
            await run();
          } catch (e) {
            const err = e as { shortMessage?: string; message?: string };
            setError((err.shortMessage ?? err.message ?? String(e)).split("\n")[0]!.slice(0, 200));
          } finally {
            setBusy(false);
          }
        }}
      >
        {busy ? "Working…" : label}
      </button>
      {error && <div className="error">{error}</div>}
    </span>
  );
}

export function AddressLink({ address }: { address: string }) {
  return (
    <a className="mono" href={`${explorer}/address/${address}`} target="_blank" rel="noreferrer">
      {short(address)}
    </a>
  );
}

export function ConnectBar() {
  const { account, chainId, wallets, connecting, connectInjected, connectWalletConnect, disconnect } = useWallet();
  const [error, setError] = useState("");
  if (account) {
    return (
      <div className="row" style={{ alignItems: "center" }}>
        <span className={`badge ${chainId === 11155111 ? "" : "no"}`}>
          {chainId === 11155111 ? "Sepolia" : `Wrong chain ${chainId}`}
        </span>
        <AddressLink address={account} />
        <button className="btn secondary" onClick={() => void disconnect()}>
          Disconnect
        </button>
      </div>
    );
  }
  const attempt = async (fn: () => Promise<void>) => {
    setError("");
    try {
      await fn();
    } catch (e) {
      setError((e as Error).message?.split("\n")[0] ?? String(e));
    }
  };
  return (
    <div>
      <div className="row">
        {wallets.map((wallet) => (
          <button
            key={wallet.id}
            className="btn secondary"
            disabled={connecting}
            onClick={() => void attempt(() => connectInjected(wallet))}
          >
            {wallet.name}
          </button>
        ))}
        <button className="btn" disabled={connecting} onClick={() => void attempt(connectWalletConnect)}>
          {connecting ? "Connecting…" : "WalletConnect"}
        </button>
      </div>
      {error && <div className="error">{error}</div>}
    </div>
  );
}

export function ActivityFeed() {
  const { activity } = useWallet();
  if (!activity.length) return null;
  return (
    <div className="activity" role="log" aria-label="Transactions">
      <div className="activity-head">
        <span>Transactions</span>
        <span className="mono">{activity.length}</span>
      </div>
      {activity.slice(0, 6).map((item) => (
        <div key={item.id} className={`toast ${item.status}`}>
          <span>{item.label}</span>
          <span className="state">
            {item.hash ? (
              <a href={`${explorer}/tx/${item.hash}`} target="_blank" rel="noreferrer">
                {item.status}
              </a>
            ) : (
              item.status
            )}
          </span>
          {item.error && <div className="error">{item.error}</div>}
        </div>
      ))}
    </div>
  );
}
