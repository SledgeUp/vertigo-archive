"use client";
import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  request,
  ConsumerError,
  type Catalog,
  type CatalogItem,
  type Draft,
  type GroupDetail,
  type Group,
  type Profile,
  type ParlayAction,
  type ParlayQuote,
  type ParlayReceipt,
  type ParlayReceiptAction,
  type ParlayWorkspace,
} from "@vertigo/consumer-contracts";

const post = <T,>(path: string, data: unknown) =>
  request<T>(path, { method: "POST", body: JSON.stringify(data) });
const errorMessage = (e: unknown) =>
  e instanceof Error ? e.message : "Request failed. Try again.";
const labels: Record<string, string> = {
  collecting: "Review open",
  locked: "Locked",
  cancelled: "Cancelled",
  stale: "Revision changed",
  expired: "Expired",
  reserved: "Ready to submit",
  submitted: "Submitted",
  unknown: "Awaiting confirmation",
  filled: "Filled",
  partial: "Partially filled",
  "no-fill": "Not filled",
  settled: "Result credited",
  lost: "Lost",
  refunded: "Refunded",
  undecided: "Awaiting choice",
  participant: "Participant",
  observer: "Contributor only",
  approved: "Approved",
  rejected: "Declined",
  pending: "Pending",
};
const label = (s: string) => labels[s] ?? s;
function Quote({ quote }: { quote: ParlayQuote }) {
  return (
    <div className="practice-quote">
      <p className="eyebrow">Your sample terms · separate ticket</p>
      <dl className="practice-metrics parlay-metrics">
        <div>
          <dt>Maximum cost</dt>
          <dd>{quote.budget} credits</dd>
        </div>
        <div>
          <dt>Gross if all correct</dt>
          <dd>{quote.grossIfCorrect}</dd>
        </div>
        <div>
          <dt>Maximum loss</dt>
          <dd>{quote.maximumLoss}</dd>
        </div>
        <div>
          <dt>Fee</dt>
          <dd>{quote.fee}</dd>
        </div>
      </dl>
      <p className="small muted">
        {quote.partialCost === null
          ? "Full fill only."
          : `Partial fill permitted: ${quote.partialCost} cost, ${quote.partialGrossIfCorrect} gross if all correct.`}{" "}
        A wrong selection pays zero; a void selection refunds the filled example
        cost. Fixed illustration, not provider odds.
      </p>
      <p className="small muted">
        Expires {new Date(quote.expiresAt).toLocaleString()} · terms{" "}
        {quote.digest.slice(0, 8)}
      </p>
    </div>
  );
}
function ReceiptControls({
  receipt,
  onChange,
  busy,
  run,
  allowSubmit = true,
}: {
  receipt: ParlayReceipt;
  onChange: (r: ParlayReceipt) => void;
  busy: boolean;
  run: (fn: () => Promise<void>, message?: string) => void;
  allowSubmit?: boolean;
}) {
  const [scenario, setScenario] = useState<
    "filled" | "partial" | "no-fill" | "unknown"
  >("filled");
  const act = (action: ParlayReceiptAction, message: string) =>
    run(
      async () =>
        onChange(
          await post<ParlayReceipt>(
            "/parlay/receipts/" + receipt.id + "/actions",
            action,
          ),
        ),
      message,
    );
  return (
    <div className="parlay-receipt">
      <div className="spread">
        <b>Individual practice ticket</b>
        <span className="badge">{label(receipt.status)}</span>
      </div>
      <dl className="practice-metrics parlay-metrics">
        <div>
          <dt>Actual example cost</dt>
          <dd>{receipt.actualCost ?? "—"}</dd>
        </div>
        <div>
          <dt>Result gross</dt>
          <dd>{receipt.gross ?? "—"}</dd>
        </div>
        <div>
          <dt>Net result</dt>
          <dd>
            {receipt.net === null
              ? "—"
              : receipt.net > 0
                ? "+" + receipt.net
                : receipt.net}
          </dd>
        </div>
        <div>
          <dt>Fee</dt>
          <dd>{receipt.fee}</dd>
        </div>
      </dl>
      {receipt.status === "reserved" && (
        <>
          <p className="small muted">
            Nothing has been submitted. This is a non-spendable example; you may
            cancel.
          </p>
          {allowSubmit && (
            <label className="field">
              <span>Simulated provider response</span>
              <select
                value={scenario}
                onChange={(e) => setScenario(e.target.value as typeof scenario)}
              >
                <option value="filled">Full fill</option>
                {receipt.quote.partialCost !== null && (
                  <option value="partial">Partial fill</option>
                )}
                <option value="no-fill">No fill</option>
                <option value="unknown">Unknown response</option>
              </select>
            </label>
          )}
          <div className="actions">
            {allowSubmit && (
              <button
                className="button primary"
                disabled={busy}
                onClick={() =>
                  act(
                    { type: "submit", scenario },
                    "Sample submission recorded.",
                  )
                }
              >
                Submit sample ticket
              </button>
            )}
            <button
              className="button"
              disabled={busy}
              onClick={() =>
                act({ type: "cancel" }, "Unsubmitted ticket cancelled.")
              }
            >
              Cancel ticket
            </button>
          </div>
        </>
      )}
      {["submitted", "unknown"].includes(receipt.status) && (
        <>
          <p className="callout small">
            {receipt.status === "unknown"
              ? "The response is unknown. Do not submit again or assume a refund."
              : "Submission is pending a simulated provider response."}{" "}
            Rechecking updates this same ticket.
          </p>
          <button
            className="button primary"
            disabled={busy}
            onClick={() =>
              act({ type: "recheck" }, "Sample provider response checked.")
            }
          >
            Check ticket status
          </button>
        </>
      )}
      {["filled", "partial"].includes(receipt.status) && (
        <p className="small muted">
          Awaiting the shared event result. Only the amount actually filled is
          counted.
        </p>
      )}
      <div className="parlay-leg-summary">
        {receipt.legs.map((p, i) => (
          <div className="list-row" key={p.marketId}>
            <span>{p.market.title}</span>
            <span>
              {p.outcomeId.toUpperCase()}
              {receipt.outcomes
                ? " → " + receipt.outcomes[i]?.toUpperCase()
                : ""}
            </span>
          </div>
        ))}
      </div>
      <p className="small muted">
        Ticket {receipt.id.slice(0, 8)} · revision {receipt.revision} · sample
        credits only
      </p>
    </div>
  );
}
export function ParlayPanel({
  draft,
  group,
  profile,
  catalog,
  onDraft,
  onClose,
}: {
  draft: Draft;
  group: GroupDetail;
  profile: Profile;
  catalog: Catalog | null;
  onDraft: (d: Draft) => void;
  onClose: () => void;
}) {
  const [workspace, setWorkspace] = useState<ParlayWorkspace | null>(null),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [notice, setNotice] = useState("");
  const [filter, setFilter] = useState(""),
    [choice, setChoice] = useState<"participant" | "observer">("participant"),
    [budget, setBudget] = useState<10 | 20>(10),
    [allowPartial, setAllowPartial] = useState(false),
    [shareProgress, setShareProgress] = useState(false);
  const pending = useRef(false),
    alive = useRef(true),
    requestEpoch = useRef(0),
    polling = useRef(false);
  const path = "/parlay/drafts/" + draft.id,
    draftPath = "/drafts/" + draft.id;
  const refresh = async () => {
    const epoch = ++requestEpoch.current;
    try {
      const w = await request<ParlayWorkspace>(path);
      if (alive.current && epoch === requestEpoch.current) {
        onDraft(w.draft);
        setWorkspace(w);
      }
    } catch (e) {
      if (
        e instanceof ConsumerError &&
        ["FORBIDDEN", "NOT_FOUND", "AUTH_REQUIRED"].includes(e.code) &&
        alive.current &&
        epoch === requestEpoch.current
      )
        onClose();
      if (epoch === requestEpoch.current) throw e;
    }
  };
  const run = (fn: () => Promise<void>, message?: string) => {
    if (pending.current) return;
    pending.current = true;
    requestEpoch.current++;
    setBusy(true);
    setError("");
    setNotice("");
    void fn()
      .then(() => {
        if (alive.current && message) setNotice(message);
      })
      .catch((e) => {
        if (alive.current) setError(errorMessage(e));
      })
      .finally(() => {
        pending.current = false;
        if (alive.current) setBusy(false);
      });
  };
  useEffect(() => {
    alive.current = true;
    run(refresh);
    return () => {
      alive.current = false;
    };
  }, [draft.id, profile.id]);
  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(""), 5000);
    return () => window.clearTimeout(timer);
  }, [notice]);
  // Poll only the read endpoint; never replay a submission automatically.
  useEffect(() => {
    const timer = window.setInterval(() => {
      if (
        !pending.current &&
        !polling.current &&
        document.visibilityState === "visible"
      ) {
        polling.current = true;
        void refresh()
          .catch((e) => {
            if (alive.current) setError(errorMessage(e));
          })
          .finally(() => {
            polling.current = false;
          });
      }
    }, 20_000);
    return () => window.clearInterval(timer);
  }, [draft.id, profile.id]);
  const review = workspace?.review,
    locked = review?.status === "locked",
    owner = draft.ownerId === profile.id,
    me = review?.participants.find((p) => p.userId === profile.id);
  const options = [
    ...(catalog?.items ?? []),
    ...(workspace?.nativeMarkets ?? []),
  ];
  useEffect(() => {
    setChoice(me?.choice === "observer" ? "observer" : "participant");
    setBudget(review?.myQuote?.budget ?? 10);
    setAllowPartial(review?.myQuote?.partialCost != null);
    setShareProgress(review?.myShareProgress ?? false);
  }, [
    review?.id,
    me?.choice,
    review?.myQuote?.budget,
    review?.myQuote?.partialCost,
    review?.myShareProgress,
  ]);
  const name = (id: string) =>
    id === profile.id
      ? "You"
      : (group.members.find((m) => m.userId === id)?.displayName ??
        "Former collaborator");
  const perform = (action: ParlayAction, message?: string) =>
    run(async () => {
      const w = await post<ParlayWorkspace>(path + "/actions", action);
      onDraft(w.draft);
      setWorkspace(w);
    }, message);
  const binding = review
    ? { reviewId: review.id, version: review.version }
    : null;
  const vote = (
    type: "reject" | "withdraw" | "lock" | "cancel" | "results",
    message: string,
  ) => {
    if (binding) perform({ ...binding, type }, message);
  };
  const edit = (
    item: Pick<CatalogItem, "id" | "sourceId" | "criteriaVersion">,
    outcome: "yes" | "no" | null,
  ) =>
    run(async () => {
      const picks = draft.picks
        .filter((p) => p.marketId !== item.id || p.sourceId !== item.sourceId)
        .map(({ contributorId: _, ...p }) => p);
      if (outcome)
        picks.push({
          sourceId: item.sourceId,
          marketId: item.id,
          criteriaVersion: item.criteriaVersion,
          outcomeId: outcome,
        });
      const d = await post<Draft>(draftPath + "/revisions", {
        revision: draft.revision,
        picks,
      });
      onDraft(d);
      setWorkspace(await request<ParlayWorkspace>(path));
    }, "Selection saved.");
  const collaborator = (userId: string, remove = false) =>
    run(
      async () => {
        await post(draftPath + "/collaborators" + (remove ? "/remove" : ""), {
          userId,
        });
        await refresh();
      },
      remove ? "Collaborator removed." : "Invitation sent.",
    );
  const updateReceipt = (r: ParlayReceipt) =>
    setWorkspace((old) =>
      old && old.review
        ? { ...old, review: { ...old.review, myReceipt: r } }
        : old,
    );
  return (
    <div className="draft-panel parlay-panel">
      <div className="spread practice-heading">
        <div>
          <p className="eyebrow">
            {draft.picks.length === 1
              ? "Single prediction"
              : "Collaborative slip"}{" "}
            · Revision {draft.revision}
          </p>
          <h2>{draft.name}</h2>
        </div>
        <div className="actions">
          <button
            className="button small"
            disabled={busy}
            onClick={() => run(refresh)}
          >
            Refresh
          </button>
          <button className="button small ghost" onClick={onClose}>
            Close
          </button>
        </div>
      </div>
      <p className="practice-sample-note">
        Build picks together. Practice tickets are separate and individually
        owned; no real funds, live quote, or joint execution.
      </p>
      {error && (
        <div className="practice-feedback sheet-error" role="alert">
          <span>{error}</span>
          <button
            className="icon"
            aria-label="Dismiss error"
            onClick={() => setError("")}
          >
            ×
          </button>
        </div>
      )}
      {notice && (
        <p className="practice-feedback practice-success" role="status">
          {notice}
        </p>
      )}
      {busy && (
        <p className="practice-feedback small muted" role="status">
          Updating slip…
        </p>
      )}
      <section className="parlay-section">
        <div className="spread">
          <h3>1 · Build your slip</h3>
          <span className="badge">{draft.picks.length} selections</span>
        </div>
        <div className="parlay-people">
          {[draft.ownerId, ...draft.collaboratorIds].map((uid) => (
            <div className="parlay-person" key={uid}>
              <span>
                {name(uid)}{" "}
                <small>
                  {uid === draft.ownerId ? "Creator" : "Collaborator"}
                </small>
              </span>
              {owner && uid !== profile.id && !locked && (
                <button
                  className="button small ghost"
                  disabled={busy}
                  onClick={() => collaborator(uid, true)}
                >
                  Remove
                </button>
              )}
            </div>
          ))}
        </div>
        {owner && !locked && (
          <form
            className="inline-form"
            onSubmit={(e: FormEvent<HTMLFormElement>) => {
              e.preventDefault();
              const select = new FormData(e.currentTarget).get("user");
              if (select) collaborator(String(select));
            }}
          >
            <select name="user" aria-label="Invite group member" required>
              <option value="">Choose a group member</option>
              {group.members
                .filter(
                  (m) =>
                    m.userId !== profile.id &&
                    !draft.collaboratorIds.includes(m.userId),
                )
                .map((m) => (
                  <option key={m.userId} value={m.userId}>
                    {m.displayName}
                  </option>
                ))}
            </select>
            <button className="button" disabled={busy}>
              Invite collaborator
            </button>
          </form>
        )}
        <button
          className="button small"
          disabled={busy}
          onClick={() =>
            run(async () => {
              await navigator.clipboard.writeText(
                location.origin +
                  location.pathname +
                  "#parlay=" +
                  group.id +
                  "." +
                  draft.id,
              );
            }, "Private slip link copied. Only existing collaborators can open it.")
          }
        >
          Copy slip link
        </button>
        <div className="parlay-leg-summary">
          {draft.picks.length === 0 ? (
            <p className="muted small">Choose your first prediction below.</p>
          ) : (
            draft.picks.map((p) => {
              const item = options.find(
                (m) => m.id === p.marketId && m.sourceId === p.sourceId,
              );
              const removable =
                p.contributorId === profile.id ||
                (owner && !draft.collaboratorIds.includes(p.contributorId));
              return (
                <div className="pick-row" key={p.sourceId + ":" + p.marketId}>
                  <div>
                    <b>{item?.title ?? p.marketId}</b>
                    <small>
                      {name(p.contributorId)} ·{" "}
                      {item?.sourceLabel ?? p.sourceId}
                    </small>
                  </div>
                  <div className="actions">
                    <span
                      className={
                        "badge " + (p.outcomeId === "yes" ? "" : "subtle")
                      }
                    >
                      {p.outcomeId.toUpperCase()}
                    </span>
                    {removable && !locked && (
                      <button
                        className="icon"
                        aria-label={"Remove " + (item?.title ?? p.marketId)}
                        onClick={() =>
                          edit(
                            {
                              id: p.marketId,
                              sourceId: p.sourceId,
                              criteriaVersion: p.criteriaVersion,
                            },
                            null,
                          )
                        }
                        disabled={busy}
                      >
                        ×
                      </button>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>
        {!locked && (
          <details open className="practice-rules-box">
            <summary>Add or edit predictions</summary>
            <label className="field">
              <span>Search markets</span>
              <input
                value={filter}
                onChange={(e) => setFilter(e.target.value)}
                placeholder="Search questions or category"
              />
            </label>
            {options
              .filter((m) =>
                (m.title + " " + m.category)
                  .toLowerCase()
                  .includes(filter.toLowerCase()),
              )
              .map((item) => {
                const p = draft.picks.find(
                  (x) => x.marketId === item.id && x.sourceId === item.sourceId,
                );
                const disabled =
                  busy ||
                  item.status === "closed" ||
                  !!(p && p.contributorId !== profile.id);
                return (
                  <div className="pick-row" key={item.sourceId + ":" + item.id}>
                    <div>
                      <b>{item.title}</b>
                      <small>
                        {item.sourceLabel} · {item.category} · {item.status}
                      </small>
                    </div>
                    <div className="actions">
                      {(["yes", "no"] as const).map((side) => (
                        <button
                          key={side}
                          aria-pressed={p?.outcomeId === side}
                          className={
                            "chip " + (p?.outcomeId === side ? "selected" : "")
                          }
                          disabled={disabled}
                          onClick={() => edit(item, side)}
                        >
                          {side.toUpperCase()}
                        </button>
                      ))}
                    </div>
                  </div>
                );
              })}
            {!catalog && options.length === 0 && (
              <p className="small muted">
                The catalog is unavailable. Refresh Explore and try again.
              </p>
            )}
          </details>
        )}
      </section>
      <section className="parlay-section">
        <div className="spread">
          <h3>2 · Review together</h3>
          {review && <span className="badge">{label(review.status)}</span>}
        </div>
        {!workspace ? (
          <p className="muted">Checking available practice modes…</p>
        ) : (
          <p className="callout small">{workspace.capability.reason}</p>
        )}
        {review && (
          <p className="small muted">
            Review revision {review.revision} ·{" "}
            {new Date(review.expiresAt).toLocaleString()}
          </p>
        )}
        {review && (
          <details className="practice-rules-box">
            <summary>Review exact questions and source terms</summary>
            {review.legs.map((l) => (
              <div
                className="parlay-section"
                key={l.sourceId + ":" + l.marketId}
              >
                <div className="spread">
                  <b>{l.market.title}</b>
                  <span className="badge">{l.outcomeId.toUpperCase()}</span>
                </div>
                <p className="small muted">
                  {l.market.sourceLabel} · Closes{" "}
                  {new Date(l.market.closeAt).toLocaleString()}
                </p>
                <p>{l.market.description}</p>
                <p className="small muted">
                  Criteria version {l.market.criteriaVersion}
                </p>
              </div>
            ))}
          </details>
        )}
        {(!review ||
          ["cancelled", "stale", "expired"].includes(review.status)) &&
          owner &&
          workspace?.capability.supported && (
            <button
              className="button primary"
              disabled={busy}
              onClick={() =>
                perform(
                  { type: "start", revision: draft.revision },
                  "Review opened. Ask everyone to choose their participation.",
                )
              }
            >
              Start review
            </button>
          )}
        {review?.status === "collecting" && binding && (
          <>
            <div className="parlay-people">
              {review.participants.map((p) => (
                <div className="parlay-person" key={p.userId}>
                  <b>{name(p.userId)}</b>
                  <span>
                    {label(p.choice)}
                    {p.choice === "participant"
                      ? " · " + label(p.approval)
                      : ""}
                  </span>
                </div>
              ))}
            </div>
            <h4>Your participation</h4>
            {me && (
              <p className="small muted">
                Saved choice: {label(me.choice)}
                {review.myQuote
                  ? " · " + review.myQuote.budget + " credits"
                  : ""}
              </p>
            )}
            <div className="actions">
              <button
                className={
                  "chip " + (choice === "participant" ? "selected" : "")
                }
                onClick={() => setChoice("participant")}
              >
                Participate
              </button>
              <button
                className={"chip " + (choice === "observer" ? "selected" : "")}
                onClick={() => setChoice("observer")}
              >
                Contribute picks only
              </button>
            </div>
            {choice === "participant" && (
              <>
                <label className="field">
                  <span>Your sample budget</span>
                  <select
                    value={budget}
                    onChange={(e) =>
                      setBudget(Number(e.target.value) as 10 | 20)
                    }
                  >
                    <option value={10}>10 credits</option>
                    <option value={20}>20 credits</option>
                  </select>
                </label>
                <label className="parlay-check">
                  <input
                    type="checkbox"
                    checked={allowPartial}
                    onChange={(e) => setAllowPartial(e.target.checked)}
                  />{" "}
                  Allow the shown partial fill
                </label>
              </>
            )}
            <label className="parlay-check">
              <input
                type="checkbox"
                checked={shareProgress}
                onChange={(e) => setShareProgress(e.target.checked)}
              />{" "}
              Share ticket status with collaborators (never amounts)
            </label>
            <button
              className="button"
              disabled={busy}
              onClick={() =>
                perform(
                  {
                    ...binding,
                    type: "choose",
                    choice,
                    budget: choice === "participant" ? budget : null,
                    allowPartial,
                    shareProgress,
                  },
                  "Participation saved. Earlier approvals are reset.",
                )
              }
            >
              Save choice
            </button>
            {review.myQuote && (
              <>
                <Quote quote={review.myQuote} />
                <p className="small muted">
                  Approve the saved terms only. Changes to the slip, budget or
                  participation require a new approval.
                </p>
                <div className="actions">
                  <button
                    className="button primary"
                    disabled={
                      busy ||
                      review.participants.some(
                        (p) => p.choice === "undecided",
                      ) ||
                      me?.approval === "approved"
                    }
                    onClick={() =>
                      perform(
                        {
                          ...binding,
                          type: "approve",
                          quoteDigest: review.myQuote!.digest,
                        },
                        "Your own terms approved.",
                      )
                    }
                  >
                    Approve my terms
                  </button>
                  <button
                    className="button"
                    disabled={busy || me?.approval === "approved"}
                    onClick={() => vote("reject", "You declined these terms.")}
                  >
                    Decline
                  </button>
                  {me?.approval === "approved" && (
                    <button
                      className="button"
                      disabled={busy}
                      onClick={() => vote("withdraw", "Approval withdrawn.")}
                    >
                      Withdraw approval
                    </button>
                  )}
                </div>
              </>
            )}
            {owner && (
              <div className="actions parlay-lock">
                <button
                  className="button primary"
                  disabled={
                    busy ||
                    review.participants.some(
                      (p) =>
                        p.choice === "undecided" ||
                        (p.choice === "participant" &&
                          p.approval !== "approved"),
                    ) ||
                    !review.participants.some((p) => p.choice === "participant")
                  }
                  onClick={() =>
                    vote(
                      "lock",
                      "Shared review locked. Each participant must submit separately.",
                    )
                  }
                >
                  Lock reviewed slip
                </button>
                <button
                  className="button ghost"
                  disabled={busy}
                  onClick={() => vote("cancel", "Review cancelled.")}
                >
                  Cancel review
                </button>
              </div>
            )}
          </>
        )}
      </section>
      {locked && review && binding && (
        <section className="parlay-section">
          <h3>3 · Individual tickets & results</h3>
          <p className="small muted">
            The shared selections are immutable. Every participant owns and
            submits only their own ticket.
          </p>
          <div className="parlay-people">
            {review.participants.map((p) => (
              <div className="parlay-person" key={p.userId}>
                <b>{name(p.userId)}</b>
                <span>
                  {label(p.choice)} ·{" "}
                  {p.progress
                    ? label(p.progress)
                    : "Status private / not submitted"}
                </span>
              </div>
            ))}
          </div>
          {me && (
            <label className="parlay-check">
              <input
                type="checkbox"
                checked={review.myShareProgress}
                disabled={busy}
                onChange={(e) =>
                  perform(
                    {
                      ...binding,
                      type: "share",
                      shareProgress: e.target.checked,
                    },
                    "Sharing preference saved.",
                  )
                }
              />{" "}
              Share my ticket status (never amounts)
            </label>
          )}
          {review.myQuote && <Quote quote={review.myQuote} />}
          {!review.outcomes && Date.parse(review.expiresAt) <= Date.now() && (
            <p className="callout small">
              The sample quote expired. Unsubmitted tickets can be cancelled;
              submitted tickets must be checked. Create a fresh slip for a new
              review.
            </p>
          )}
          {review.myReceipt ? (
            <ReceiptControls
              receipt={review.myReceipt}
              onChange={updateReceipt}
              busy={busy}
              run={run}
              allowSubmit={
                !review.outcomes && Date.parse(review.expiresAt) > Date.now()
              }
            />
          ) : (
            me?.choice === "participant" &&
            !review.outcomes && (
              <button
                className="button primary"
                disabled={busy || Date.parse(review.expiresAt) <= Date.now()}
                onClick={() =>
                  perform(
                    { ...binding, type: "prepare" },
                    "Your own sample ticket is ready.",
                  )
                }
              >
                Prepare my ticket
              </button>
            )
          )}
          {me?.choice === "observer" && (
            <p className="callout small">
              You contributed picks without placing a ticket.
            </p>
          )}
          {review.outcomes ? (
            <div className="parlay-leg-summary">
              {review.legs.map((l, i) => (
                <div className="list-row" key={l.marketId}>
                  <span>{l.market.title}</span>
                  <b>{review.outcomes![i]?.toUpperCase()}</b>
                </div>
              ))}
            </div>
          ) : (
            owner && (
              <button
                className="button"
                disabled={busy}
                onClick={() =>
                  vote("results", "Fixed sample outcomes published.")
                }
              >
                Simulate final outcomes
              </button>
            )
          )}
        </section>
      )}
    </div>
  );
}
export function ParlayPredictions({
  profile,
  groups,
}: {
  profile: Profile;
  groups: Group[];
}) {
  const [receipts, setReceipts] = useState<ParlayReceipt[]>([]),
    [loading, setLoading] = useState(true),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [notice, setNotice] = useState("");
  const pending = useRef(false),
    alive = useRef(true);
  const [groupFilter, setGroupFilter] = useState("all");
  const run = (fn: () => Promise<void>, message?: string) => {
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    setError("");
    setNotice("");
    void fn()
      .then(() => {
        if (alive.current && message) setNotice(message);
      })
      .catch((e) => {
        if (alive.current) setError(errorMessage(e));
      })
      .finally(() => {
        pending.current = false;
        if (alive.current) {
          setBusy(false);
          setLoading(false);
        }
      });
  };
  const refresh = () =>
    run(async () =>
      setReceipts(await request<ParlayReceipt[]>("/parlay/receipts")),
    );
  useEffect(() => {
    alive.current = true;
    refresh();
    return () => {
      alive.current = false;
    };
  }, [profile.id]);
  return (
    <section className="panel practice-section">
      <div className="spread">
        <div>
          <p className="eyebrow">Shared selections · separate ownership</p>
          <h2>Parlay & single tickets</h2>
        </div>
        <button className="button small" disabled={busy} onClick={refresh}>
          Refresh
        </button>
      </div>
      <p className="small muted">
        Practice receipts only. Submitted or unknown tickets can be checked
        here, including after leaving a group.
      </p>
      <label className="field">
        <span>Filter by workspace</span>
        <select
          value={groupFilter}
          onChange={(e) => setGroupFilter(e.target.value)}
        >
          <option value="all">All groups</option>
          {[...new Set(receipts.map((r) => r.groupId))].map((id) => (
            <option key={id} value={id}>
              {groups.find((g) => g.id === id)?.name ??
                "Former group · " + id.slice(0, 8)}
            </option>
          ))}
        </select>
      </label>
      {error && (
        <p className="sheet-error" role="alert">
          {error}
        </p>
      )}
      {notice && (
        <p className="practice-success" role="status">
          {notice}
        </p>
      )}
      {loading ? (
        <p className="muted">Loading tickets…</p>
      ) : receipts.filter(
          (r) => groupFilter === "all" || r.groupId === groupFilter,
        ).length === 0 ? (
        <p className="muted">
          No sample tickets yet. Build a slip from Explore or Groups.
        </p>
      ) : (
        receipts
          .filter((r) => groupFilter === "all" || r.groupId === groupFilter)
          .map((r) => (
            <details key={r.id} className="practice-receipt">
              <summary>
                <div>
                  <b>{r.title}</b>
                  <small>
                    {r.legs.length} selection{r.legs.length === 1 ? "" : "s"} ·{" "}
                    {new Date(r.createdAt).toLocaleDateString()}
                  </small>
                </div>
                <span className="badge">{label(r.status)}</span>
              </summary>
              <Quote quote={r.quote} />
              <ReceiptControls
                receipt={r}
                onChange={(next) =>
                  setReceipts((old) =>
                    old.map((item) => (item.id === next.id ? next : item)),
                  )
                }
                busy={busy}
                run={run}
                allowSubmit={false}
              />
            </details>
          ))
      )}
    </section>
  );
}
