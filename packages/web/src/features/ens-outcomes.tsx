"use client";
import { useState, useEffect } from "react";
import { createClient } from "@vertigo/protocol-client";
const api = createClient();
export function EnsOutcomes({
  engine,
  market,
  wallet,
  clients,
  send,
  run,
  busy,
}: any) {
  const [eventId, setEventId] = useState(""),
    [outcome, setOutcome] = useState("YES"),
    [evidence, setEvidence] = useState(""),
    [view, setView] = useState<any>(null),
    [draft, setDraft] = useState<any>(null),
    [error, setError] = useState(""),
    [status, setStatus] = useState(""),
    [reviewed, setReviewed] = useState(false);
  useEffect(() => {
    setEventId("");
    setView(null);
    setDraft(null);
    setReviewed(false);
    setStatus("");
    setError("");
  }, [engine, wallet]);
  useEffect(() => {
    setDraft(null);
    setReviewed(false);
    setView(null);
    setError("");
    if (eventId === "") return;
    let active = true;
    api
      .request(
        `/api/live/ens-vote?engine=${encodeURIComponent(engine)}&event=${eventId}`,
      )
      .then((v) => {
        if (active) setView(v);
      })
      .catch((e) => {
        if (active) setError(e.message);
      });
    return () => {
      active = false;
    };
  }, [engine, eventId, wallet]);
  const request = {
    engineId: engine,
    eventId: Number(eventId),
    outcome,
    evidence,
  };
  async function refresh() {
    const v = await api.request<any>(
      `/api/live/ens-vote?engine=${encodeURIComponent(engine)}&event=${eventId}`,
    );
    setView(v);
    setReviewed(false);
    return v;
  }
  function change() {
    setDraft(null);
    setReviewed(false);
    setStatus("");
  }
  async function signed() {
    const prepared = await api.request<any>(
      "/api/live/ens-vote/prepare",
      request,
    );
    const { wc } = clients();
    if (
      (await wc.getChainId()) !== 11155111 ||
      (await wc.getAddresses())[0]?.toLowerCase() !== wallet?.toLowerCase()
    )
      throw Error("Connect the signed-in proposer wallet on Sepolia.");
    const typedData = prepared.typedData;
    typedData.message.closesAt = BigInt(typedData.message.closesAt);
    typedData.message.deadline = BigInt(typedData.message.deadline);
    const signature = await wc.signTypedData({ ...typedData, account: wallet });
    const result = await api.request<any>("/api/live/ens-vote/prepare", {
      ...request,
      signature,
    });
    const d = { ...result, signature, request };
    setDraft(d);
    setStatus(
      "Proposer signature checked against the live contract digest. Publish both records next.",
    );
    return d;
  }
  return (
    <section aria-label="ENS outcome proposals">
      <h2>Propose an outcome through ENS</h2>
      <p>
        The designated proposer signs the exact outcome and evidence. ENS key
        permissions cover all names on the shared resolver; the signature
        authorizes this event only. Publishing does not resolve the event:
        members can still challenge and vote.
      </p>
      <label>
        Event
        <select
          value={eventId}
          disabled={busy}
          onChange={(e) => setEventId(e.target.value)}
        >
          <option value="">Select an event</option>
          {market?.events.map((e: any) => (
            <option value={e.id} key={e.id}>
              {e.id}: {e.publishedText || e.question}
            </option>
          ))}
        </select>
      </label>
      {error && <p role="alert">{error}</p>}
      {eventId !== "" && !view && !error && (
        <p role="status">Checking deployed ENS vote support…</p>
      )}
      {view && !view.supported && <p>{view.reason}</p>}
      {view?.supported && (
        <>
          {["proposed", "challenged", "finalized"].includes(
            view.vote.phase,
          ) && (
            <p>
              Stored proposal: {view.vote.proposal === 1 ? "Yes" : "No"} ·
              Evidence: {view.vote.evidence} · Imported payload hash:{" "}
              {view.imported?.payloadHash}
            </p>
          )}
          <p>
            Vote: {view.vote.phase} · Proposer: {view.context.proposer}
          </p>
          <p>
            Event closes:{" "}
            {new Date(Number(view.context.closesAt) * 1000).toLocaleString()} ·
            Import deadline:{" "}
            {new Date(Number(view.context.maxDeadline) * 1000).toLocaleString()}
          </p>
          <p>Publish on: {view.eventName}</p>
          <p>ENS resolver: {view.recordResolver}</p>
          {view.vote.phase === "none" && (
            <p>
              A squad admin must open this vote before the event closes with at
              least three gate-verified members. Existing wallet-resolved events
              cannot be switched to voting.
            </p>
          )}
          <label>
            Proposed result
            <select
              value={outcome}
              disabled={busy}
              onChange={(e) => {
                setOutcome(e.target.value);
                change();
              }}
            >
              <option>YES</option>
              <option>NO</option>
            </select>
          </label>
          <label>
            Evidence URI
            <input
              value={evidence}
              disabled={busy}
              placeholder="ipfs://… or https://…"
              onChange={(e) => {
                setEvidence(e.target.value);
                change();
              }}
            />
          </label>
          <button
            disabled={
              busy ||
              !wallet ||
              view.vote.phase !== "open" ||
              view.context.proposer.toLowerCase() !== wallet.toLowerCase() ||
              Date.now() / 1000 > Number(view.context.maxDeadline)
            }
            onClick={() =>
              void run(async () => {
                setStatus("");
                await signed();
              })
            }
          >
            Sign outcome as proposer
          </button>
          {draft && (
            <>
              <p>
                Signed payload: <code>{draft.payload}</code>
              </p>
              <p>
                The two publications need separate wallet confirmations. If
                interrupted, retry publication; confirmed records can safely be
                written again.
              </p>
              <button
                disabled={busy || !wallet}
                onClick={() =>
                  void run(async () => {
                    setReviewed(false);
                    for (const index of [0, 1]) {
                      const current = await api.request<any>(
                        "/api/live/ens-vote/prepare",
                        { ...draft.request, signature: draft.signature },
                      );
                      await send(current.records[index].transaction);
                      setStatus(
                        `${index + 1} of 2 records confirmed. Continue the wallet prompts.`,
                      );
                    }
                    const v = await refresh();
                    if (
                      !draft.records.every((r: any) =>
                        v.records.some(
                          (onchain: any) =>
                            onchain.key === r.key && onchain.value === r.value,
                        ),
                      )
                    )
                      throw Error(
                        "Canonical ENS records differ from the signed draft. Review before submitting.",
                      );
                    if (!v.preview?.ok) {
                      if (Number(v.now) < Number(v.context.closesAt)) {
                        setStatus(
                          "Both exact records are published. Import opens when the event closes; refresh then and submit within ten minutes.",
                        );
                        return;
                      }
                      throw Error(
                        `Records published, but import preview failed: ${v.preview?.reason || "unavailable"}. Refresh before retrying.`,
                      );
                    }
                    setReviewed(true);
                    setStatus(
                      "Both exact records read back successfully, and the live import preview passed. Submit to vote next.",
                    );
                  })
                }
              >
                Publish both ENS records and check
              </button>
            </>
          )}
          <button
            disabled={busy}
            onClick={() =>
              void run(async () => {
                await refresh();
                setStatus(
                  "Canonical records refreshed. Review their outcome and evidence before import.",
                );
              })
            }
          >
            Refresh records and vote
          </button>
          {view.preview?.ok ? (
            <article>
              <h3>
                Ready to import: {view.preview.outcome === 1 ? "Yes" : "No"}
              </h3>
              <p>Evidence: {view.preview.evidence}</p>
              <p>Payload hash: {view.preview.snapshot.payloadHash}</p>
              <label>
                <input
                  type="checkbox"
                  checked={reviewed}
                  disabled={busy}
                  onChange={(e) => setReviewed(e.target.checked)}
                />
                I reviewed the current ENS result and evidence.
              </label>
              <button
                disabled={busy || !wallet || !reviewed}
                onClick={() =>
                  void run(async () => {
                    const ready = await api.request<any>(
                      "/api/live/ens-vote/submit",
                      {
                        engineId: engine,
                        eventId: Number(eventId),
                        payloadHash: view.preview.snapshot.payloadHash,
                      },
                    );
                    await send(ready.transaction);
                    setDraft(null);
                    const confirmed = await refresh();
                    if (
                      confirmed.imported?.payloadHash !==
                      ready.preview.snapshot.payloadHash
                    )
                      throw Error(
                        "Import confirmed, but the stored snapshot differs from your review. Inspect the transaction; do not resend.",
                      );
                    setStatus(
                      "ENS proposal imported. The contract snapshotted the signed outcome; challenge, voting and finalization continue under the existing rules.",
                    );
                  })
                }
              >
                Submit to vote
              </button>
            </article>
          ) : (
            <p>
              Import unavailable:{" "}
              {view.preview?.reason || "No valid signed records yet."}
            </p>
          )}
          {view.vote.phase !== "none" && (
            <p>
              Challenge deadline:{" "}
              {view.vote.challengeBy
                ? new Date(view.vote.challengeBy * 1000).toLocaleString()
                : "not started"}{" "}
              · Finalizable: {view.vote.finalizable ? "yes" : "no"}. Challenge,
              vote and finalize are available in the Squad voting panel above.
            </p>
          )}
        </>
      )}
      {status && <p role="status">{status}</p>}
    </section>
  );
}
