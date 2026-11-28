"use client";
import { useEffect, useRef, useState } from "react";
import {
  request,
  type Answer,
  type Outcome,
  type GroupDetail,
  type Profile,
  type PracticeRound,
  type PracticeAction,
  type PracticeQuote,
} from "@vertigo/consumer-contracts";
import { PracticeField, PracticeRules } from "./practice-wizard";
export const practicePost = <T,>(path: string, data: unknown) =>
  request<T>(path, { method: "POST", body: JSON.stringify(data) });
export const statusLabel = (status: string) =>
  ({
    open: "Open",
    closed: "Awaiting result",
    provisional: "Provisional",
    disputed: "Disputed",
    final: "Final · credit pending",
    void: "Void · refund pending",
    settled: "Settled",
    pending: "Pending confirmation",
    confirmed: "Confirmed",
    locked: "Locked",
    draft: "Draft",
    refunded: "Refunded",
    credited: "Credited",
    lost: "Lost",
    cancelled: "Cancelled",
  })[status] ?? status;
const amount = (n: number) =>
  n.toLocaleString(undefined, { maximumFractionDigits: 2 });
export const signed = (n: number) => (n > 0 ? "+" + amount(n) : amount(n));
const errorText = (e: unknown) =>
  e instanceof Error ? e.message : "Request failed. Try again.";
