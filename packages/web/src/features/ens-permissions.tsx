"use client";
import { useFeedback } from "../components/Feedback";
import { useEffect, useState } from "react";
import {
  createPublicClient,
  createWalletClient,
  custom,
  type Address,
  type EIP1193Provider,
  type Hex,
} from "viem";
import { sepolia } from "viem/chains";
import { createClient } from "@vertigo/protocol-client";
const api = createClient();
type State = {
  scoped: boolean;
  root: boolean;
  canWrite: boolean;
  canManage: boolean;
  delegateCanManage: boolean;
};
export function EnsPermissions({
  wallet,
  provider,
  parent,
}: {
  wallet: Address | null;
  provider?: EIP1193Provider;
  parent: string | null;
}) {
  const [name, setName] = useState(""),
    [delegate, setDelegate] = useState(
      "0x860eA021187e82547C84D71EA8a02Fd21B0e03d2",
    ),
    [key, setKey] = useState("org.vertigo.evidence"),
    [value, setValue] = useState("Vertigo delegation test"),
    [accepted, setAccepted] = useState(false),
    [state, setState] = useState<State | null>(null),
    [busy, setBusy] = useState(false),
    [message, setMessage] = useState(""),
    [error, setError] = useState(""),
    [receipts, setReceipts] = useState<
      {
        hash: string;
        action: string;
        name: string;
        key: string;
        delegate: string;
        value?: string;
      }[]
    >([]);
  const feedback = useFeedback();
  useEffect(() => {
    if (error) feedback({ id: "ens-permissions", title: error, kind: "error" });
    else if (message)
      feedback({ id: "ens-permissions", title: message, kind: "success" });
  }, [error, message, feedback]);
  useEffect(() => {
    if (parent) setName(`mumbai.${parent}`);
  }, [parent]);
  useEffect(() => {
    setState(null);
    setAccepted(false);
    setMessage("");
    setError("");
  }, [wallet, name, delegate, key]);
  const body = () => ({ name, delegate, key, value });
  async function refresh() {
    const result = await api.request<State>(
      `/api/ens/permissions?${new URLSearchParams({ name, delegate, key })}`,
    );
    setState(result);
    return result;
  }
  async function run(fn: () => Promise<void>) {
    setBusy(true);
    setError("");
    setMessage("");
    try {
      await fn();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Permission action failed.");
    } finally {
      setBusy(false);
    }
  }
  async function send(action: "grant" | "revoke" | "write") {
    if (!wallet || !provider)
      throw new Error("Connect and sign in with the wallet for this step.");
    const wc = createWalletClient({
        chain: sepolia,
        transport: custom(provider),
      }),
      pc = createPublicClient({ chain: sepolia, transport: custom(provider) });
    if ((await wc.getChainId()) !== sepolia.id)
      throw new Error("Switch the selected wallet to Sepolia.");
    const accounts = await wc.getAddresses();
    if (accounts[0]?.toLowerCase() !== wallet.toLowerCase())
      throw new Error("Wallet account changed; sign in again.");
    if (action === "write" && wallet.toLowerCase() !== delegate.toLowerCase())
      throw new Error(
        "Connect and sign in with the delegate wallet for this step.",
      );
    const tx = await api.request<{ to: Address; data: Hex }>(
      action === "write"
        ? "/api/ens/permissions/prepare-write"
        : "/api/ens/permissions/prepare",
      { ...body(), action, scopeAccepted: accepted },
    );
    await pc.call({ account: wallet, to: tx.to, data: tx.data });
    const hash = await wc.sendTransaction({
      account: wallet,
      to: tx.to,
      data: tx.data,
    });
    const receipt = await pc.waitForTransactionReceipt({ hash });
    if (receipt.status !== "success")
      throw new Error("Transaction reverted. No change confirmed.");
    setReceipts((list) => [
      { hash, action, name, key, delegate, value },
      ...list,
    ]);
    // Receipt is retained even if the server's RPC is temporarily behind the wallet's RPC.
    await api.request("/api/ens/permissions/receipt", {
      ...body(),
      action,
      hash,
    });
    const after = await refresh();
    if (action === "write") {
      const data = await api.request<{ records: Record<string, string> }>(
        `/api/ens/records?name=${encodeURIComponent(name)}`,
      );
      if (data.records[key] !== value)
        throw new Error(
          "Transaction confirmed; ENS read-back has not caught up yet. Refresh and check again.",
        );
      setMessage("Delegate write confirmed and read back through ENS.");
    } else
      setMessage(
        action === "grant"
          ? "Grant transaction confirmed. Check access, then connect the delegate wallet."
          : after.canWrite
            ? "Key grant removed, but this wallet still has broader resolver access. Access is NOT fully revoked."
            : after.delegateCanManage
              ? "Write permission removed, but the delegate still has permission-management rights and could restore access."
              : "Revocation confirmed. Simulate again: the delegated write should now be rejected. Existing records remain saved.",
      );
  }
  async function simulate() {
    await refresh();
    const result = await api.request<{ allowed: boolean }>(
      "/api/ens/permissions/simulate",
      body(),
    );
    setMessage(
      result.allowed
        ? "Delegate write simulation succeeds. No transaction sent."
        : "Delegate write simulation reverts. No transaction sent.",
    );
  }
  return (
    <section className="ens-permissions" aria-label="ENS permissions">
      <h2>Delegate and revoke ENS access</h2>
      <p>
        1. Owner grants a key. 2. Delegate publishes a test record. 3. Owner
        revokes the key. 4. Check that the delegate can no longer write.
      </p>
      <label>
        Permission name
        <input
          value={name}
          disabled={busy}
          onChange={(e) => setName(e.target.value)}
        />
      </label>
      <label>
        Delegate wallet
        <input
          value={delegate}
          disabled={busy}
          onChange={(e) => setDelegate(e.target.value)}
        />
      </label>
      <label>
        Delegated record key
        <select
          value={key}
          disabled={busy}
          onChange={(e) => setKey(e.target.value)}
        >
          {[
            "org.vertigo.evidence",
            "org.vertigo.outcome",
            "org.vertigo.outcome.signature",
            "org.vertigo.source",
            "org.vertigo.chain",
            "org.vertigo.question",
            "org.vertigo.rule",
          ].map((k) => (
            <option key={k}>{k}</option>
          ))}
        </select>
      </label>
      <label>
        Delegate test value
        <input
          value={value}
          disabled={busy}
          onChange={(e) => setValue(e.target.value)}
        />
      </label>
      <p>
        This permission covers the selected key on{" "}
        <strong>every name served by this resolver</strong>. It does not
        transfer ownership or grant permission to manage roles. Use a separate
        resolver to isolate squads.
      </p>
      <label className="permission-ack">
        <input
          type="checkbox"
          checked={accepted}
          disabled={busy}
          onChange={(e) => setAccepted(e.target.checked)}
        />
        I understand this applies across the resolver’s names.
      </label>
      <div className="permission-actions">
        <button
          className="secondary"
          disabled={busy || !wallet || !parent}
          onClick={() =>
            void run(async () => {
              await refresh();
              const saved = await api.request<typeof receipts>(
                "/api/ens/permission-evidence",
              );
              setReceipts((list) => [
                ...list,
                ...saved.filter(
                  (item) =>
                    !list.some((existing) => existing.hash === item.hash),
                ),
              ]);
            })
          }
        >
          Check onchain access
        </button>
        <button
          className="secondary"
          disabled={busy || !wallet || !accepted}
          onClick={() => void run(() => send("grant"))}
        >
          Grant selected key
        </button>
        <button
          className="secondary"
          disabled={busy || !wallet || !accepted}
          onClick={() => void run(() => send("revoke"))}
        >
          Revoke selected key
        </button>
        <button
          className="secondary"
          disabled={busy || !wallet}
          onClick={() => void run(simulate)}
        >
          Simulate delegate write
        </button>
        <button
          className="secondary"
          disabled={
            busy || !wallet || wallet.toLowerCase() !== delegate.toLowerCase()
          }
          onClick={() => void run(() => send("write"))}
        >
          Publish as delegate
        </button>
      </div>
      {state && (
        <p>
          Selected-key grant: {state.scoped ? "yes" : "no"} · Broader text
          permission: {state.root ? "yes" : "no"} · Can write:{" "}
          {state.canWrite ? "yes" : "no"} · Connected wallet can manage key:{" "}
          {state.canManage ? "yes" : "no"} · Delegate can manage key:{" "}
          {state.delegateCanManage ? "yes" : "no"}
        </p>
      )}
      {busy && (
        <p role="status">Checking Sepolia or waiting for your wallet…</p>
      )}
      {message && <p role="status">{message}</p>}
      {error && <p role="alert">{error}</p>}
      <ul>
        {receipts.map((r) => (
          <li key={r.hash}>
            <a
              href={`https://sepolia.etherscan.io/tx/${r.hash}`}
              target="_blank"
              rel="noreferrer"
            >
              {r.action}: {r.name} · {r.key}
            </a>
            <button
              type="button"
              className="text-button"
              disabled={busy || !wallet}
              onClick={() =>
                void run(async () => {
                  await api.request("/api/ens/permissions/receipt", {
                    ...r,
                    value: r.value ?? value,
                  });
                  await refresh();
                  setMessage("Transaction receipt verified and saved.");
                })
              }
            >
              Verify receipt again
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
