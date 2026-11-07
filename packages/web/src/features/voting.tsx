"use client";
import { useFeedback } from "../components/Feedback";
import { useEffect, useState } from "react";
import { createClient } from "@vertigo/protocol-client";
const api = createClient();
const label = (v: number | null) =>
  v === 1 ? "Yes" : v === 0 ? "No" : v === 2 ? "Void" : "—";
export function Voting({
  engine,
  market,
  wallet,
  send,
  run,
  busy,
  refresh,
  active,
}: any) {
  const [eventId, setEventId] = useState(""),
    [view, setView] = useState<any>(null),
    [error, setError] = useState(""),
    [status, setStatus] = useState(""),
    [proposer, setProposer] = useState(""),
    [outcome, setOutcome] = useState("1"),
    [evidence, setEvidence] = useState(""),
    [reason, setReason] = useState(""),
    [review, setReview] = useState(""),
    [pending, setPending] = useState<any>(null),
    [tick, setTick] = useState(Date.now());
  const feedback = useFeedback();
  useEffect(() => {
    if (error) feedback({ id: "voting", title: error, kind: "error" });
    else if (status) feedback({ id: "voting", title: status, kind: "success" });
  }, [error, status, feedback]);
  useEffect(() => {
    setEventId("");
    setView(null);
    setReview("");
    setError("");
    setStatus("");
    setProposer("");
    setEvidence("");
    setReason("");
    setOutcome("1");
    setPending(null);
    if (wallet) {
      try {
        setPending(
          JSON.parse(
            localStorage.getItem(`vertigo-vote:${wallet.toLowerCase()}`) ||
              "null",
          ),
        );
      } catch {}
    }
  }, [engine, wallet]);
  useEffect(() => {
    if (!active) return;
    const t = setInterval(() => setTick(Date.now()), 1000);
    return () => clearInterval(t);
  }, [active]);
  const url = `/api/live/vote?engine=${encodeURIComponent(engine)}&event=${eventId}${wallet ? `&wallet=${wallet}` : ""}`;
  async function reload() {
    if (!eventId) return;
    const v = await api.request<any>(url);
    setView({ ...v, receivedAt: Date.now() });
    return v;
  }
  useEffect(() => {
    setView(null);
    setReview("");
    setError("");
    if (!active || !eventId) return;
    let cancelled = false,
      inFlight = false;
    async function load() {
      if (inFlight) return;
      inFlight = true;
      try {
        const v = await api.request<any>(url);
        if (!cancelled) {
          setView({ ...v, receivedAt: Date.now() });
          setError("");
        }
      } catch (e) {
        if (!cancelled)
          setError(e instanceof Error ? e.message : "Vote read failed");
      } finally {
        inFlight = false;
      }
    }
    void load();
    const t = setInterval(() => void load(), 10000);
    return () => {
      cancelled = true;
      clearInterval(t);
    };
  }, [url, active]);
  async function confirmed(p: any) {
    try {
      await api.request("/api/live/vote/confirm", { id: p.id, hash: p.hash });
    } catch (e: any) {
      if (e.code === "VOTE_TRANSACTION_REVERTED") {
        localStorage.removeItem(`vertigo-vote:${wallet.toLowerCase()}`);
        setPending(null);
        await reload();
      }
      throw e;
    }
    try {
      localStorage.removeItem(`vertigo-vote:${wallet.toLowerCase()}`);
    } catch {}
    setPending(null);
    await reload();
    await refresh();
    setStatus("Voting transaction confirmed and market/positions refreshed.");
  }
  async function act(action: string) {
    const p = await api.request<any>("/api/live/vote/prepare", {
      engineId: engine,
      eventId: Number(eventId),
      action,
      proposer: proposer.trim() || wallet,
      outcome: Number(outcome),
      evidence,
      reason,
      proposalHash: review,
    });
    if (Date.now() / 1000 >= p.expiresAt)
      throw Error("Prepared action expired. Refresh and try again.");
    const hash = await send(p.transaction, (hash: string) => {
      const receipt = { id: p.id, hash, engine, eventId, action };
      setPending(receipt);
      try {
        localStorage.setItem(
          `vertigo-vote:${wallet.toLowerCase()}`,
          JSON.stringify(receipt),
        );
      } catch {}
    });
    await confirmed({ id: p.id, hash });
  }
  const v = view?.vote;
  const current = view
    ? Number(view.now) + Math.max(0, tick - (view.receivedAt || tick)) / 1000
    : 0;
  const locked = busy || !wallet || !!pending;
  const allowed = (action: string) =>
    view?.actions?.[action] &&
    !locked &&
    (action === "open"
      ? current < Number(view.info.closesAt)
      : action === "propose"
        ? current >= v.closesAt && current <= v.proposeBy
        : action === "challenge"
          ? current <= v.challengeBy
          : action === "vote"
            ? current <= v.voteBy
            : true);
  const events = market?.events.filter(
    (e: any) =>
      e.resolver?.toLowerCase() === market?.voteResolver?.toLowerCase(),
  );
  return (
    <section aria-label="Squad voting">
      <h2>Review the result</h2>
      <p>
        Review a proposed result, raise a challenge, or cast your vote. Every
        decision follows the event’s original rules.
      </p>
      <details>
        <summary>How squad voting works</summary>
        <p>
          An admin opens the vote before close with at least three distinct
          verified members who have each made a purchase. That member list is
          fixed for this vote.
        </p>
        <p>
          After close, the proposer has 10 minutes to submit a result. Members
          then have 2 minutes to challenge it. A challenge starts a 5-minute
          vote; more than half the members must agree. Without a challenge, the
          result can be finalized after 2 minutes. A missed proposal or no
          majority results in Void.
        </p>
      </details>
      <label>
        Voting event
        <select
          value={eventId}
          disabled={busy}
          onChange={(e) => {
            setEventId(e.target.value);
            setView(null);
            setReview("");
            setStatus("");
            setProposer("");
            setEvidence("");
            setReason("");
            setOutcome("1");
          }}
        >
          <option value="">Select an event</option>
          {(events || []).map((e: any) => (
            <option key={e.id} value={e.id}>
              {e.id}: {e.publishedText || e.question}
            </option>
          ))}
        </select>
      </label>
      {!events?.length && (
        <p>
          No voting events in this pool. Select Squad voting when creating a
          squad or defining a new event. Existing event resolvers cannot be
          switched.
        </p>
      )}
      {eventId && (
        <button
          disabled={busy}
          onClick={() =>
            void run(async () => {
              await reload();
            })
          }
        >
          Refresh voting state
        </button>
      )}
      {error && <p role="alert">{error}</p>}
      {view && !view.supported && <p>{view.reason}</p>}
      {view?.supported && (
        <>
          <p>
            Phase: <strong>{v.phase}</strong> · Proposer:{" "}
            {v.phase === "none" ? "Not selected" : v.proposer}
          </p>
          <p>
            Close:{" "}
            {new Date(Number(view.info.closesAt) * 1000).toLocaleString()} ·
            Proposal deadline:{" "}
            {v.phase === "none"
              ? "Shown once the vote opens"
              : new Date(v.proposeBy * 1000).toLocaleString()}
          </p>
          {view.info.resolved && v.phase !== "finalized" && (
            <p role="alert">
              The event was resolved outside this vote. Voting actions are
              disabled; inspect the engine resolution.
            </p>
          )}
          {v.phase === "none" ? (
            <>
              <p>
                {view.eligibleMembers.length} distinct gate-eligible members
                available. An admin can open the vote while the event is open.
              </p>
              <label>
                Designated proposer wallet
                <input
                  disabled={busy}
                  value={proposer}
                  placeholder={wallet || "0x…"}
                  onChange={(e) => setProposer(e.target.value)}
                />
              </label>
              <button
                disabled={!allowed("open")}
                onClick={() => void run(() => act("open"))}
              >
                Open vote · lock member list
              </button>
            </>
          ) : (
            <>
              <p>
                Members in this vote: {v.electorateSize} · Votes needed:{" "}
                {v.majority}
              </p>
              <details>
                <summary>View eligible wallets</summary>
                <ul>
                  {v.electorate.map((a: string) => (
                    <li key={a}>{a}</li>
                  ))}
                </ul>
              </details>
              <p>
                {!wallet
                  ? "Connect your wallet to check whether you can vote."
                  : view.eligibility.elector
                    ? "You can vote in this event."
                    : "You are not on this event’s fixed voter list."}{" "}
                {view.eligibility.voted
                  ? "Your vote has already been recorded."
                  : ""}
              </p>
              <p>
                Tally — Yes: {v.tally.yes}, No: {v.tally.no}, Void:{" "}
                {v.tally.void}
              </p>
            </>
          )}
          {["proposed", "challenged", "finalized"].includes(v.phase) && (
            <article>
              <p>
                Stored proposal: <strong>{label(v.proposal)}</strong>
              </p>
              <p>Evidence: {v.evidence}</p>
              {v.challengeReason && <p>Challenge: {v.challengeReason}</p>}
              {v.phase !== "finalized" && (
                <label>
                  <input
                    type="checkbox"
                    disabled={busy}
                    checked={review === view.proposalHash}
                    onChange={(e) =>
                      setReview(e.target.checked ? view.proposalHash : "")
                    }
                  />
                  I reviewed this proposal and its evidence.
                </label>
              )}
            </article>
          )}
          {v.phase === "open" && (
            <>
              <p>
                Use Publish a result to sign and publish through ENS. The direct
                proposer-only fallback is available after close.
              </p>
              <details>
                <summary>Direct proposal fallback</summary>
                <label>
                  Result
                  <select
                    disabled={busy}
                    value={outcome}
                    onChange={(e) => setOutcome(e.target.value)}
                  >
                    <option value="1">Yes</option>
                    <option value="0">No</option>
                  </select>
                </label>
                <label>
                  Evidence URI
                  <input
                    disabled={busy}
                    value={evidence}
                    onChange={(e) => setEvidence(e.target.value)}
                  />
                </label>
                <button
                  disabled={!allowed("propose")}
                  onClick={() => void run(() => act("propose"))}
                >
                  Propose directly
                </button>
              </details>
            </>
          )}
          {v.phase === "proposed" && (
            <>
              <p>
                Challenge until{" "}
                {new Date(v.challengeBy * 1000).toLocaleString()}.
              </p>
              <label>
                Why is the proposal wrong?
                <textarea
                  disabled={busy}
                  maxLength={512}
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                />
              </label>
              <button
                disabled={
                  !allowed("challenge") ||
                  review !== view.proposalHash ||
                  !reason.trim()
                }
                onClick={() => void run(() => act("challenge"))}
              >
                Challenge proposal
              </button>
            </>
          )}
          {v.phase === "challenged" && (
            <>
              <p>
                Vote until {new Date(v.voteBy * 1000).toLocaleString()}. Each
                elector votes once.
              </p>
              <label>
                Your vote
                <select
                  disabled={busy}
                  value={outcome}
                  onChange={(e) => setOutcome(e.target.value)}
                >
                  <option value="1">Yes</option>
                  <option value="0">No</option>
                  <option value="2">Void</option>
                </select>
              </label>
              <button
                disabled={!allowed("vote") || review !== view.proposalHash}
                onClick={() => void run(() => act("vote"))}
              >
                Cast one vote: {label(Number(outcome))}
              </button>
            </>
          )}
          {v.phase !== "none" && v.phase !== "finalized" && (
            <>
              <p>
                Finalization:{" "}
                {v.finalizable
                  ? `ready — ${label(v.finalizableOutcome)}`
                  : "not ready. No proposal or no majority becomes Void after its deadline."}
              </p>
              <button
                disabled={!allowed("finalize")}
                onClick={() => void run(() => act("finalize"))}
              >
                Finalize{" "}
                {v.finalizable ? label(v.finalizableOutcome) : "when ready"}
              </button>
            </>
          )}
          {v.phase === "finalized" && (
            <p>
              Final result: <strong>{label(v.outcome)}</strong>. Your eligible
              positions can now be claimed from Positions.
            </p>
          )}
        </>
      )}
      {pending && (
        <div>
          <p>
            Submitted {pending.action || "voting action"}
            {pending.eventId !== undefined
              ? ` for event ${pending.eventId}`
              : ""}
            .{" "}
            <a
              href={`https://sepolia.etherscan.io/tx/${pending.hash}`}
              target="_blank"
              rel="noreferrer"
            >
              View transaction
            </a>
          </p>
          <button
            disabled={busy || !wallet}
            onClick={() => void run(() => confirmed(pending))}
          >
            Verify confirmed voting transaction (do not resend)
          </button>
        </div>
      )}
      {status && <p role="status">{status}</p>}
    </section>
  );
}