function Metric({ label, value }: { label: string; value: string | number }) {
  return (
    <div>
      <dt>{label}</dt>
      <dd>{value}</dd>
    </div>
  );
}
export function PracticeRoundDetail({
  round,
  group,
  profile,
  onUpdate,
  onClose,
  onNextRound,
}: {
  round: PracticeRound;
  group: GroupDetail;
  profile: Profile;
  onUpdate: (round: PracticeRound) => void;
  onClose: () => void;
  onNextRound?: () => void;
}) {
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [notice, setNotice] = useState("");
  const actionPending = useRef(false);
  const [side, setSide] = useState<Answer>("yes"),
    [stake, setStake] = useState<6 | 12>(12),
    [quote, setQuote] = useState<PracticeQuote | null>(null);
  const [team, setTeam] = useState(""),
    [answers, setAnswers] = useState<Answer[]>([]),
    [results, setResults] = useState<Outcome[]>(
      round.terms.questions.map(() => "yes"),
    );
  const [evidence, setEvidence] = useState(""),
    [objection, setObjection] = useState(""),
    [reviewEvidence, setReviewEvidence] = useState(""),
    [reason, setReason] = useState("");
  const entry =
    round.myEntries.find((e) => e.status !== "cancelled") ?? round.myEntries[0];
  const t = round.terms,
    editable = round.entryOpen && entry?.status === "pending";
  useEffect(() => {
    setAnswers(entry?.answers ?? []);
  }, [entry?.id, entry?.revision]);
  useEffect(() => {
    if (quote && quote.version !== round.version) setQuote(null);
  }, [round.version, quote]);
  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(""), 5500);
    return () => window.clearTimeout(timer);
  }, [notice]);
  const run = async (fn: () => Promise<unknown>, message?: string) => {
    if (actionPending.current) return;
    actionPending.current = true;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await fn();
      if (message) setNotice(message);
    } catch (e) {
      setError(errorText(e));
    } finally {
      actionPending.current = false;
      setBusy(false);
    }
  };
  const refresh = () =>
    run(async () => {
      onUpdate(await request<PracticeRound>("/practice/rounds/" + round.id));
      setQuote(null);
    });
  const perform = async (action: PracticeAction, message?: string) =>
    run(async () => {
      onUpdate(
        await practicePost<PracticeRound>(
          "/practice/rounds/" + round.id + "/actions",
          action,
        ),
      );
      if (action.type === "commit-pool") setQuote(null);
    }, message);
  const options = group.teams.filter(
    (team) => team.userIds.includes(profile.id) && team.userIds.length <= 2,
  );
  const selected = options.find((item) => item.id === team);
  const entryApproved = entry?.approvals.includes(profile.id);
  const ownerContribution = entry?.myStake ?? 0;
  const memberName = (id: string) =>
    group.members.find((m) => m.userId === id)?.displayName ?? "Former member";
  const isSettled = round.status === "settled";
  return (
    <div className="practice-detail">
      <div className="spread practice-heading">
        <div>
          <span className="badge">
            {t.kind === "pool" ? "Pool" : "Competition"} · Practice
          </span>
          <h2>{round.title}</h2>
          <p>
            {t.category} ·{" "}
            {round.status === "open" && !round.entryOpen
              ? "Cutoff reached"
              : statusLabel(round.status)}
          </p>
        </div>
        <div className="actions">
          <button
            className="button small"
            disabled={busy}
            onClick={() => void refresh()}
          >
            Refresh
          </button>
          <button className="button small ghost" onClick={onClose}>
            Back to rounds
          </button>
        </div>
      </div>
      <p className="practice-sample-note">
        Practice examples use sample credits and a simulated outcome. They
        create no spendable balance or financial position.
      </p>
      {error && (
        <div className="practice-feedback sheet-error" role="alert">
          <span>{error}</span>
          <button
            className="button small ghost"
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
          Updating…
        </p>
      )}
      <dl className="practice-metrics">
        <Metric label="Accepted entries" value={round.entryCount} />
        <Metric label="Minimum entries" value={t.minimum} />
        <Metric label="Close" value={new Date(t.closeAt).toLocaleString()} />
      </dl>
      <details className="practice-rules-box">
        <summary>View immutable rules and sources</summary>
        <PracticeRules terms={t} group={group} />
      </details>
      {t.kind === "pool" && (
        <section className="practice-block">
          <h3>{t.questions[0]?.title}</h3>
          <div className="practice-side-grid">
            <div>
              <span>Yes commitments</span>
              <strong>{round.sideTotals.yes}</strong>
            </div>
            <div>
              <span>No commitments</span>
              <strong>{round.sideTotals.no}</strong>
            </div>
          </div>
          <p className="small muted">
            Confirmed practice stakes in this round. Payout estimates use a
            separate fixed example snapshot while the pricing service is
            pending.
          </p>
          {round.entryOpen && !entry && (
            <>
              <div className="practice-choice-grid">
                {(["yes", "no"] as const).map((s) => (
                  <button
                    key={s}
                    className={
                      "practice-choice side-" +
                      s +
                      (side === s ? " active" : "")
                    }
                    onClick={() => {
                      setSide(s);
                      setQuote(null);
                    }}
                    aria-pressed={side === s}
                  >
                    {s === "yes" ? "Yes" : "No"}
                  </button>
                ))}
              </div>
              <PracticeField label="Your stake (sample credits)">
                <select
                  value={stake}
                  onChange={(e) => {
                    setStake(Number(e.target.value) as 6 | 12);
                    setQuote(null);
                  }}
                >
                  <option value={6}>6</option>
                  <option value={12}>12</option>
                </select>
              </PracticeField>
              <button
                className="button primary wide"
                disabled={busy}
                onClick={() =>
                  void run(async () =>
                    setQuote(
                      await practicePost<PracticeQuote>(
                        "/practice/rounds/" + round.id + "/quote",
                        { side, stake },
                      ),
                    ),
                  )
                }
              >
                Review estimate
              </button>
              {quote && (
                <div className="practice-quote">
                  <h3>Review {quote.side.toUpperCase()} entry</h3>
                  <dl className="practice-metrics">
                    <Metric label="Stake" value={quote.stake} />
                    <Metric
                      label="Estimated gross if correct"
                      value={quote.estimatedGross}
                    />
                    <Metric
                      label="Estimated net"
                      value={signed(quote.estimatedNet)}
                    />
                    <Metric label="Maximum loss" value={quote.maximumLoss} />
                    <Metric label="Fee" value={quote.fee} />
                    <Metric
                      label="Example pot Y / N"
                      value={quote.sampleYes + " / " + quote.sampleNo}
                    />
                  </dl>
                  <p className="small muted">
                    Reviewed {new Date(quote.asOf).toLocaleTimeString()} ·
                    expires {new Date(quote.expiresAt).toLocaleTimeString()}.
                    Actual participant-funded pool returns vary until close.
                  </p>
                  <button
                    className="button primary wide"
                    disabled={busy}
                    onClick={() =>
                      void perform(
                        { type: "commit-pool", quoteId: quote.id },
                        "Practice entry recorded; confirmation is pending.",
                      )
                    }
                  >
                    Confirm example entry
                  </button>
                </div>
              )}
            </>
          )}
          {entry && (
            <div className="practice-quote">
              <div className="spread">
                <b>Your entry · {entry.answers[0]?.toUpperCase()}</b>
                <span className="badge">{statusLabel(entry.status)}</span>
              </div>
              <p>
                Stake: {ownerContribution} sample credits{" "}
                {entry.poolQuote &&
                  "· reviewed gross " + entry.poolQuote.estimatedGross}
              </p>
              {entry.status === "pending" && round.entryOpen && (
                <button
                  className="button primary"
                  disabled={busy}
                  onClick={() =>
                    void perform(
                      { type: "confirm-pool", entryId: entry.id },
                      "Practice confirmation received.",
                    )
                  }
                >
                  Simulate confirmation
                </button>
              )}
              {entry.status === "cancelled" && (
                <p className="muted">Unconfirmed entry cancelled at close.</p>
              )}
            </div>
          )}
          {!round.entryOpen && !entry && (
            <p className="muted">Entries are closed.</p>
          )}
        </section>
      )}
      {t.kind === "competition" && (
        <section className="practice-block">
          <div className="spread">
            <h3>
              {t.format === "team"
                ? "Team competition"
                : "Individual competition"}
            </h3>
            <span className="badge">{t.questions.length} questions</span>
          </div>
          <p>
            {t.funding === "sponsor"
              ? "100 sample-credit sponsor prize · free entry"
              : "100 sample credits per accepted entry · prize varies with accepted entries"}
            . One point per correct answer, ties split the winning prize.
          </p>
          <div className="practice-entrant-list">
            {round.entrants.map((e, i) => (
              <span key={i}>
                {e.label} ·{" "}
                {statusLabel(e.status === "pending" ? "draft" : e.status)}
              </span>
            ))}
          </div>
          {round.entryOpen && !entry && (
            <>
              {t.format === "team" && (
                <PracticeField label="Choose your team">
                  <select
                    value={team}
                    onChange={(e) => setTeam(e.target.value)}
                  >
                    <option value="">Select an eligible roster</option>
                    {options.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name} ({t.userIds.length})
                      </option>
                    ))}
                  </select>
                </PracticeField>
              )}
              {t.format === "team" && !options.length && (
                <p className="muted">
                  Join or create a team with up to two members in the group
                  first.
                </p>
              )}
              <button
                className="button primary"
                disabled={busy || (t.format === "team" && !selected)}
                onClick={() =>
                  void perform(
                    {
                      type: "join-contest",
                      teamId: selected?.id ?? null,
                      teamVersion: selected?.version ?? null,
                    },
                    "Entry created. Complete and approve the answers before locking.",
                  )
                }
              >
                Start competition entry
              </button>
            </>
          )}
          {entry && (
            <div className="practice-quote">
              <div className="spread">
                <b>
                  {entry.label} ·{" "}
                  {statusLabel(
                    entry.status === "pending" ? "draft" : entry.status,
                  )}
                </b>
                <span className="badge">Revision {entry.revision}</span>
              </div>
              <p>
                Your example contribution: {ownerContribution} credits ·{" "}
                {entry.approvals.length}/{entry.userIds.length} approvals
              </p>
              {entry.userIds.map((id) => (
                <div className="practice-approval" key={id}>
                  <span>{memberName(id)}</span>
                  <span>
                    {entry.approvals.includes(id)
                      ? "Approved"
                      : "Awaiting approval"}
                  </span>
                </div>
              ))}
              {t.questions.map((q, i) => (
                <div className="practice-pick" key={i}>
                  <span>{q.title}</span>
                  <div className="actions">
                    {(["yes", "no"] as const).map((a) => (
                      <button
                        className={
                          "chip " + (answers[i] === a ? "selected" : "")
                        }
                        disabled={!editable || busy}
                        aria-pressed={answers[i] === a}
                        key={a}
                        onClick={() =>
                          setAnswers((v) => {
                            const x = [...v];
                            x[i] = a;
                            return x;
                          })
                        }
                      >
                        {a.toUpperCase()}
                      </button>
                    ))}
                  </div>
                </div>
              ))}
              {editable && (
                <div className="practice-toolbar">
                  <button
                    className="button"
                    disabled={busy || t.questions.some((_, i) => !answers[i])}
                    onClick={() =>
                      void perform(
                        {
                          type: "answers",
                          entryId: entry.id,
                          revision: entry.revision,
                          answers,
                        },
                        "Answers saved. Previous approvals cleared.",
                      )
                    }
                  >
                    Save answers
                  </button>
                  <button
                    className="button"
                    disabled={
                      busy ||
                      entry.answers.length !== t.questions.length ||
                      JSON.stringify(answers) !==
                        JSON.stringify(entry.answers) ||
                      entryApproved
                    }
                    onClick={() =>
                      void perform(
                        {
                          type: "approve",
                          entryId: entry.id,
                          revision: entry.revision,
                        },
                        "Your approval recorded.",
                      )
                    }
                  >
                    Approve my entry
                  </button>
                  <button
                    className="button primary"
                    disabled={
                      busy ||
                      entry.approvals.length !== entry.userIds.length ||
                      JSON.stringify(answers) !== JSON.stringify(entry.answers)
                    }
                    onClick={() =>
                      void perform(
                        {
                          type: "lock",
                          entryId: entry.id,
                          revision: entry.revision,
                        },
                        "Roster and answers locked.",
                      )
                    }
                  >
                    Lock entry
                  </button>
                </div>
              )}
            </div>
          )}
          {round.standings.length > 0 && (
            <div className="practice-standings">
              <h3>Final standings</h3>
              {round.standings.map((m, i) => (
                <div className="list-row" key={i}>
                  <span>
                    <b>
                      {round.standings.findIndex((s) => s.score === m.score) +
                        1}
                      . {m.label}
                    </b>
                  </span>
                  <strong>{m.score} pts</strong>
                </div>
              ))}
              <p className="small muted">
                Your actual example prize and net result appear separately in My
                Predictions.
              </p>
            </div>
          )}
        </section>
      )}
      <section className="practice-block">
        <div className="spread">
          <h3>Result &amp; review</h3>
          <span className="badge">{statusLabel(round.status)}</span>
        </div>
        {round.status === "open" && (
          <>
            <p className="muted">
              Resolve after the entry cutoff. The practice clock can be advanced
              for a walkthrough.
            </p>
            {round.canManage && (
              <button
                className="button"
                disabled={busy}
                onClick={() =>
                  void perform(
                    { type: "close" },
                    "Practice cutoff advanced. Unconfirmed entries were cancelled.",
                  )
                }
              >
                Simulate entry close
              </button>
            )}
          </>
        )}
        {round.status === "closed" && (
          <>
            <p className="muted">
              Awaiting a result from the designated source or resolver.
            </p>
            {round.canRecuse && (
              <button
                className="button"
                disabled={busy}
                onClick={() =>
                  void perform(
                    { type: "recuse" },
                    "Backup resolver is now designated.",
                  )
                }
              >
                Recuse as primary
              </button>
            )}
            {round.canPropose && (
              <div className="practice-quote">
                <h3>
                  {t.resolver === "source"
                    ? "Simulate official result"
                    : "Propose result as assigned resolver"}
                </h3>
                {t.questions.map((q, i) => (
                  <PracticeField key={i} label={q.title}>
                    <select
                      value={results[i]}
                      onChange={(e) =>
                        setResults((v) =>
                          v.map((x, j) =>
                            j === i ? (e.target.value as Outcome) : x,
                          ),
                        )
                      }
                    >
                      <option value="yes">Yes</option>
                      <option value="no">No</option>
                      <option value="void">Void / invalid</option>
                    </select>
                  </PracticeField>
                ))}
                <PracticeField label="Evidence reference or explanation">
                  <textarea
                    value={evidence}
                    onChange={(e) => setEvidence(e.target.value)}
                    maxLength={500}
                  />
                </PracticeField>
                <button
                  className="button primary"
                  disabled={busy || evidence.trim().length < 3}
                  onClick={() =>
                    void perform(
                      { type: "propose", outcomes: results, evidence },
                      "Provisional result published.",
                    )
                  }
                >
                  Publish provisional result
                </button>
              </div>
            )}
          </>
        )}
        {round.proposal && (
          <div className="practice-quote">
            <h3>Result evidence</h3>
            {round.proposal.outcomes.map((o, i) => (
              <div className="practice-pick" key={i}>
                <span>{t.questions[i]?.title}</span>
                <b>{o.toUpperCase()}</b>
              </div>
            ))}
            <p>{round.proposal.evidence}</p>
            <p className="small muted">
              Objection until{" "}
              {new Date(round.proposal.objectionUntil).toLocaleString()} ·
              Review until{" "}
              {new Date(round.proposal.reviewUntil).toLocaleString()} ·{" "}
              {round.proposal.objectionCount} objections
            </p>
            {round.proposal.reviewEvidence && (
              <p>Reviewer evidence: {round.proposal.reviewEvidence}</p>
            )}
          </div>
        )}
        {["provisional", "disputed"].includes(round.status) &&
          entry &&
          (entry.status === "confirmed" || entry.status === "locked") &&
          !round.myObjection && (
            <div>
              <PracticeField label="Objection reason">
                <textarea
                  value={objection}
                  onChange={(e) => setObjection(e.target.value)}
                  maxLength={500}
                />
              </PracticeField>
              <button
                className="button"
                disabled={busy || objection.trim().length < 3}
                onClick={() =>
                  void perform(
                    { type: "object", reason: objection },
                    "Objection submitted.",
                  )
                }
              >
                Submit objection
              </button>
            </div>
          )}
        {round.myObjection && (
          <p className="muted">Your objection: {round.myObjection}</p>
        )}
        {round.status === "disputed" && round.canReview && (
          <div className="practice-quote">
            <h3>
              {t.reviewerId
                ? "Independent review"
                : "Simulate independent review"}
            </h3>
            {round.reviewObjections.map((o, i) => (
              <p key={i}>Objection: {o}</p>
            ))}
            <PracticeField label="Review evidence and reason">
              <textarea
                value={reviewEvidence}
                maxLength={500}
                onChange={(e) => setReviewEvidence(e.target.value)}
              />
            </PracticeField>
            <div className="actions">
              <button
                className="button primary"
                disabled={busy || reviewEvidence.trim().length < 3}
                onClick={() =>
                  void perform(
                    {
                      type: "review",
                      decision: "uphold",
                      evidence: reviewEvidence,
                    },
                    "Result upheld.",
                  )
                }
              >
                Uphold result
              </button>
              <button
                className="button"
                disabled={busy || reviewEvidence.trim().length < 3}
                onClick={() =>
                  void perform(
                    {
                      type: "review",
                      decision: "void",
                      evidence: reviewEvidence,
                    },
                    "Void and refund recorded.",
                  )
                }
              >
                Void round
              </button>
            </div>
          </div>
        )}
        {round.status === "provisional" && round.canFinalize && (
          <button
            className="button"
            disabled={busy}
            onClick={() =>
              void perform(
                { type: "finalize" },
                "Practice objection window advanced and the result is final.",
              )
            }
          >
            Simulate objection window close
          </button>
        )}
        {["closed", "disputed"].includes(round.status) && round.canManage && (
          <div className="practice-toolbar">
            <button
              className="button ghost"
              disabled={busy}
              onClick={() =>
                void perform(
                  { type: "expire" },
                  "Missed deadline simulated. Refund is ready.",
                )
              }
            >
              Simulate missed resolution deadline
            </button>
          </div>
        )}
        {["final", "void"].includes(round.status) && (
          <>
            <p className="muted">
              Final example result is ready. Receipt credit is a separate step.
            </p>
            {round.canManage && (
              <button
                className="button primary"
                disabled={busy}
                onClick={() =>
                  void perform(
                    { type: "credit" },
                    "Example receipts finalized.",
                  )
                }
              >
                Simulate receipt credit / refund
              </button>
            )}
          </>
        )}
        {isSettled && (
          <div className="callout">
            <p>
              Receipt finalized. View your gross, net and refund details in My
              Predictions.
            </p>
          </div>
        )}
      </section>
      <section className="practice-block">
        <h3>Round recap</h3>
        <p className="muted small">Share your reasoning with group members.</p>
        {round.recap.map((r) => (
          <div className="list-row" key={r.id}>
            <div>
              <b>{r.authorLabel}</b>
              <p>{r.reason}</p>
            </div>
            <button
              className={"chip " + (r.reacted ? "selected" : "")}
              disabled={busy}
              aria-pressed={r.reacted}
              onClick={() => void perform({ type: "react", recapId: r.id })}
            >
              ♥ {r.reactionCount}
            </button>
          </div>
        ))}
        <PracticeField label="Add a reason or recap">
          <textarea
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            maxLength={500}
          />
        </PracticeField>
        <button
          className="button"
          disabled={busy || reason.trim().length < 3}
          onClick={() =>
            void run(async () => {
              onUpdate(
                await practicePost<PracticeRound>(
                  "/practice/rounds/" + round.id + "/actions",
                  { type: "reason", reason },
                ),
              );
              setReason("");
            }, "Recap posted.")
          }
        >
          Post recap
        </button>
        {t.shareConsent && (
          <div className="practice-share">
            <b>Members-only link preview</b>
            <p>
              {round.title} ·{" "}
              {t.kind === "pool" ? "Prediction pool" : "Competition"} ·{" "}
              {statusLabel(round.status)}
            </p>
            <button
              className="button small"
              onClick={() =>
                void run(
                  () =>
                    navigator.clipboard.writeText(
                      location.origin +
                        "/#practice=" +
                        round.groupId +
                        "." +
                        round.id,
                    ),
                  "Member link copied.",
                )
              }
            >
              Copy round link
            </button>
          </div>
        )}
        {isSettled && onNextRound && (
          <button className="button primary wide" onClick={onNextRound}>
            Plan the next round
          </button>
        )}
      </section>
    </div>
  );
}
