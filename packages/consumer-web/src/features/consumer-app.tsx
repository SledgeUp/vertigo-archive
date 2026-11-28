"use client";
import {
  createContext,
  useContext,
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import {
  request,
  ConsumerError,
  type Catalog,
  type CatalogItem,
  type Group,
  type GroupDetail,
  type Profile,
  type WalletLink,
  type Draft,
} from "@vertigo/consumer-contracts";
import { authConfigured, browserAuth } from "../lib/auth-browser";
import {
  PracticeExplore,
  PracticeGroup,
  PracticePredictions,
  PracticePreferences,
} from "./practice";
import { ParlayPanel, ParlayPredictions } from "./parlay";
import {
  discoverWallets,
  linkFundingWallet,
  loginWallet,
  mobileConfigured,
  mobileWallet,
  disconnectMobile,
  type WalletChoice,
  type Provider,
} from "../lib/wallet";

type Tab = "Explore" | "Groups" | "Predictions" | "Activity" | "Account";
type MiniDraft = { id: string; name: string; revision: number };
type Invite = {
  id: string;
  expiresAt: string;
  maxUses: number;
  uses: number;
  revoked: boolean;
};
type Inbox = {
  id: string;
  message: string;
  createdAt: string;
  readAt: string | null;
};
const post = <T,>(path: string, data: unknown = {}) =>
  request<T>(path, { method: "POST", body: JSON.stringify(data) });
const patch = <T,>(path: string, data: unknown) =>
  request<T>(path, { method: "PATCH", body: JSON.stringify(data) });
const errText = (e: unknown) =>
  e instanceof Error ? e.message : "Something went wrong.";
const formData = (e: FormEvent<HTMLFormElement>) => {
  e.preventDefault();
  return new FormData(e.currentTarget);
};
const str = (f: FormData, k: string) => String(f.get(k) ?? "");
const initials = (s: string) =>
  s
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((x) => x[0]?.toUpperCase())
    .join("") || "V";
const date = (s: string) =>
  new Date(s).toLocaleDateString(undefined, { month: "short", day: "numeric" });
function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="empty">
      <span className="empty-symbol">◌</span>
      <h3>{title}</h3>
      {children && <p>{children}</p>}
    </div>
  );
}
function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="field">
      <span>{label}</span>
      {children}
    </label>
  );
}
const SheetStatus = createContext<{ error?: string; busy?: boolean }>({});
function Sheet({
  title,
  children,
  onClose,
  error,
  busy,
}: {
  title: string;
  children: ReactNode;
  onClose: () => void;
  error?: string;
  busy?: boolean;
}) {
  const status = useContext(SheetStatus);
  error ??= status.error;
  busy ??= status.busy;
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open) dialog.showModal();
    return () => {
      if (dialog?.open) dialog.close();
    };
  }, []);
  return (
    <dialog ref={ref} className="sheet" onCancel={onClose}>
      <div className="sheet-header">
        <h2>{title}</h2>
        <button className="icon" aria-label="Close" onClick={onClose}>
          ×
        </button>
      </div>
      {error && (
        <p className="sheet-error" role="alert">
          {error}
        </p>
      )}
      {busy && (
        <p className="muted small" role="status">
          Working…
        </p>
      )}
      {children}
    </dialog>
  );
}
const categories = ["All", "Cricket", "Football", "Culture", "Technology"];
export function ConsumerApp({ practiceEnabled }: { practiceEnabled: boolean }) {
  const [tab, setTab] = useState<Tab>("Explore");
  const [profile, setProfile] = useState<Profile | null>(null),
    [checking, setChecking] = useState(true);
  const [catalog, setCatalog] = useState<Catalog | null>(null),
    [catalogError, setCatalogError] = useState("");
  const [category, setCategory] = useState("All"),
    [query, setQuery] = useState("");
  const [groups, setGroups] = useState<Group[]>([]),
    [groupsError, setGroupsError] = useState("");
  const [group, setGroup] = useState<GroupDetail | null>(null),
    [drafts, setDrafts] = useState<MiniDraft[]>([]),
    [draft, setDraft] = useState<Draft | null>(null);
  const [invites, setInvites] = useState<Invite[]>([]),
    [newInvite, setNewInvite] = useState("");
  const [wallets, setWallets] = useState<WalletLink[]>([]),
    [inbox, setInbox] = useState<Inbox[]>([]);
  const [invite, setInvite] = useState<string | null>(null),
    [inviteName, setInviteName] = useState(""),
    [inviteError, setInviteError] = useState("");
  const [market, setMarket] = useState<CatalogItem | null>(null);
  const [marketGroupId, setMarketGroupId] = useState(""),
    [marketSide, setMarketSide] = useState<"yes" | "no">("yes");
  const [draftLink, setDraftLink] = useState<{
    groupId: string;
    draftId: string;
  } | null>(null);
  const [practiceLink, setPracticeLink] = useState<{
    groupId: string;
    roundId: string;
  } | null>(null);
  const [modal, setModal] = useState<
    "login" | "wallet" | "create-group" | "edit-group" | null
  >(null);
  const [choices, setChoices] = useState<WalletChoice[]>([]);
  const [busy, setBusy] = useState(false),
    [notice, setNotice] = useState<{
      kind: "error" | "success";
      text: string;
    } | null>(null);
  const authEpoch = useRef(0),
    groupEpoch = useRef(0),
    running = useRef(false),
    profileId = useRef<string | null>(null),
    authUserId = useRef<string | null>(null);
  const clearPrivate = useCallback(() => {
    groupEpoch.current++;
    setGroup(null);
    setDraft(null);
    setDrafts([]);
    setInvites([]);
    setNewInvite("");
    setWallets([]);
    setInbox([]);
    setGroups([]);
  }, []);
  const refreshCatalog = useCallback(async () => {
    setCatalogError("");
    try {
      setCatalog(await request<Catalog>("/catalog"));
    } catch (e) {
      setCatalogError(errText(e));
    }
  }, []);
  const refreshGroups = useCallback(async () => {
    const epoch = authEpoch.current;
    setGroupsError("");
    try {
      const g = await request<Group[]>("/groups");
      if (epoch === authEpoch.current) setGroups(g);
    } catch (e) {
      if (epoch === authEpoch.current) setGroupsError(errText(e));
    }
  }, []);
  const refreshIdentity = useCallback(async () => {
    const epoch = ++authEpoch.current;
    setChecking(true);
    try {
      const p = await request<Profile>("/me");
      if (epoch === authEpoch.current) {
        if (profileId.current && profileId.current !== p.id) clearPrivate();
        profileId.current = p.id;
        setProfile(p);
      }
    } catch (e) {
      if (epoch === authEpoch.current) {
        profileId.current = null;
        setProfile(null);
        clearPrivate();
        if (
          !(e instanceof ConsumerError && e.code === "AUTH_REQUIRED") &&
          authConfigured
        )
          setNotice({ kind: "error", text: errText(e) });
      }
    } finally {
      if (epoch === authEpoch.current) setChecking(false);
    }
  }, [clearPrivate]);
  useEffect(() => {
    void refreshCatalog();
    void refreshIdentity();
    const hash = new URLSearchParams(location.hash.slice(1));
    const token = hash.get("invite");
    if (token && /^[A-Za-z0-9_-]{43}$/.test(token)) {
      sessionStorage.setItem("vertigo-invite", token);
      history.replaceState(null, "", location.pathname + location.search);
    }
    setInvite(sessionStorage.getItem("vertigo-invite"));
    const sharedRound = hash.get("practice");
    if (sharedRound && /^[a-f0-9-]{36}\.[a-f0-9-]{36}$/i.test(sharedRound)) {
      sessionStorage.setItem("vertigo-practice-link", sharedRound);
      history.replaceState(null, "", location.pathname + location.search);
    }
    const savedRound = sessionStorage.getItem("vertigo-practice-link");
    if (savedRound) {
      const [groupId, roundId] = savedRound.split(".");
      if (groupId && roundId) setPracticeLink({ groupId, roundId });
    }
    const sharedDraft = hash.get("parlay");
    if (sharedDraft && /^[a-f0-9-]{36}\.[a-f0-9-]{36}$/i.test(sharedDraft)) {
      sessionStorage.setItem("vertigo-parlay-link", sharedDraft);
      history.replaceState(null, "", location.pathname + location.search);
    }
    const savedDraft = sessionStorage.getItem("vertigo-parlay-link");
    if (savedDraft) {
      const [groupId, draftId] = savedDraft.split(".");
      if (groupId && draftId) setDraftLink({ groupId, draftId });
    }
    if (new URLSearchParams(location.search).has("authError")) {
      setNotice({
        kind: "error",
        text: "Sign-in was not completed. Please try again.",
      });
      history.replaceState(null, "", location.pathname);
    }
    if (!authConfigured) return;
    const {
      data: { subscription },
    } = browserAuth().auth.onAuthStateChange((event, session) => {
      if (event === "SIGNED_OUT") {
        authEpoch.current++;
        authUserId.current = null;
        profileId.current = null;
        setProfile(null);
        clearPrivate();
        setChecking(false);
      } else if (event === "INITIAL_SESSION") {
        authUserId.current = session?.user.id ?? null;
      } else if (event === "SIGNED_IN" || event === "USER_UPDATED") {
        const nextId = session?.user.id ?? null;
        if (nextId !== authUserId.current) {
          authUserId.current = nextId;
          authEpoch.current++;
          profileId.current = null;
          setProfile(null);
          clearPrivate();
          setChecking(true);
        }
        if (!profileId.current || event === "USER_UPDATED")
          window.setTimeout(() => void refreshIdentity(), 0);
      }
    });
    return () => subscription.unsubscribe();
  }, [refreshIdentity, refreshCatalog, clearPrivate]);
  useEffect(() => {
    if (!checking) void refreshGroups();
  }, [checking, profile?.id, refreshGroups]);
  useEffect(() => discoverWallets(setChoices), []);
  useEffect(() => {
    if (invite) {
      let alive = true;
      setInviteName("");
      setInviteError("");
      request<{ name: string }>("/invites/" + invite + "/preview")
        .then((r) => {
          if (alive) setInviteName(r.name);
        })
        .catch((e) => {
          if (alive) setInviteError(errText(e));
        });
      return () => {
        alive = false;
      };
    }
  }, [invite]);
  const refreshGroup = useCallback(async (id: string) => {
    const epoch = ++groupEpoch.current;
    const detail = await request<GroupDetail>("/groups/" + id);
    if (epoch !== groupEpoch.current) return;
    setGroup(detail);
    setTab("Groups");
    if (detail.role) {
      const list = await request<MiniDraft[]>("/groups/" + id + "/drafts");
      if (epoch === groupEpoch.current) setDrafts(list);
      if (detail.role === "owner" || detail.role === "host") {
        const links = await request<Invite[]>("/groups/" + id + "/invites");
        if (epoch === groupEpoch.current) setInvites(links);
      } else setInvites([]);
    } else {
      setDrafts([]);
      setInvites([]);
    }
  }, []);
  useEffect(() => {
    if (!checking && profile && practiceLink) {
      sessionStorage.removeItem("vertigo-practice-link");
      void refreshGroup(practiceLink.groupId).catch((e) => {
        setPracticeLink(null);
        setNotice({ kind: "error", text: errText(e) });
      });
    }
  }, [checking, profile?.id, practiceLink, refreshGroup]);
  useEffect(() => {
    if (!checking && profile && draftLink) {
      sessionStorage.removeItem("vertigo-parlay-link");
      const epoch = authEpoch.current;
      const link = draftLink;
      void (async () => {
        try {
          const d = await request<Draft>("/drafts/" + link.draftId);
          if (d.groupId !== link.groupId)
            throw new Error("This slip does not belong to that group.");
          if (epoch !== authEpoch.current) return;
          await refreshGroup(link.groupId);
          if (epoch === authEpoch.current) setDraft(d);
        } catch (e) {
          if (epoch === authEpoch.current)
            setNotice({ kind: "error", text: errText(e) });
        } finally {
          if (epoch === authEpoch.current) setDraftLink(null);
        }
      })();
    }
  }, [checking, profile?.id, draftLink, refreshGroup]);
  const run = async (action: () => Promise<unknown>, success?: string) => {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    setNotice(null);
    try {
      await action();
      if (success) setNotice({ kind: "success", text: success });
    } catch (e) {
      setNotice({ kind: "error", text: errText(e) });
    } finally {
      running.current = false;
      setBusy(false);
    }
  };
  const login = () => {
    setNotice(null);
    setModal("login");
  };
  const openTab = (next: Tab) => {
    setTab(next);
    setMarket(null);
    setModal(null);
    if (next === "Activity" && profile)
      void run(async () => setInbox(await request<Inbox[]>("/inbox")));
    if (next === "Account" && profile)
      void run(async () => setWallets(await request<WalletLink[]>("/wallets")));
    if (next === "Groups") void refreshGroups();
  };
  const walletAction = (provider: Provider) =>
    run(async () => {
      if (modal === "wallet") {
        await linkFundingWallet(provider);
        setWallets(await request<WalletLink[]>("/wallets"));
        setModal(null);
        setNotice({ kind: "success", text: "Wallet ownership verified." });
      } else {
        await loginWallet(provider);
        await refreshIdentity();
        setModal(null);
      }
    });
  const signOut = () =>
    run(async () => {
      const { error } = await browserAuth().auth.signOut({ scope: "local" });
      if (error) throw error;
      await disconnectMobile();
      authEpoch.current++;
      profileId.current = null;
      setProfile(null);
      clearPrivate();
      setTab("Explore");
      setChecking(false);
      await refreshGroups();
    }, "Signed out.");
  const acceptInvite = () =>
    profile
      ? run(async () => {
          if (!invite) return;
          const r = await post<{ id: string }>(
            "/invites/" + invite + "/accept",
          );
          sessionStorage.removeItem("vertigo-invite");
          setInvite(null);
          setInviteName("");
          await refreshGroups();
          await refreshGroup(r.id);
        }, "You've joined the group.")
      : login();
  const canManage = group?.role === "owner" || group?.role === "host";
  const selectGroup = (id: string) =>
    run(async () => {
      setPracticeLink(null);
      setDraftLink(null);
      setDraft(null);
      setNewInvite("");
      await refreshGroup(id);
    });
  const refreshCurrent = async () => {
    if (group) {
      await refreshGroup(group.id);
      await refreshGroups();
    }
  };
  const saveGroup = (e: FormEvent<HTMLFormElement>) => {
    const f = formData(e);
    void run(
      async () => {
        const data = {
          name: str(f, "name"),
          description: str(f, "description"),
          visibility: str(f, "visibility"),
        };
        if (modal === "edit-group" && group) {
          await patch("/groups/" + group.id, {
            ...data,
            version: group.version,
          });
          setModal(null);
          await refreshCurrent();
        } else {
          const result = await post<{ id: string }>("/groups", data);
          setModal(null);
          await refreshGroups();
          await refreshGroup(result.id);
        }
      },
      modal === "edit-group" ? "Group updated." : "Your group is ready.",
    );
  };
  const createDraft = (e: FormEvent<HTMLFormElement>) => {
    const f = formData(e);
    if (!group) return;
    void run(async () => {
      const r = await post<{ id: string }>("/drafts", {
        groupId: group.id,
        name: str(f, "name"),
      });
      await refreshCurrent();
      setDraft(await request<Draft>("/drafts/" + r.id));
    }, "Draft created.");
  };
  const startSingle = () => {
    if (
      !market ||
      !profile ||
      !practiceEnabled ||
      market.status !== "open" ||
      market.provenance !== "fixture"
    )
      return;
    const item = market;
    void run(async () => {
      let gid = marketGroupId;
      if (gid === "personal") {
        gid = (
          await post<{ id: string }>("/groups", {
            name: "Personal predictions",
            description: "My individual prediction slips.",
            visibility: "private",
          })
        ).id;
      }
      if (!gid) throw new Error("Choose a group or your personal workspace.");
      const created = await post<{ id: string }>("/drafts", {
        groupId: gid,
        name: item.title.slice(0, 80),
      });
      const d = await post<Draft>("/drafts/" + created.id + "/revisions", {
        revision: 1,
        picks: [
          {
            sourceId: item.sourceId,
            marketId: item.id,
            criteriaVersion: item.criteriaVersion,
            outcomeId: marketSide,
          },
        ],
      });
      setMarket(null);
      await refreshGroups();
      await refreshGroup(gid);
      setDraft(d);
    }, "Single prediction saved. Review it or invite friends.");
  };
  const editPick = (item: CatalogItem, outcome: "yes" | "no" | null) => {
    if (!draft) return;
    void run(async () => {
      const picks = draft.picks
        .filter((p) => p.marketId !== item.id || p.sourceId !== item.sourceId)
        .map(({ contributorId: _, ...p }) => p);
      if (outcome)
        picks.push({
          marketId: item.id,
          sourceId: item.sourceId,
          criteriaVersion: item.criteriaVersion,
          outcomeId: outcome,
        });
      setDraft(
        await post<Draft>("/drafts/" + draft.id + "/revisions", {
          revision: draft.revision,
          picks,
        }),
      );
      await refreshCurrent();
    }, "Draft saved.");
  };

  return (
    <SheetStatus.Provider
      value={{
        error: notice?.kind === "error" ? notice.text : undefined,
        busy,
      }}
    >
      <div className="app">
        <aside className="sidebar">
          <a className="brand" href="/" aria-label="Vertigo home">
            <span className="brand-symbol">V</span>vertigo<span>.</span>
          </a>
          <p className="eyebrow side-label">Workspace</p>
          <nav aria-label="Main navigation">
            {(["Explore", "Groups", "Predictions", "Activity"] as Tab[]).map(
              (item, i) => (
                <button
                  key={item}
                  className={"nav-button " + (tab === item ? "nav-active" : "")}
                  aria-current={tab === item ? "page" : undefined}
                  onClick={() => openTab(item)}
                >
                  <span aria-hidden>{["◉", "◫", "◇", "◴"][i]}</span>
                  {item === "Predictions" ? "My predictions" : item}
                </button>
              ),
            )}
          </nav>
          <button
            className="button primary side-create"
            onClick={() => (profile ? setModal("create-group") : login())}
          >
            ＋ Create group
          </button>
          <div className="sidebar-bottom">
            <span className="small muted">
              A prediction market for friends.
            </span>
            <button
              className={
                "nav-button " + (tab === "Account" ? "nav-active" : "")
              }
              onClick={() => (profile ? openTab("Account") : login())}
            >
              <span className="avatar mini">
                {profile ? initials(profile.displayName) : "○"}
              </span>
              {profile ? profile.displayName : "Sign in"}
            </button>
          </div>
        </aside>
        <main className="main">
          <header className="topbar">
            <div className="mobile-brand">
              <b>
                vertigo<span>.</span>
              </b>
            </div>
            <div className="breadcrumb">
              Vertigo <span>/</span>{" "}
              {tab === "Predictions" ? "My predictions" : tab}
            </div>
            <div className="top-actions">
              {checking ? (
                <span className="muted small">Loading account…</span>
              ) : profile ? (
                <button
                  className="account-button"
                  onClick={() => openTab("Account")}
                >
                  <span className="avatar mini">
                    {initials(profile.displayName)}
                  </span>
                  <span>{profile.displayName}</span>
                </button>
              ) : (
                <button className="button primary" onClick={login}>
                  Sign in
                </button>
              )}
            </div>
          </header>
          <div className="content">
            {invite && (
              <section className="callout invite-banner">
                <div>
                  <b>
                    {inviteName
                      ? "You're invited to " + inviteName
                      : "Group invitation"}
                  </b>
                  <p>
                    {inviteError ||
                      (inviteName
                        ? "Join the group to see its rooms and predictions."
                        : "Checking the invitation…")}
                  </p>
                </div>
                <div className="actions">
                  <button
                    className="button primary"
                    disabled={busy || !inviteName}
                    onClick={acceptInvite}
                  >
                    {profile ? "Accept invite" : "Sign in to join"}
                  </button>
                  <button
                    className="button ghost"
                    onClick={() => {
                      sessionStorage.removeItem("vertigo-invite");
                      setInvite(null);
                      setInviteName("");
                      setInviteError("");
                    }}
                  >
                    Dismiss
                  </button>
                </div>
              </section>
            )}
            {tab === "Explore" && (
              <>
                <section className="hero">
                  <div className="hero-art" aria-hidden />
                  <span className="eyebrow">Predict together</span>
                  <h1>
                    Big calls.
                    <br />
                    Better company.
                  </h1>
                  <p>
                    Pick a side, challenge your friends and create your own
                    prediction group.
                  </p>
                  <button
                    className="button primary"
                    onClick={() =>
                      profile ? setModal("create-group") : login()
                    }
                  >
                    Start a group <span>↗</span>
                  </button>
                </section>
                <section className="section-head">
                  <div>
                    <h2>Explore predictions</h2>
                    <p>Find an idea for your next group round.</p>
                  </div>
                  <span className="badge">
                    {catalog?.provenance === "live"
                      ? "Market catalog"
                      : "Sample catalog"}
                  </span>
                </section>
                <div className="filter-row">
                  <div className="chips" role="group" aria-label="Categories">
                    {[
                      ...new Set([
                        ...categories,
                        ...(catalog?.items.map((i) => i.category) ?? []),
                      ]),
                    ].map((c) => (
                      <button
                        className={"chip " + (category === c ? "selected" : "")}
                        key={c}
                        onClick={() => setCategory(c)}
                      >
                        {c}
                      </button>
                    ))}
                  </div>
                  <input
                    className="search"
                    placeholder="Search markets"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    aria-label="Search markets"
                  />
                </div>
                {catalogError ? (
                  <div className="callout">
                    <p>{catalogError}</p>
                    <button
                      className="button"
                      onClick={() => void refreshCatalog()}
                    >
                      Retry
                    </button>
                  </div>
                ) : !catalog ? (
                  <p className="muted">Loading markets…</p>
                ) : (
                  <>
                    <div className="catalog-meta">
                      <span>
                        {catalog.provenance === "fixture"
                          ? "Illustrative questions · no live trading"
                          : catalog.freshness === "stale"
                            ? "Source data is stale · read only"
                            : "Source data · read only"}
                      </span>
                      <span>
                        {catalog.provenance === "fixture"
                          ? "Fixture dated "
                          : "Updated "}
                        {date(catalog.asOf)}
                      </span>
                    </div>
                    <div className="market-grid">
                      {catalog.items
                        .filter(
                          (m) =>
                            (category === "All" || m.category === category) &&
                            m.title.toLowerCase().includes(query.toLowerCase()),
                        )
                        .map((m, i) => (
                          <button
                            key={m.sourceId + ":" + m.id}
                            className="market-card"
                            onClick={() => {
                              setMarket(m);
                              setMarketGroupId("");
                              setMarketSide("yes");
                            }}
                          >
                            <div className="spread">
                              <span className={"market-mark mark-" + (i % 4)}>
                                {m.category.slice(0, 2).toUpperCase()}
                              </span>
                              <span className="badge subtle">
                                {m.provenance === "fixture"
                                  ? "Sample"
                                  : m.sourceLabel}
                              </span>
                            </div>
                            <p className="eyebrow">{m.category}</p>
                            <h3>{m.title}</h3>
                            <div className="market-footer">
                              <span>
                                {m.status === "closed"
                                  ? m.provenance === "fixture"
                                    ? "Closed example"
                                    : "Closed"
                                  : "Closes " + date(m.closeAt)}
                              </span>
                              <span className="accent">Details →</span>
                            </div>
                          </button>
                        ))}
                    </div>
                    {!catalog.items.some(
                      (m) =>
                        (category === "All" || category === m.category) &&
                        m.title.toLowerCase().includes(query.toLowerCase()),
                    ) && (
                      <Empty title="No matching predictions">
                        Try another search or category.
                      </Empty>
                    )}
                  </>
                )}
                {practiceEnabled && (
                  <PracticeExplore
                    key={profile?.id ?? "guest"}
                    profile={profile}
                    category={category}
                    query={query}
                    onOpen={(groupId, roundId) => {
                      setPracticeLink({ groupId, roundId });
                      if (!profile) {
                        sessionStorage.setItem(
                          "vertigo-practice-link",
                          groupId + "." + roundId,
                        );
                        login();
                      }
                    }}
                  />
                )}
              </>
            )}
            {tab === "Groups" && (
              <>
                <div className="page-head">
                  <div>
                    <p className="eyebrow">Your community</p>
                    <h1>Groups</h1>
                    <p>Spaces to make predictions with friends.</p>
                  </div>
                  <button
                    className="button primary"
                    onClick={() =>
                      profile ? setModal("create-group") : login()
                    }
                  >
                    ＋ Create group
                  </button>
                </div>
                {groupsError && (
                  <div className="callout">
                    <p>{groupsError}</p>
                    <button
                      className="button"
                      onClick={() => void refreshGroups()}
                    >
                      Retry
                    </button>
                  </div>
                )}
                <div className="group-layout">
                  <section className="group-list">
                    <h3>Discover &amp; joined</h3>
                    {groups.length ? (
                      groups.map((g) => (
                        <button
                          className={
                            "group-item " +
                            (group?.id === g.id ? "current" : "")
                          }
                          key={g.id}
                          disabled={busy}
                          onClick={() => selectGroup(g.id)}
                        >
                          <span className="avatar">{initials(g.name)}</span>
                          <span>
                            <b>{g.name}</b>
                            <small>
                              {g.visibility === "private"
                                ? "Invite-only"
                                : "Public"}{" "}
                              · {g.role ?? "Discover"}
                            </small>
                          </span>
                          <span>›</span>
                        </button>
                      ))
                    ) : (
                      <Empty title="No groups yet">
                        Create one, or join with an invitation.
                      </Empty>
                    )}
                  </section>
                  <section className="group-panel">
                    {!group ? (
                      <Empty title="Choose a group">
                        Your rooms, teams and shared drafts will appear here.
                      </Empty>
                    ) : (
                      <>
                        <div className="group-heading">
                          <span className="avatar large">
                            {initials(group.name)}
                          </span>
                          <div>
                            <span className="badge">
                              {group.visibility === "private"
                                ? "Invite-only"
                                : "Open group"}
                            </span>
                            <h2>{group.name}</h2>
                            <p>
                              {group.description ||
                                "A space for your predictions."}
                            </p>
                          </div>
                          {canManage && (
                            <button
                              className="button ghost"
                              onClick={() => setModal("edit-group")}
                            >
                              Edit
                            </button>
                          )}
                        </div>
                        {!group.role ? (
                          <>
                            <div className="callout">
                              <p>
                                Join this public group to see member details and
                                participate.
                              </p>
                              <button
                                className="button primary"
                                disabled={busy}
                                onClick={() =>
                                  profile
                                    ? void run(async () => {
                                        await post(
                                          "/groups/" + group.id + "/join",
                                        );
                                        await refreshCurrent();
                                      }, "Group joined.")
                                    : login()
                                }
                              >
                                Join group
                              </button>
                            </div>
                            {profile && practiceEnabled && (
                              <PracticeGroup
                                key={profile.id + ":" + group.id}
                                group={group}
                                profile={profile}
                              />
                            )}
                          </>
                        ) : (
                          <>
                            <div className="stats">
                              <div>
                                <strong>{group.members.length}</strong>
                                <span>Members</span>
                              </div>
                              <div>
                                <strong>{group.rooms.length}</strong>
                                <span>Rooms</span>
                              </div>
                              <div>
                                <strong>{group.teams.length}</strong>
                                <span>Teams</span>
                              </div>
                            </div>
                            {profile && practiceEnabled && (
                              <PracticeGroup
                                key={profile.id + ":" + group.id}
                                group={group}
                                profile={profile}
                                initialRoundId={
                                  practiceLink?.groupId === group.id
                                    ? practiceLink.roundId
                                    : undefined
                                }
                              />
                            )}
                            <div className="subsection">
                              <div className="spread">
                                <h3>Rooms</h3>
                                <span className="muted small">
                                  Rounds &amp; conversations
                                </span>
                              </div>
                              {group.rooms.map((room) => (
                                <div key={room.id}>
                                  <div className="list-row">
                                    <div>
                                      <b>{room.name}</b>
                                      <p>
                                        {room.description || "Prediction room"}
                                      </p>
                                    </div>
                                    <span className="badge">Room</span>
                                  </div>
                                  {canManage && (
                                    <details className="small">
                                      <summary>Edit room</summary>
                                      <form
                                        className="inline-form"
                                        onSubmit={(e) => {
                                          const f = formData(e);
                                          void run(async () => {
                                            await patch("/rooms/" + room.id, {
                                              name: str(f, "name"),
                                              description: str(
                                                f,
                                                "description",
                                              ),
                                              version: room.version,
                                            });
                                            await refreshCurrent();
                                          }, "Room updated.");
                                        }}
                                      >
                                        <input
                                          name="name"
                                          aria-label="Edit room name"
                                          defaultValue={room.name}
                                          required
                                        />
                                        <input
                                          name="description"
                                          aria-label="Edit room description"
                                          defaultValue={room.description}
                                        />
                                        <button
                                          className="button small"
                                          disabled={busy}
                                        >
                                          Save
                                        </button>
                                      </form>
                                    </details>
                                  )}
                                </div>
                              ))}
                              {!group.rooms.length && (
                                <p className="muted">
                                  Start with a matchday or weekend round.
                                </p>
                              )}
                              {canManage && (
                                <form
                                  className="inline-form"
                                  onSubmit={(e) => {
                                    const f = formData(e);
                                    void run(async () => {
                                      await post(
                                        "/groups/" + group.id + "/rooms",
                                        {
                                          name: str(f, "name"),
                                          description: str(f, "description"),
                                        },
                                      );
                                      await refreshCurrent();
                                    }, "Room created.");
                                  }}
                                >
                                  <input
                                    name="name"
                                    aria-label="Room name"
                                    placeholder="Room name"
                                    required
                                    maxLength={80}
                                  />
                                  <input
                                    name="description"
                                    aria-label="Room description"
                                    placeholder="Description (optional)"
                                    maxLength={500}
                                  />
                                  <button className="button" disabled={busy}>
                                    Add room
                                  </button>
                                </form>
                              )}
                            </div>
                            <div className="subsection">
                              <h3>Teams</h3>
                              {group.teams.map((t) => (
                                <div key={t.id} className="list-row">
                                  <div>
                                    <b>{t.name}</b>
                                    <p>
                                      {t.userIds
                                        .map(
                                          (id) =>
                                            group.members.find(
                                              (m) => m.userId === id,
                                            )?.displayName ?? "Member",
                                        )
                                        .join(", ") || "No players"}{" "}
                                      · roster v{t.version}
                                    </p>
                                  </div>
                                  <button
                                    className="button small"
                                    disabled={busy}
                                    onClick={() =>
                                      void run(async () => {
                                        await post(
                                          "/teams/" +
                                            t.id +
                                            "/members" +
                                            (t.userIds.includes(profile!.id)
                                              ? "/remove"
                                              : ""),
                                          {
                                            userId: profile!.id,
                                            version: t.version,
                                          },
                                        );
                                        await refreshCurrent();
                                      }, "Roster updated.")
                                    }
                                  >
                                    {t.userIds.includes(profile!.id)
                                      ? "Leave"
                                      : "Join team"}
                                  </button>
                                </div>
                              ))}
                              <form
                                className="inline-form"
                                onSubmit={(e) => {
                                  const f = formData(e);
                                  void run(async () => {
                                    await post(
                                      "/groups/" + group.id + "/teams",
                                      { name: str(f, "name") },
                                    );
                                    await refreshCurrent();
                                  }, "Team created.");
                                }}
                              >
                                <input
                                  name="name"
                                  aria-label="Team name"
                                  required
                                  placeholder="New team name"
                                  maxLength={80}
                                />
                                <button className="button" disabled={busy}>
                                  Create team
                                </button>
                              </form>
                            </div>
                            <div className="subsection">
                              <h3>Collaborative slips</h3>
                              <p className="muted">
                                Build a selection together. These are saved
                                ideas, not financial orders.
                              </p>
                              {drafts.map((d) => (
                                <button
                                  className={
                                    "draft-row " +
                                    (draft?.id === d.id ? "current" : "")
                                  }
                                  key={d.id}
                                  onClick={() =>
                                    void run(async () =>
                                      setDraft(
                                        await request<Draft>("/drafts/" + d.id),
                                      ),
                                    )
                                  }
                                >
                                  <span>{d.name}</span>
                                  <span>Revision {d.revision} ›</span>
                                </button>
                              ))}
                              <form
                                className="inline-form"
                                onSubmit={createDraft}
                              >
                                <input
                                  name="name"
                                  aria-label="Draft name"
                                  required
                                  placeholder="New shared slip"
                                  maxLength={80}
                                />
                                <button className="button" disabled={busy}>
                                  Create slip
                                </button>
                              </form>
                              {draft && practiceEnabled && profile && (
                                <ParlayPanel
                                  key={profile.id + ":" + draft.id}
                                  draft={draft}
                                  group={group}
                                  profile={profile}
                                  catalog={catalog}
                                  onDraft={(d) => {
                                    setDraft(d);
                                    setDrafts((old) =>
                                      old.map((x) =>
                                        x.id === d.id
                                          ? {
                                              id: d.id,
                                              name: d.name,
                                              revision: d.revision,
                                            }
                                          : x,
                                      ),
                                    );
                                  }}
                                  onClose={() => setDraft(null)}
                                />
                              )}
                              {draft && !practiceEnabled && (
                                <div className="draft-panel">
                                  <div className="spread">
                                    <h3>{draft.name}</h3>
                                    <span className="badge">
                                      v{draft.revision}
                                    </span>
                                    <button
                                      className="icon"
                                      aria-label="Close draft"
                                      onClick={() => setDraft(null)}
                                    >
                                      ×
                                    </button>
                                  </div>
                                  <p className="muted small">
                                    Only the draft owner can add collaborators.
                                    Everyone edits their own selections.
                                  </p>
                                  {draft.ownerId === profile?.id && (
                                    <>
                                      <form
                                        className="inline-form"
                                        onSubmit={(e) => {
                                          const f = formData(e);
                                          void run(async () => {
                                            await post(
                                              "/drafts/" +
                                                draft.id +
                                                "/collaborators",
                                              { userId: str(f, "userId") },
                                            );
                                            setDraft(
                                              await request<Draft>(
                                                "/drafts/" + draft.id,
                                              ),
                                            );
                                          }, "Collaborator added.");
                                        }}
                                      >
                                        <select
                                          name="userId"
                                          aria-label="Add collaborator"
                                          required
                                        >
                                          <option value="">Group member</option>
                                          {group.members
                                            .filter(
                                              (m) =>
                                                m.userId !== profile?.id &&
                                                !draft.collaboratorIds.includes(
                                                  m.userId,
                                                ),
                                            )
                                            .map((m) => (
                                              <option
                                                key={m.userId}
                                                value={m.userId}
                                              >
                                                {m.displayName}
                                              </option>
                                            ))}
                                        </select>
                                        <button
                                          className="button"
                                          disabled={busy}
                                        >
                                          Invite to draft
                                        </button>
                                      </form>
                                      {draft.collaboratorIds.map((userId) => (
                                        <div className="list-row" key={userId}>
                                          <span>
                                            {group.members.find(
                                              (m) => m.userId === userId,
                                            )?.displayName ?? "Collaborator"}
                                          </span>
                                          <button
                                            className="button small ghost"
                                            disabled={busy}
                                            onClick={() =>
                                              void run(async () => {
                                                await post(
                                                  "/drafts/" +
                                                    draft.id +
                                                    "/collaborators/remove",
                                                  { userId },
                                                );
                                                setDraft(
                                                  await request<Draft>(
                                                    "/drafts/" + draft.id,
                                                  ),
                                                );
                                              }, "Collaborator removed.")
                                            }
                                          >
                                            Remove access
                                          </button>
                                        </div>
                                      ))}
                                    </>
                                  )}
                                  {catalog?.items.map((item) => {
                                    const p = draft.picks.find(
                                      (x) =>
                                        x.marketId === item.id &&
                                        x.sourceId === item.sourceId,
                                    );
                                    const other =
                                      !!p && p.contributorId !== profile?.id;
                                    const removeAllowed =
                                      p &&
                                      (!other ||
                                        (draft.ownerId === profile?.id &&
                                          !draft.collaboratorIds.includes(
                                            p.contributorId,
                                          )));
                                    return (
                                      <div className="pick-row" key={item.id}>
                                        <div>
                                          <b>{item.title}</b>
                                          {p && (
                                            <small>
                                              {group.members.find(
                                                (m) =>
                                                  m.userId === p.contributorId,
                                              )?.displayName ??
                                                "Contributor"}{" "}
                                              · {p.outcomeId.toUpperCase()}
                                            </small>
                                          )}
                                        </div>
                                        <div className="actions">
                                          <button
                                            aria-pressed={
                                              p?.outcomeId === "yes"
                                            }
                                            className={
                                              "chip " +
                                              (p?.outcomeId === "yes"
                                                ? "selected"
                                                : "")
                                            }
                                            disabled={busy || other}
                                            onClick={() =>
                                              editPick(item, "yes")
                                            }
                                          >
                                            Yes
                                          </button>
                                          <button
                                            aria-pressed={p?.outcomeId === "no"}
                                            className={
                                              "chip " +
                                              (p?.outcomeId === "no"
                                                ? "selected"
                                                : "")
                                            }
                                            disabled={busy || other}
                                            onClick={() => editPick(item, "no")}
                                          >
                                            No
                                          </button>
                                          {removeAllowed && (
                                            <button
                                              className="icon"
                                              aria-label="Remove pick"
                                              disabled={busy}
                                              onClick={() =>
                                                editPick(item, null)
                                              }
                                            >
                                              ×
                                            </button>
                                          )}
                                        </div>
                                      </div>
                                    );
                                  })}
                                  <div className="callout muted small">
                                    {draft.picks.length} selections · Execution
                                    is not connected. Your changes do not commit
                                    funds.
                                  </div>
                                </div>
                              )}
                            </div>
                            <div className="subsection">
                              <h3>Members</h3>
                              {group.members.map((m) => (
                                <div className="list-row" key={m.userId}>
                                  <div className="row">
                                    <span className="avatar mini">
                                      {initials(m.displayName)}
                                    </span>
                                    <div>
                                      <b>{m.displayName}</b>
                                      <p>{m.role}</p>
                                    </div>
                                  </div>
                                  <div className="actions">
                                    {group.role === "owner" &&
                                      m.role !== "owner" && (
                                        <button
                                          className="button small"
                                          disabled={busy}
                                          onClick={() =>
                                            void run(async () => {
                                              await post(
                                                "/groups/" +
                                                  group.id +
                                                  "/members/" +
                                                  m.userId +
                                                  "/role",
                                                {
                                                  role:
                                                    m.role === "host"
                                                      ? "member"
                                                      : "host",
                                                },
                                              );
                                              await refreshCurrent();
                                            }, "Role updated.")
                                          }
                                        >
                                          {m.role === "host"
                                            ? "Make member"
                                            : "Make host"}
                                        </button>
                                      )}
                                    {canManage &&
                                      m.role !== "owner" &&
                                      (group.role === "owner" ||
                                        m.role === "member") && (
                                        <button
                                          className="button ghost small"
                                          disabled={busy}
                                          onClick={() => {
                                            if (
                                              window.confirm(
                                                "Remove this member from the group?",
                                              )
                                            )
                                              void run(async () => {
                                                await post(
                                                  "/groups/" +
                                                    group.id +
                                                    "/members/" +
                                                    m.userId +
                                                    "/remove",
                                                );
                                                if (m.userId === profile?.id) {
                                                  setGroup(null);
                                                  setDraft(null);
                                                  await refreshGroups();
                                                } else await refreshCurrent();
                                              }, "Member removed.");
                                          }}
                                        >
                                          Remove
                                        </button>
                                      )}
                                  </div>
                                </div>
                              ))}
                            </div>
                            {canManage && (
                              <div className="subsection">
                                <h3>Invite friends</h3>
                                <p className="muted">
                                  Create a link with a limited number of uses
                                  and an expiry.
                                </p>
                                <form
                                  className="inline-form"
                                  onSubmit={(e) => {
                                    const f = formData(e);
                                    void run(async () => {
                                      const r = await post<{ token: string }>(
                                        "/groups/" + group.id + "/invites",
                                        {
                                          hours: Number(f.get("hours")),
                                          maxUses: Number(f.get("uses")),
                                        },
                                      );
                                      setNewInvite(
                                        location.origin + "/#invite=" + r.token,
                                      );
                                      await refreshCurrent();
                                    }, "Invite created.");
                                  }}
                                >
                                  <select
                                    name="hours"
                                    aria-label="Invite expiration"
                                  >
                                    <option value="24">24 hours</option>
                                    <option value="72">3 days</option>
                                    <option value="168">7 days</option>
                                  </select>
                                  <input
                                    name="uses"
                                    type="number"
                                    min="1"
                                    max="50"
                                    defaultValue="5"
                                    aria-label="Maximum invite uses"
                                  />
                                  <button
                                    className="button primary"
                                    disabled={busy}
                                  >
                                    Generate invite
                                  </button>
                                </form>
                                {newInvite && (
                                  <div className="invite-link">
                                    <input
                                      readOnly
                                      value={newInvite}
                                      aria-label="Invitation link"
                                      onFocus={(e) => e.target.select()}
                                    />
                                    <button
                                      className="button"
                                      onClick={() =>
                                        void run(async () => {
                                          await navigator.clipboard.writeText(
                                            newInvite,
                                          );
                                        }, "Link copied.")
                                      }
                                    >
                                      Copy
                                    </button>
                                  </div>
                                )}
                                {invites.map((i) => (
                                  <div key={i.id} className="list-row">
                                    <div>
                                      <b>
                                        {i.revoked
                                          ? "Revoked invitation"
                                          : "Invitation"}
                                      </b>
                                      <p>
                                        {i.uses}/{i.maxUses} used · expires{" "}
                                        {date(i.expiresAt)}
                                      </p>
                                    </div>
                                    {!i.revoked && (
                                      <button
                                        className="button ghost small"
                                        disabled={busy}
                                        onClick={() =>
                                          void run(async () => {
                                            await post(
                                              "/invites/" + i.id + "/revoke",
                                            );
                                            setNewInvite("");
                                            await refreshCurrent();
                                          }, "Invite revoked.")
                                        }
                                      >
                                        Revoke
                                      </button>
                                    )}
                                  </div>
                                ))}
                              </div>
                            )}
                          </>
                        )}
                      </>
                    )}
                  </section>
                </div>
              </>
            )}
            {tab === "Predictions" && (
              <>
                <div className="page-head">
                  <div>
                    <p className="eyebrow">Your predictions</p>
                    <h1>My predictions</h1>
                    <p>
                      Track your entries, results and positions in one place.
                    </p>
                  </div>
                </div>
                {profile && practiceEnabled ? (
                  <>
                    <ParlayPredictions
                      key={"parlay:" + profile.id}
                      profile={profile}
                      groups={groups}
                    />
                    <PracticePredictions
                      key={profile.id}
                      profile={profile}
                      groups={groups}
                      onGroups={() => openTab("Groups")}
                    />
                  </>
                ) : (
                  <div className="panel">
                    <Empty
                      title={
                        profile
                          ? "No positions connected yet"
                          : "Sign in to see your predictions"
                      }
                    >
                      {profile
                        ? "The financial and market execution modules are not connected to this foundation build."
                        : "Your receipts are private to your account."}
                    </Empty>
                    <div className="center">
                      {!profile ? (
                        <button className="button primary" onClick={login}>
                          Sign in
                        </button>
                      ) : (
                        <button
                          className="button"
                          onClick={() => openTab("Groups")}
                        >
                          Explore your groups
                        </button>
                      )}
                    </div>
                  </div>
                )}
              </>
            )}
            {tab === "Activity" && (
              <>
                <div className="page-head">
                  <div>
                    <h1>Activity</h1>
                    <p>Updates from your groups and predictions.</p>
                  </div>
                  {profile && (
                    <button
                      className="button"
                      disabled={busy}
                      onClick={() =>
                        void run(async () =>
                          setInbox(await request<Inbox[]>("/inbox")),
                        )
                      }
                    >
                      Refresh
                    </button>
                  )}
                </div>
                {profile && practiceEnabled && (
                  <PracticePreferences key={profile.id} profile={profile} />
                )}
                <section className="panel">
                  {!profile ? (
                    <Empty title="Sign in to see your activity" />
                  ) : !inbox.length ? (
                    <Empty title="You're all caught up">
                      New authorized updates will appear here.
                    </Empty>
                  ) : (
                    inbox.map((i) => (
                      <div className="list-row" key={i.id}>
                        <div>
                          <b>{i.message}</b>
                          <p>{new Date(i.createdAt).toLocaleString()}</p>
                        </div>
                        {!i.readAt && (
                          <button
                            className="button small"
                            onClick={() =>
                              void run(async () => {
                                await post("/inbox/" + i.id + "/read");
                                setInbox(await request<Inbox[]>("/inbox"));
                              })
                            }
                          >
                            Mark read
                          </button>
                        )}
                      </div>
                    ))
                  )}
                </section>
              </>
            )}
            {tab === "Account" && (
              <>
                <div className="page-head">
                  <div>
                    <h1>Account</h1>
                    <p>Your identity and linked wallets.</p>
                  </div>
                  {profile && (
                    <button
                      className="button ghost"
                      disabled={busy}
                      onClick={signOut}
                    >
                      Sign out
                    </button>
                  )}
                </div>
                {!profile ? (
                  <div className="panel">
                    <Empty title="Sign in to manage your account" />
                    <button className="button primary" onClick={login}>
                      Sign in
                    </button>
                  </div>
                ) : (
                  <div className="account-grid">
                    <section className="panel">
                      <h2>Profile</h2>
                      <form
                        onSubmit={(e) => {
                          const f = formData(e);
                          void run(
                            async () =>
                              setProfile(
                                await patch<Profile>("/me", {
                                  displayName: str(f, "name"),
                                }),
                              ),
                            "Profile updated.",
                          );
                        }}
                      >
                        <Field label="Display name">
                          <input
                            name="name"
                            defaultValue={profile.displayName}
                            required
                            minLength={2}
                            maxLength={80}
                          />
                        </Field>
                        <button className="button primary" disabled={busy}>
                          Save profile
                        </button>
                      </form>
                    </section>
                    <section className="panel">
                      <h2>Funding wallets</h2>
                      <p className="muted">
                        Link a wallet only when you're ready to use crypto. This
                        proves ownership; it does not authorize spending.
                      </p>
                      {wallets.map((w) => (
                        <div className="list-row" key={w.id}>
                          <div className="wallet-address">
                            <b>
                              {w.address.slice(0, 8)}…{w.address.slice(-6)}
                            </b>
                            <p>Base Sepolia · ownership verified</p>
                          </div>
                          <button
                            className="button small"
                            disabled={busy}
                            onClick={() =>
                              void run(async () => {
                                await post("/wallets/" + w.id + "/revoke");
                                setWallets(
                                  await request<WalletLink[]>("/wallets"),
                                );
                              }, "Wallet unlinked.")
                            }
                          >
                            Unlink
                          </button>
                        </div>
                      ))}
                      <button
                        className="button primary"
                        onClick={() => setModal("wallet")}
                      >
                        Link a wallet
                      </button>
                    </section>
                  </div>
                )}
              </>
            )}
          </div>
          <footer>Vertigo · Predict with friends</footer>
        </main>
        {(modal === "login" || modal === "wallet") && (
          <Sheet
            title={
              modal === "login" ? "Welcome to Vertigo" : "Link a funding wallet"
            }
            onClose={() => setModal(null)}
          >
            <p className="muted">
              {modal === "login"
                ? "Join with Google or your preferred wallet."
                : "Choose a wallet and sign a non-spending ownership message on Base Sepolia."}
            </p>
            {!authConfigured && (
              <p className="callout">
                Sign-in configuration is required before connecting.
              </p>
            )}
            {modal === "login" && (
              <button
                className="button login-button"
                disabled={!authConfigured || busy}
                onClick={() =>
                  void run(async () => {
                    const { error } = await browserAuth().auth.signInWithOAuth({
                      provider: "google",
                      options: {
                        redirectTo: location.origin + "/auth/callback",
                      },
                    });
                    if (error) throw error;
                  })
                }
              >
                <span className="google-mark">G</span> Continue with Google{" "}
                <span>→</span>
              </button>
            )}
            <div className="divider">Choose a wallet</div>
            {choices.map((w) => (
              <button
                className="button login-button"
                key={w.id}
                disabled={!authConfigured || busy}
                onClick={() => walletAction(w.provider)}
              >
                <span>◈</span>
                {w.name}
                <span>→</span>
              </button>
            ))}
            {!choices.length && (
              <p className="muted small">No browser wallets detected.</p>
            )}
            <button
              className="button login-button"
              disabled={!mobileConfigured || !authConfigured || busy}
              onClick={() =>
                void run(async () => {
                  const provider = await mobileWallet();
                  if (modal === "wallet") {
                    await linkFundingWallet(provider);
                    setWallets(await request<WalletLink[]>("/wallets"));
                  } else {
                    await loginWallet(provider);
                    await refreshIdentity();
                  }
                  setModal(null);
                })
              }
            >
              Connect mobile wallet <span>↗</span>
            </button>
            {!mobileConfigured && (
              <p className="small muted">
                Mobile connector needs its project ID.
              </p>
            )}
          </Sheet>
        )}
        {(modal === "create-group" || modal === "edit-group") && (
          <Sheet
            title={modal === "edit-group" ? "Edit group" : "Create a group"}
            onClose={() => setModal(null)}
          >
            <p className="muted">
              Make a space for friends, matches and shared predictions.
            </p>
            <form onSubmit={saveGroup}>
              <Field label="Group name">
                <input
                  required
                  name="name"
                  placeholder="e.g. The Weekend XI"
                  minLength={2}
                  maxLength={80}
                  defaultValue={modal === "edit-group" ? group?.name : ""}
                />
              </Field>
              <Field label="Description">
                <textarea
                  name="description"
                  placeholder="What brings everyone together?"
                  maxLength={500}
                  defaultValue={
                    modal === "edit-group" ? group?.description : ""
                  }
                />
              </Field>
              <Field label="Visibility">
                <select
                  required
                  name="visibility"
                  defaultValue={
                    modal === "edit-group" ? group?.visibility : "private"
                  }
                  disabled={modal === "edit-group" && group?.role !== "owner"}
                >
                  <option value="private">Invite-only</option>
                  <option value="public">Public · discoverable</option>
                </select>
                {modal === "edit-group" && group?.role !== "owner" && (
                  <input
                    type="hidden"
                    name="visibility"
                    value={group?.visibility}
                  />
                )}
              </Field>
              <p className="muted small">
                Creating a group does not create a wallet or require funds.
              </p>
              <button className="button primary wide" disabled={busy}>
                {busy
                  ? "Saving…"
                  : modal === "edit-group"
                    ? "Save changes"
                    : "Create group"}
              </button>
            </form>
          </Sheet>
        )}
        {market && (
          <Sheet title={market.title} onClose={() => setMarket(null)}>
            <span className="badge">
              {market.category} · {market.sourceLabel}
            </span>
            <p>{market.description}</p>
            {market.sourceUrl && (
              <a
                href={market.sourceUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="button"
              >
                View original market ↗
              </a>
            )}
            <div className="callout">
              {market.provenance === "fixture"
                ? "This is a fixture, not a live source or executable quote."
                : "Market terms are shown for discovery. Execution is not connected."}
            </div>
            <p className="muted">
              {market.provenance === "fixture"
                ? "Start an individual slip or combine this selection with others."
                : "Create a group to start collecting your predictions."}
            </p>
            {market.provenance === "fixture" &&
              market.status === "open" &&
              practiceEnabled &&
              profile && (
                <>
                  <div className="actions">
                    <button
                      className={
                        "chip " + (marketSide === "yes" ? "selected" : "")
                      }
                      aria-pressed={marketSide === "yes"}
                      onClick={() => setMarketSide("yes")}
                    >
                      Yes
                    </button>
                    <button
                      className={
                        "chip " + (marketSide === "no" ? "selected" : "")
                      }
                      aria-pressed={marketSide === "no"}
                      onClick={() => setMarketSide("no")}
                    >
                      No
                    </button>
                  </div>
                  <Field label="Save to group">
                    <select
                      value={marketGroupId}
                      onChange={(e) => setMarketGroupId(e.target.value)}
                    >
                      <option value="">Choose workspace</option>
                      {groups
                        .filter((g) => g.role)
                        .map((g) => (
                          <option key={g.id} value={g.id}>
                            {g.name}
                          </option>
                        ))}
                      <option value="personal">
                        Create private personal workspace
                      </option>
                    </select>
                  </Field>
                  <button
                    className="button primary wide"
                    disabled={busy || !marketGroupId}
                    onClick={startSingle}
                  >
                    Build single prediction
                  </button>
                </>
              )}
            <button
              className="button primary wide"
              onClick={() => {
                setMarket(null);
                profile ? openTab("Groups") : login();
              }}
            >
              Find a group
            </button>
          </Sheet>
        )}
        {notice && !(modal && notice.kind === "error") && (
          <div
            className={"toast " + notice.kind}
            role={notice.kind === "error" ? "alert" : "status"}
          >
            <span>{notice.kind === "error" ? "!" : "✓"}</span>
            <div>{notice.text}</div>
            <button
              className="icon"
              aria-label="Dismiss notification"
              onClick={() => setNotice(null)}
            >
              ×
            </button>
          </div>
        )}
        {busy && (
          <div className="busy" role="status">
            Working…
          </div>
        )}
      </div>
    </SheetStatus.Provider>
  );
}
