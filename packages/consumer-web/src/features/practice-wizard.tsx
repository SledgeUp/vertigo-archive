"use client";
import { useState, type ReactNode } from "react";
import {
  practiceRoundInput,
  type GroupDetail,
  type PracticeTerms,
} from "@vertigo/consumer-contracts";

type Question = PracticeTerms["questions"][number];
const blank = (): Question => ({
  title: "",
  yesCriteria: "",
  noCriteria: "",
  source: "",
});
const templates: Question[] = [
  {
    title: "Will the home team score 180 or more?",
    yesCriteria: "The official innings score is at least 180.",
    noCriteria: "The completed official innings score is below 180.",
    source: "Official match scorecard",
  },
  {
    title: "Will the home side win?",
    yesCriteria: "The official full-time result records a home win.",
    noCriteria: "The official full-time result records a draw or away win.",
    source: "Official competition result",
  },
  {
    title: "Will both sides score?",
    yesCriteria: "Both teams score at least one goal during regulation time.",
    noCriteria: "At least one team finishes regulation time without scoring.",
    source: "Official full-time scorecard",
  },
  {
    title: "Will there be at least three goals?",
    yesCriteria: "At least three goals in regulation time.",
    noCriteria: "Fewer than three goals in regulation time.",
    source: "Official full-time scorecard",
  },
];
const localTime = (hours: number) => {
  const now = new Date(Date.now() + hours * 3600000);
  return new Date(now.getTime() - now.getTimezoneOffset() * 60000)
    .toISOString()
    .slice(0, 16);
};
export function PracticeField({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  return (
    <label className="field">
      <span>{label}</span>
      {children}
    </label>
  );
}
export function PracticeWizard({
  group,
  busy,
  onPublish,
  previous,
}: {
  group: GroupDetail;
  busy: boolean;
  onPublish: (terms: PracticeTerms) => Promise<void>;
  previous?: PracticeTerms;
}) {
  const [step, setStep] = useState(0),
    [error, setError] = useState("");
  const [kind, setKind] = useState<PracticeTerms["kind"]>(
    previous?.kind ?? "pool",
  );
  const [title, setTitle] = useState(
      previous ? previous.title.slice(0, 110) + " · Next" : "",
    ),
    [category, setCategory] = useState(previous?.category ?? "Cricket"),
    [visibility, setVisibility] = useState<PracticeTerms["visibility"]>(
      group.visibility === "public"
        ? (previous?.visibility ?? "members")
        : "members",
    ),
    [room, setRoom] = useState(previous?.roomId ?? "");
  const [questions, setQuestions] = useState<Question[]>(
    previous?.questions ?? [blank()],
  );
  const [close, setClose] = useState(() => localTime(24)),
    [determination, setDetermination] = useState(() => localTime(48));
  const [format, setFormat] = useState<PracticeTerms["format"]>(
      previous?.format ?? "individual",
    ),
    [funding, setFunding] = useState<PracticeTerms["funding"]>(
      previous?.funding ?? "participant",
    ),
    [minimum, setMinimum] = useState(previous?.minimum ?? 2);
  const [resolver, setResolver] = useState<PracticeTerms["resolver"]>("source"),
    [primary, setPrimary] = useState(""),
    [backup, setBackup] = useState(""),
    [reviewer, setReviewer] = useState("");
  const [objection, setObjection] = useState(previous?.objectionHours ?? 24),
    [review, setReview] = useState(previous?.reviewHours ?? 48),
    [share, setShare] = useState(false);
  const [preview, setPreview] = useState<PracticeTerms | null>(null);
  function changeKind(value: PracticeTerms["kind"]) {
    if (value === kind) return;
    setKind(value);
    setQuestions(
      value === "pool"
        ? [blank()]
        : [templates[1]!, templates[2]!, templates[3]!],
    );
    setFunding("participant");
    setFormat("individual");
    setMinimum((current) =>
      Math.min(value === "pool" ? 8 : 4, Math.max(2, current)),
    );
    setCategory(value === "pool" ? "Cricket" : "Football");
  }
  function updateQuestion(i: number, field: keyof Question, v: string) {
    setQuestions((current) =>
      current.map((q, index) => (index === i ? { ...q, [field]: v } : q)),
    );
  }
  function advance() {
    setError("");
    if (step === 0 && !title.trim()) {
      setError("Give your round a name.");
      return;
    }
    if (
      step === 1 &&
      questions.some((q) => Object.values(q).some((v) => v.trim().length < 3))
    ) {
      setError(
        "Every question needs a title, both outcome criteria and a source.",
      );
      return;
    }
    if (step === 2) {
      try {
        const t = practiceRoundInput.parse({
          title,
          kind,
          category,
          visibility,
          roomId: room || null,
          questions,
          closeAt: new Date(close).toISOString(),
          determinationAt: new Date(determination).toISOString(),
          minimum,
          funding,
          format,
          feeBps: 0,
          resolver,
          resolverId: resolver === "member" ? primary || null : null,
          backupId: resolver === "member" ? backup || null : null,
          reviewerId: reviewer || null,
          objectionHours: objection,
          reviewHours: review,
          voidPolicy: "refund",
          shareConsent: share,
        });
        if (Date.parse(t.closeAt) <= Date.now())
          throw new Error("Choose a future entry close time.");
        setPreview(t);
      } catch (e) {
        setError(
          e instanceof Error
            ? "issues" in e
              ? ((e as { issues: { message: string }[] }).issues[0]?.message ??
                "Check the terms.")
              : e.message
            : "Check the terms.",
        );
        return;
      }
    }
    setStep((s) => s + 1);
  }
  const options = (
    value: string,
    change: (v: string) => void,
    placeholder: string,
  ) => (
    <select value={value} onChange={(e) => change(e.target.value)}>
      <option value="">{placeholder}</option>
      {group.members.map((m) => (
        <option key={m.userId} value={m.userId}>
          {m.displayName}
        </option>
      ))}
    </select>
  );
  return (
    <div className="practice-wizard">
      <div className="practice-steps" aria-label="Creation steps">
        {["Format", "Questions", "Rules", "Review"].map((s, i) => (
          <span
            key={s}
            className={i === step ? "current" : i < step ? "done" : ""}
          >
            {s}
          </span>
        ))}
      </div>
      {error && (
        <p className="sheet-error" role="alert">
          {error}
        </p>
      )}
      {step === 0 && (
        <>
          <div className="practice-choice-grid">
            {(["pool", "competition"] as const).map((k) => (
              <button
                type="button"
                className={"practice-choice " + (kind === k ? "active" : "")}
                key={k}
                onClick={() => changeKind(k)}
              >
                <b>{k === "pool" ? "Prediction pool" : "Competition"}</b>
                <small>
                  {k === "pool"
                    ? "One Yes/No question, variable pooled returns."
                    : "Common questions, points and a funded prize example."}
                </small>
              </button>
            ))}
          </div>
          <PracticeField label="Round name">
            <input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Saturday matchday"
              maxLength={120}
            />
          </PracticeField>
          <PracticeField label="Category">
            <input
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              list="practice-categories"
              maxLength={60}
            />
            <datalist id="practice-categories">
              <option value="Cricket" />
              <option value="Football" />
              <option value="Culture" />
              <option value="Technology" />
              <option value="Other" />
            </datalist>
          </PracticeField>
          <PracticeField label="Access">
            <select
              value={visibility}
              onChange={(e) =>
                setVisibility(e.target.value as PracticeTerms["visibility"])
              }
            >
              <option value="members">Group members</option>
              {group.visibility === "public" && (
                <option value="open">Discoverable in public group</option>
              )}
            </select>
          </PracticeField>
          <PracticeField label="Room (optional)">
            <select value={room} onChange={(e) => setRoom(e.target.value)}>
              <option value="">Group-wide round</option>
              {group.rooms.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                </option>
              ))}
            </select>
          </PracticeField>
        </>
      )}
      {step === 1 && (
        <>
          <p className="muted">
            {kind === "competition"
              ? "Every entrant receives the same question list."
              : "Specify exactly what counts as Yes and No."}
          </p>
          {questions.map((q, i) => (
            <section className="practice-block" key={i}>
              <div className="spread">
                <b>
                  {kind === "competition"
                    ? "Question " + (i + 1)
                    : "Binary question"}
                </b>
                {kind === "competition" && questions.length > 2 && (
                  <button
                    className="button small ghost"
                    onClick={() =>
                      setQuestions((v) => v.filter((_, index) => index !== i))
                    }
                  >
                    Remove
                  </button>
                )}
              </div>
              <PracticeField label="Use a template">
                <select
                  value=""
                  onChange={(e) => {
                    if (e.target.value === "") return;
                    const temp = templates[Number(e.target.value)];
                    if (temp)
                      setQuestions((v) =>
                        v.map((a, j) => (i === j ? { ...temp } : a)),
                      );
                  }}
                >
                  <option value="">Choose a predefined question</option>
                  {templates.map((t, j) => (
                    <option key={t.title} value={j}>
                      {t.title}
                    </option>
                  ))}
                </select>
              </PracticeField>
              <PracticeField label="Question">
                <textarea
                  value={q.title}
                  onChange={(e) => updateQuestion(i, "title", e.target.value)}
                  maxLength={500}
                />
              </PracticeField>
              <PracticeField label="Yes criteria">
                <textarea
                  value={q.yesCriteria}
                  onChange={(e) =>
                    updateQuestion(i, "yesCriteria", e.target.value)
                  }
                  maxLength={500}
                />
              </PracticeField>
              <PracticeField label="No criteria">
                <textarea
                  value={q.noCriteria}
                  onChange={(e) =>
                    updateQuestion(i, "noCriteria", e.target.value)
                  }
                  maxLength={500}
                />
              </PracticeField>
              <PracticeField label="Official source or evidence reference">
                <input
                  value={q.source}
                  onChange={(e) => updateQuestion(i, "source", e.target.value)}
                  maxLength={500}
                />
              </PracticeField>
            </section>
          ))}
          {kind === "competition" && questions.length < 8 && (
            <button
              className="button"
              onClick={() => setQuestions((q) => [...q, blank()])}
            >
              ＋ Add question
            </button>
          )}
        </>
      )}
      {step === 2 && (
        <>
          <div className="practice-choice-grid">
            <PracticeField label="Entries close (local time)">
              <input
                type="datetime-local"
                value={close}
                onChange={(e) => setClose(e.target.value)}
              />
            </PracticeField>
            <PracticeField label="Result due (local time)">
              <input
                type="datetime-local"
                value={determination}
                onChange={(e) => setDetermination(e.target.value)}
              />
            </PracticeField>
          </div>
          <p className="small muted">
            Your browser timezone:{" "}
            {Intl.DateTimeFormat().resolvedOptions().timeZone}. Times are stored
            in UTC.
          </p>
          <PracticeField label="Funding">
            <select
              value={funding}
              onChange={(e) =>
                setFunding(e.target.value as PracticeTerms["funding"])
              }
            >
              <option value="participant">
                {kind === "pool"
                  ? "Participant-funded pool"
                  : "100 sample credits per entry"}
              </option>
              {kind === "competition" && (
                <option value="sponsor">
                  100 sample credits sponsor prize · free entry
                </option>
              )}
            </select>
          </PracticeField>
          {kind === "competition" && (
            <PracticeField label="Entry format">
              <select
                value={format}
                onChange={(e) =>
                  setFormat(e.target.value as PracticeTerms["format"])
                }
              >
                <option value="individual">Individual</option>
                <option value="team">Team · up to two in this example</option>
              </select>
            </PracticeField>
          )}
          <PracticeField label="Minimum accepted entries">
            <input
              type="number"
              min={kind === "pool" ? 2 : 1}
              max={kind === "pool" ? 8 : 4}
              value={minimum}
              onChange={(e) => setMinimum(Number(e.target.value))}
            />
          </PracticeField>
          <div className="callout">
            <p>
              Example fee: 0%.{" "}
              {kind === "pool"
                ? "If participation is too low, one side is empty or the result is void, confirmed examples are refunded."
                : "One point per correct non-void answer. Highest score wins, ties split the fixture prize and void or insufficient entry returns accepted contributions."}
            </p>
          </div>
          <PracticeField label="Resolution method">
            <select
              value={resolver}
              onChange={(e) => {
                setResolver(e.target.value as PracticeTerms["resolver"]);
                setPrimary("");
                setBackup("");
              }}
            >
              <option value="source">
                Practice official source simulation
              </option>
              <option value="member">Independent group members</option>
            </select>
          </PracticeField>
          {resolver === "member" && (
            <>
              <PracticeField label="Primary resolver">
                {options(primary, setPrimary, "Choose primary")}
              </PracticeField>
              <PracticeField label="Backup resolver">
                {options(backup, setBackup, "Choose backup")}
              </PracticeField>
            </>
          )}
          <PracticeField label="Independent reviewer">
            {options(
              reviewer,
              setReviewer,
              resolver === "source"
                ? "Simulated reviewer (practice only)"
                : "Choose reviewer",
            )}
          </PracticeField>
          <p className="muted small">
            Named primary, backup and reviewer must be distinct active members.
            They cannot enter the round.
          </p>
          <div className="practice-choice-grid">
            <PracticeField label="Objection window (hours)">
              <input
                type="number"
                min="1"
                max="72"
                value={objection}
                onChange={(e) => setObjection(Number(e.target.value))}
              />
            </PracticeField>
            <PracticeField label="Review window (hours)">
              <input
                type="number"
                min="1"
                max="72"
                value={review}
                onChange={(e) => setReview(Number(e.target.value))}
              />
            </PracticeField>
          </div>
          <label className="practice-check">
            <input
              type="checkbox"
              checked={share}
              onChange={(e) => setShare(e.target.checked)}
            />{" "}
            Allow a members-only round preview link
          </label>
        </>
      )}
      {step === 3 && preview && (
        <>
          <h3>{preview.title}</h3>
          <p className="muted">
            {preview.kind === "pool" ? "Prediction pool" : "Competition"} ·{" "}
            {preview.category} · {preview.visibility}
          </p>
          <PracticeRules terms={preview} group={group} />
          <div className="callout">
            <p>
              Published terms are immutable. This creates an explicitly labeled
              practice round and no financial commitment.
            </p>
          </div>
        </>
      )}
      <div className="practice-toolbar">
        <button
          className="button ghost"
          disabled={step === 0 || busy}
          onClick={() => {
            setStep((s) => s - 1);
            setError("");
          }}
        >
          Back
        </button>
        {step < 3 ? (
          <button className="button primary" onClick={advance}>
            {step === 2 ? "Review terms" : "Continue"}
          </button>
        ) : (
          <button
            className="button primary"
            disabled={busy || !preview}
            onClick={() => preview && void onPublish(preview)}
          >
            Publish practice round
          </button>
        )}
      </div>
    </div>
  );
}
export function PracticeRules({
  terms: t,
  group,
}: {
  terms: PracticeTerms;
  group: GroupDetail;
}) {
  const person = (id: string | null) =>
    group.members.find((m) => m.userId === id)?.displayName ??
    "Assigned member";
  return (
    <div className="practice-rules">
      {t.questions.map((q, i) => (
        <div className="practice-block" key={i}>
          <b>{q.title}</b>
          <p>
            <strong>Yes:</strong> {q.yesCriteria}
          </p>
          <p>
            <strong>No:</strong> {q.noCriteria}
          </p>
          <small>Source: {q.source}</small>
        </div>
      ))}
      <dl className="practice-metrics">
        <div>
          <dt>Entries close</dt>
          <dd>{new Date(t.closeAt).toLocaleString()}</dd>
        </div>
        <div>
          <dt>Determination</dt>
          <dd>{new Date(t.determinationAt).toLocaleString()}</dd>
        </div>
        <div>
          <dt>Minimum entries</dt>
          <dd>{t.minimum}</dd>
        </div>
        <div>
          <dt>Fee</dt>
          <dd>0%</dd>
        </div>
        <div>
          <dt>Funding</dt>
          <dd>
            {t.funding === "sponsor"
              ? "100 sample sponsor credits"
              : t.kind === "competition"
                ? "100 sample credits / entry"
                : "Participant-funded"}
          </dd>
        </div>
        <div>
          <dt>Objection / review</dt>
          <dd>
            {t.objectionHours}h / {t.reviewHours}h
          </dd>
        </div>
      </dl>
      <p>
        {t.resolver === "source"
          ? "Official source simulation"
          : `Primary: ${person(t.resolverId)} · Backup: ${person(t.backupId)}`}{" "}
        · Reviewer:{" "}
        {t.reviewerId ? person(t.reviewerId) : "Simulated independent reviewer"}
        .
      </p>
      <p className="muted small">
        {t.kind === "pool"
          ? "Variable returns on actual pooled participation. Void, one-sided or insufficient participation triggers a refund."
          : "Highest score wins, ties share the prize. Void questions earn no points, and a fully void or insufficient round refunds entry contributions."}
      </p>
    </div>
  );
}
