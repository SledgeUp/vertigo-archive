"use client";
import { useEffect, useState, useRef } from "react";
import {
  request,
  type GroupDetail,
  type Profile,
  type PracticeRound,
  type PracticeRoundSummary,
  type PracticeTerms,
  type PracticeReceipt,
} from "@vertigo/consumer-contracts";
import { PracticeWizard } from "./practice-wizard";
import {
  PracticeRoundDetail,
  practicePost,
  statusLabel,
  signed,
} from "./practice-round";
const errorText = (e: unknown) =>
  e instanceof Error ? e.message : "Couldn't load practice data.";

export function PracticeExplore({
  profile,
  category,
  query,
  onOpen,
}: {
  profile: Profile | null;
  category: string;
  query: string;
  onOpen: (groupId: string, roundId: string) => void;
}) {
  const [rows, setRows] = useState<PracticeRoundSummary[]>([]),
    [loading, setLoading] = useState(true),
    [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    setLoading(true);
    setError("");
    request<PracticeRoundSummary[]>("/practice/discover")
      .then((r) => {
        if (active) setRows(r);
      })
      .catch((e) => {
        if (active) {
          setRows([]);
          setError(errorText(e));
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [profile?.id]);
  const shown = rows.filter(
    (r) =>
      (category === "All" || category === r.category) &&
      r.title.toLowerCase().includes(query.toLowerCase()),
  );
  return (
    <section className="practice-section">
      <div className="section-head">
        <div>
          <h2>Community rounds</h2>
          <p>
            Published pools and competitions in your groups or public discovery.
          </p>
        </div>
        <span className="badge">Practice</span>
      </div>
      {loading ? (
        <p className="muted">Loading community rounds…</p>
      ) : error ? (
        <p className="muted small">{error}</p>
      ) : !shown.length ? (
        <p className="muted small">No matching rounds yet.</p>
      ) : (
        <div className="practice-round-list">
          {shown.map((r) => (
            <button
              key={r.id}
              className="practice-round-card"
              onClick={() => onOpen(r.groupId, r.id)}
            >
              <div>
                <span className="eyebrow">
                  {r.kind === "pool" ? "Pool" : "Competition"} · {r.category}
                </span>
                <h3>{r.title}</h3>
                <small>{new Date(r.closeAt).toLocaleString()}</small>
              </div>
              <span className="badge">{statusLabel(r.status)}</span>
            </button>
          ))}
        </div>
      )}
    </section>
  );
}

export function PracticeGroup({
  group,
  profile,
  initialRoundId,
}: {
  group: GroupDetail;
  profile: Profile;
  initialRoundId?: string;
}) {
  const [rounds, setRounds] = useState<PracticeRoundSummary[]>([]),
    [selected, setSelected] = useState<PracticeRound | null>(null);
  const [creating, setCreating] = useState(false),
    [loading, setLoading] = useState(true),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const [previous, setPrevious] = useState<PracticeTerms | undefined>();
  const requestEpoch = useRef(0);
  const publishing = useRef(false);
  const listPath = "/practice/groups/" + group.id + "/rounds";
  const canCreate = group.role === "owner" || group.role === "host";
  const refresh = async () => {
    const epoch = ++requestEpoch.current;
    setLoading(true);
    setError("");
    try {
      const list = await request<PracticeRoundSummary[]>(listPath);
      if (epoch === requestEpoch.current) setRounds(list);
    } catch (e) {
      if (epoch === requestEpoch.current) {
        setRounds([]);
        setError(errorText(e));
      }
    } finally {
      if (epoch === requestEpoch.current) setLoading(false);
    }
  };
  const choose = async (id: string) => {
    setBusy(true);
    setError("");
    try {
      const r = await request<PracticeRound>("/practice/rounds/" + id);
      if (r.groupId !== group.id) throw new Error("Round is in another group.");
      setSelected(r);
      setCreating(false);
    } catch (e) {
      setSelected(null);
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  useEffect(() => {
    void refresh();
    return () => {
      requestEpoch.current++;
    };
  }, [group.id, group.role]);
  useEffect(() => {
    if (initialRoundId && group.role) void choose(initialRoundId);
  }, [group.id, initialRoundId, group.role]);
  const publish = async (terms: PracticeTerms) => {
    if (publishing.current) return;
    publishing.current = true;
    setBusy(true);
    setError("");
    try {
      const r = await practicePost<PracticeRound>(listPath, terms);
      setSelected(r);
      setCreating(false);
      setRounds((old) => [r, ...old]);
    } catch (e) {
      setError(errorText(e));
    } finally {
      publishing.current = false;
      setBusy(false);
    }
  };
  const update = (r: PracticeRound) => {
    setSelected(r);
    setRounds((list) => list.map((old) => (old.id === r.id ? r : old)));
  };
  return (
    <section className="subsection practice-section">
      <div className="spread">
        <div>
          <h3>Prediction rounds</h3>
          <p className="small muted">
            Pools and competitions · practice workspace
          </p>
        </div>
        <div className="actions">
          {canCreate && (
            <button
              className="button primary small"
              onClick={() => {
                setCreating(true);
                setPrevious(undefined);
                setSelected(null);
                setError("");
              }}
            >
              ＋ Create round
            </button>
          )}
          <button
            className="button small ghost"
            disabled={loading}
            onClick={() => void refresh()}
          >
            Refresh
          </button>
        </div>
      </div>
      {error && (
        <p className="sheet-error" role="alert">
          {error}
        </p>
      )}
      {creating ? (
        <div className="practice-created">
          <div className="spread">
            <h3>Create prediction round</h3>
            <button
              className="button small ghost"
              onClick={() => setCreating(false)}
            >
              Cancel
            </button>
          </div>
          <PracticeWizard
            group={group}
            busy={busy}
            onPublish={publish}
            previous={previous}
          />
        </div>
      ) : selected ? (
        <PracticeRoundDetail
          key={selected.id}
          round={selected}
          group={group}
          profile={profile}
          onUpdate={update}
          onNextRound={
            canCreate
              ? () => {
                  setPrevious(selected.terms);
                  setSelected(null);
                  setCreating(true);
                }
              : undefined
          }
          onClose={() => {
            setSelected(null);
            void refresh();
          }}
        />
      ) : loading ? (
        <p className="muted">Loading rounds…</p>
      ) : rounds.length ? (
        <div className="practice-round-list">
          {rounds.map((r) => (
            <button
              key={r.id}
              className="practice-round-card"
              onClick={() => void choose(r.id)}
              disabled={busy || !group.role}
            >
              <div>
                <span className="eyebrow">
                  {r.category} · {r.kind === "pool" ? "Pool" : "Competition"}
                </span>
                <h3>{r.title}</h3>
                <small>Closes {new Date(r.closeAt).toLocaleString()}</small>
              </div>
              <span className="badge">{statusLabel(r.status)}</span>
            </button>
          ))}
        </div>
      ) : (
        <div className="empty">
          <span className="empty-symbol">◌</span>
          <h3>No rounds yet</h3>
          <p>
            {canCreate
              ? "Create a pool or competition for your friends to try."
              : "A group host can publish a prediction round."}
          </p>
        </div>
      )}
    </section>
  );
}
export function PracticePredictions({
  profile,
  groups,
  onGroups,
}: {
  profile: Profile;
  groups: { id: string; name: string }[];
  onGroups: () => void;
}) {
  const [rows, setRows] = useState<PracticeReceipt[]>([]),
    [loading, setLoading] = useState(true),
    [error, setError] = useState("");
  const [filter, setFilter] = useState("all"),
    [kind, setKind] = useState("all");
  const epoch = useRef(0);
  const refresh = async () => {
    const current = ++epoch.current;
    setLoading(true);
    setError("");
    try {
      const data = await request<PracticeReceipt[]>("/practice/receipts");
      if (current === epoch.current) setRows(data);
    } catch (e) {
      if (current === epoch.current) {
        setRows([]);
        setError(errorText(e));
      }
    } finally {
      if (current === epoch.current) setLoading(false);
    }
  };
  useEffect(() => {
    void refresh();
    return () => {
      epoch.current++;
    };
  }, [profile.id]);
  const options = [...new Set(rows.map((r) => r.groupId))].map((id) => ({
    id,
    name:
      groups.find((g) => g.id === id)?.name ??
      "Former group · " + id.slice(0, 6),
  }));
  const shown = rows.filter(
    (r) =>
      (filter === "all" || filter === r.groupId) &&
      (kind === "all" || kind === r.kind),
  );
  const locked = rows
    .filter((r) => ["confirmed", "locked", "final"].includes(r.status))
    .reduce((n, r) => n + r.stake, 0);
  const pending = rows
    .filter((r) => ["draft", "pending"].includes(r.status))
    .reduce((n, r) => n + r.stake, 0);
  return (
    <section className="panel practice-portfolio">
      <div className="spread">
        <div>
          <h2>Practice receipts</h2>
          <p className="small muted">
            Your examples are preserved even if you leave the group.
          </p>
        </div>
        <button
          className="button small"
          disabled={loading}
          onClick={() => void refresh()}
        >
          Refresh
        </button>
      </div>
      <dl className="practice-metrics">
        <div>
          <dt>Locked examples</dt>
          <dd>{locked}</dd>
        </div>
        <div>
          <dt>Pending examples</dt>
          <dd>{pending}</dd>
        </div>
        <div>
          <dt>Available balance</dt>
          <dd>Not connected</dd>
        </div>
      </dl>
      <p className="small muted">
        Sample credits only. Live balances and authoritative economic receipts
        will come from the funding service.
      </p>
      <div className="practice-filter">
        <select
          aria-label="Filter by group"
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
        >
          <option value="all">All groups</option>
          {options.map((g) => (
            <option key={g.id} value={g.id}>
              {g.name}
            </option>
          ))}
        </select>
        <select
          aria-label="Filter by format"
          value={kind}
          onChange={(e) => setKind(e.target.value)}
        >
          <option value="all">All formats</option>
          <option value="pool">Pools</option>
          <option value="competition">Competitions</option>
        </select>
      </div>
      {error ? (
        <p className="sheet-error" role="alert">
          {error}
        </p>
      ) : loading ? (
        <p className="muted">Loading receipts…</p>
      ) : !shown.length ? (
        <div className="empty">
          <h3>No practice receipts</h3>
          <p>Join a round to see its recorded example here.</p>
          <button className="button" onClick={onGroups}>
            Explore groups
          </button>
        </div>
      ) : (
        shown.map((r) => (
          <details className="practice-receipt" key={r.id}>
            <summary>
              <div>
                <span className="eyebrow">
                  {r.kind === "pool" ? "Pool" : "Competition"}
                </span>
                <b>{r.title}</b>
                <small>{new Date(r.createdAt).toLocaleDateString()}</small>
              </div>
              <span className="badge">{statusLabel(r.status)}</span>
            </summary>
            <dl className="practice-metrics">
              <div>
                <dt>Stake / contribution</dt>
                <dd>{r.stake}</dd>
              </div>
              <div>
                <dt>Estimated gross</dt>
                <dd>{r.estimatedGross ?? "—"}</dd>
              </div>
              <div>
                <dt>Result gross</dt>
                <dd>{r.gross ?? "—"}</dd>
              </div>
              <div>
                <dt>Net result</dt>
                <dd>{r.net === null ? "—" : signed(r.net)}</dd>
              </div>
              <div>
                <dt>Fee</dt>
                <dd>{r.fee}</dd>
              </div>
              {r.score !== null && (
                <div>
                  <dt>Score</dt>
                  <dd>{r.score} pts</dd>
                </div>
              )}
            </dl>
            {r.questions.map((q, i) => (
              <div className="practice-pick" key={i}>
                <span>
                  {q.title}
                  <small>Source: {q.source}</small>
                </span>
                <div>
                  <b>{r.answers[i]?.toUpperCase() ?? "Unanswered"}</b>
                  {r.outcome && (
                    <small>Result: {r.outcome[i]?.toUpperCase()}</small>
                  )}
                </div>
              </div>
            ))}
            <p className="small muted">
              Receipt {r.id.slice(0, 8)} · Sample credits
            </p>
          </details>
        ))
      )}
    </section>
  );
}
export function PracticePreferences({ profile }: { profile: Profile }) {
  const [enabled, setEnabled] = useState<boolean | null>(null),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  useEffect(() => {
    let active = true;
    request<{ notifications: boolean }>("/practice/preferences")
      .then((r) => active && setEnabled(r.notifications))
      .catch((e) => active && setError(errorText(e)));
    return () => {
      active = false;
    };
  }, [profile.id]);
  return (
    <div className="callout practice-preferences">
      <div>
        <b>Practice notifications</b>
        <p>Result proposals, objections and final example receipts.</p>
        {error && <small role="alert">{error}</small>}
      </div>
      <button
        className="button small"
        disabled={busy || enabled === null}
        onClick={async () => {
          setBusy(true);
          setError("");
          try {
            const result = await request<{ notifications: boolean }>(
              "/practice/preferences",
              {
                method: "PATCH",
                body: JSON.stringify({ notifications: !enabled }),
              },
            );
            setEnabled(result.notifications);
          } catch (e) {
            setError(errorText(e));
          } finally {
            setBusy(false);
          }
        }}
      >
        {enabled === null ? "Loading…" : enabled ? "Turn off" : "Turn on"}
      </button>
    </div>
  );
}
