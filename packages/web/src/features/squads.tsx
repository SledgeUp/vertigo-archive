"use client";
import { useEffect, useState, type CSSProperties } from "react";
import { normalize, packetToBytes } from "viem/ens";
import {
  decodeEventLog,
  encodeFunctionData,
  erc20Abi,
  isAddress,
  keccak256,
  toBytes,
  parseUnits,
  namehash,
  parseAbi,
  toHex,
  recoverAddress,
  type Address,
} from "viem";
import {
  lopmmEngineAbi,
  squadVoteResolverAbi,
  vertigoFactoryAbi,
  vertigoRegistryAbi,
} from "@vertigo/protocol-client/abi";

const MEMBER_PREVIEW = 9;
// Stable per-address hue, so a member keeps the same avatar color everywhere.
const memberHue = (a: string) => parseInt(a.slice(2, 8), 16) % 360;
const zero = `0x${"00".repeat(32)}` as `0x${string}`;
export function Squads({
  wallet,
  engine,
  market,
  data,
  clients,
  send,
  run,
  busy,
  refresh,
  choose,
}: any) {
  const [createStep, setCreateStep] = useState(0);
  const [allMembers, setAllMembers] = useState(false);
  const [resolutionMode, setResolutionMode] = useState("wallet");
  const [result, setResult] = useState("");
  const [ensName, setEnsName] = useState("");
  const [name, setName] = useState(""),
    [funding, setFunding] = useState("500"),
    [questions, setQuestions] = useState(""),
    [minutes, setMinutes] = useState("60"),
    [link, setLink] = useState(""),
    [invite, setInvite] = useState<any>(null),
    [inviteStatus, setInviteStatus] = useState<any>(null),
    [admin, setAdmin] = useState(false),
    [addresses, setAddresses] = useState(""),
    [nonce, setNonce] = useState(""),
    [hours, setHours] = useState("24"),
    [uses, setUses] = useState("10"),
    [text, setText] = useState(""),
    [eventId, setEventId] = useState("0"),
    [title, setTitle] = useState(""),
    [slip, setSlip] = useState("0:Y"),
    [pending, setPending] = useState<any>(null),
    [joined, setJoined] = useState(false);
  const address = market?.engine as Address | undefined;
  useEffect(() => {
    setLink("");
    setAdmin(false);
    if (!wallet || !address || !data) return;
    let active = true;
    clients()
      .pc.readContract({
        address: data.registry,
        abi: vertigoRegistryAbi,
        functionName: "isAdmin",
        args: [address, wallet],
      })
      .then((v: boolean) => {
        if (active) setAdmin(v);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [wallet, address, data]);
  useEffect(() => {
    if (!wallet) return;
    try {
      setPending(
        JSON.parse(
          localStorage.getItem(
            `vertigo-squad-pending:${wallet.toLowerCase()}`,
          ) || "null",
        ),
      );
    } catch {}
  }, [wallet]);
  useEffect(() => {
    try {
      const p = new URLSearchParams(window.location.search);
      if (!p.has("e")) return;
      const e = p.get("e"),
        s = p.get("s"),
        n = p.get("n") || "",
        x = p.get("x") || "",
        m = p.get("m") || "";
      if (
        !e ||
        !isAddress(e) ||
        !/^0x[0-9a-fA-F]{130}$/.test(s || "") ||
        ![n, x, m].every((v) => /^\d+$/.test(v)) ||
        BigInt(n) >= 2n ** 256n ||
        BigInt(x) >= 2n ** 64n ||
        BigInt(m) >= 2n ** 32n
      )
        throw Error();
      setInvite({
        engine: e,
        nonce: n,
        expiresAt: x,
        maxUses: Number(m),
        signature: s,
      });
    } catch {
      setInviteStatus({
        error: "Invalid invitation. Ask the squad admin for a new link.",
      });
    }
  }, []);
  useEffect(() => {
    if (!invite || !wallet || !data) return;
    let active = true;
    setInviteStatus(null);
    void (async () => {
      const { pc } = clients();
      const i = {
        engine: invite.engine,
        nonce: BigInt(invite.nonce),
        expiresAt: BigInt(invite.expiresAt),
        maxUses: invite.maxUses,
      };
      const registered = data.squads.some(
        (s: any) => s.engine.toLowerCase() === invite.engine.toLowerCase(),
      );
      if (!registered)
        throw Error(
          "This invitation is not for a squad from Vertigo's factory.",
        );
      const digest = await pc.readContract({
        address: data.registry,
        abi: vertigoRegistryAbi,
        functionName: "inviteDigest",
        args: [i],
      });
      const signer = await recoverAddress({
        hash: digest,
        signature: invite.signature,
      });
      const [valid, revoked, used, member] = await Promise.all([
        pc.readContract({
          address: data.registry,
          abi: vertigoRegistryAbi,
          functionName: "isAdmin",
          args: [i.engine, signer],
        }),
        pc.readContract({
          address: data.registry,
          abi: vertigoRegistryAbi,
          functionName: "inviteRevoked",
          args: [i.engine, i.nonce],
        }),
        pc.readContract({
          address: data.registry,
          abi: vertigoRegistryAbi,
          functionName: "inviteUses",
          args: [i.engine, i.nonce],
        }),
        pc.readContract({
          address: data.registry,
          abi: vertigoRegistryAbi,
          functionName: "isMember",
          args: [i.engine, wallet],
        }),
      ]);
      if (
        !valid ||
        revoked ||
        Number(i.expiresAt) <= Date.now() / 1000 ||
        (i.maxUses > 0 && used >= i.maxUses)
      )
        throw Error(
          "Invitation is expired, revoked, exhausted or no longer signed by an admin.",
        );
      if (active) setInviteStatus({ valid: true, member, signer });
    })().catch((e) => {
      if (active) setInviteStatus({ error: e.message });
    });
    return () => {
      active = false;
    };
  }, [invite, wallet, data, joined]);
  async function registry(fn: string, args: any[]) {
    return send({
      to: data.registry,
      data: encodeFunctionData({
        abi: vertigoRegistryAbi,
        functionName: fn as any,
        args: args as any,
      }),
      value: "0",
    });
  }
  async function linkEns(name: string, target: Address) {
    const normalized = normalize(name.trim());
    const { pc } = clients();
    const existing = await pc.getEnsText({
      name: normalized,
      key: "org.vertigo.engine",
      strict: true,
    });
    if (existing && existing.toLowerCase() !== target.toLowerCase())
      throw Error(
        "This ENS name already points to another pool. Use a separate name; the existing record will be preserved.",
      );
    const resolver = await pc.getEnsResolver({ name: normalized });
    if (!resolver || /^0x0{40}$/i.test(resolver))
      throw Error(
        "This ENS name has no resolver. Configure an existing name you control first.",
      );
    for (const [key, value] of [
      ["org.vertigo.chain", "11155111"],
      ["org.vertigo.engine", target],
    ] as const) {
      let tx: any;
      for (const bytesName of [true, false]) {
        const abi = parseAbi([
          bytesName
            ? "function setText(bytes name,string key,string value)"
            : "function setText(bytes32 node,string key,string value)",
        ]);
        const candidate = {
          to: resolver,
          data: encodeFunctionData({
            abi,
            functionName: "setText",
            args: [
              bytesName
                ? toHex(packetToBytes(normalized))
                : namehash(normalized),
              key,
              value,
            ],
          }),
          value: "0",
        };
        try {
          await pc.call({
            account: wallet,
            to: candidate.to,
            data: candidate.data,
          });
          tx = candidate;
          break;
        } catch {}
      }
      if (!tx)
        throw Error(
          "Your wallet cannot update this ENS resolver. Use the name owner or a delegate with the required record permissions.",
        );
      await send(tx);
      if (
        (
          await pc.getEnsText({ name: normalized, key, strict: true })
        )?.toLowerCase() !== value.toLowerCase()
      )
        throw Error(
          "ENS transaction confirmed but read-back has not caught up. Retry ENS linking.",
        );
    }
    const index = await pc.readContract({
      address: data.factory,
      abi: vertigoFactoryAbi,
      functionName: "indexOf",
      args: [target],
    });
    const squad =
      index > 0n
        ? await pc.readContract({
            address: data.factory,
            abi: vertigoFactoryAbi,
            functionName: "squadAt",
            args: [index - 1n],
          })
        : null;
    if (data.voteResolver && squad?.ensNode === namehash(normalized)) {
      await send({
        to: data.voteResolver,
        data: encodeFunctionData({
          abi: squadVoteResolverAbi,
          functionName: "registerEnsName",
          args: [target, toHex(packetToBytes(normalized))],
        }),
        value: "0",
      });
    }
  }
  async function finish(p: any) {
    for (let i = 0; i < p.questions.length; i++) {
      setResult(
        `Publishing question ${i + 1} of ${p.questions.length}. Confirm this step in your wallet.`,
      );
      await registry("setEventText", [p.engine, i, p.questions[i]]);
    }
    setResult("Questions saved. Confirm your squad membership in your wallet.");
    await registry("addMembers", [p.engine, [wallet]]);
    if (p.ensName) {
      setResult(
        "Membership saved. Connect your ENS name with the remaining wallet confirmations.",
      );
      await linkEns(p.ensName, p.engine);
    }
    localStorage.removeItem(`vertigo-squad-pending:${wallet.toLowerCase()}`);
    setPending(null);
    setCreateStep(0);
    await refresh();
    choose(p.engine.toLowerCase());
    setResult(
      "Squad setup confirmed. The new pool is selected; use Trade the selected squad to continue.",
    );
  }
  return (
    <section className="squad-management" aria-label="Squad management">
      <div className="sw-section-head">
        <div>
          <span className="sw-eyebrow">Start here</span>
          <h2>Your people. Your pool.</h2>
        </div>
        <span className="sw-badge">
          {admin ? "Squad admin" : "Squad space"}
        </span>
      </div>
      {result && <p role="status">{result}</p>}
      <p>
        Set up a prediction space for your friends, invite members and share
        your picks.
      </p>
      <button disabled={busy} onClick={() => void run(refresh)}>
        Refresh squads
      </button>
      <div className="sw-squad-list" aria-label="Browse squads">
        {data?.squads.map((s: any) => (
          <button
            className="sw-squad-choice"
            aria-pressed={address?.toLowerCase() === s.engine.toLowerCase()}
            disabled={busy}
            key={s.engine}
            onClick={() =>
              choose(
                s.engine.toLowerCase() ===
                  data.engines
                    .find((e: any) => e.id === "mumbai")
                    ?.address.toLowerCase()
                  ? "mumbai"
                  : s.engine.toLowerCase() ===
                      data.engines
                        .find((e: any) => e.id === "public")
                        ?.address.toLowerCase()
                    ? "public"
                    : s.engine.toLowerCase(),
              )
            }
          >
            <span className="sw-choice-icon" aria-hidden="true">
              {s.name.slice(0, 1).toUpperCase()}
            </span>
            <span>
              {s.name}
              <small>
                {address?.toLowerCase() === s.engine.toLowerCase()
                  ? "Selected squad"
                  : "View squad"}
              </small>
            </span>
          </button>
        ))}
      </div>
      {(invite || inviteStatus?.error) && (
        <article>
          <h3>Squad invitation</h3>
          <p>{invite?.engine}</p>
          <p>
            {inviteStatus?.error ||
              (!wallet
                ? "Connect and sign in to check this invitation."
                : !inviteStatus
                  ? "Checking invitation…"
                  : inviteStatus.member
                    ? "You are already a member."
                    : "Valid admin invitation. Joining needs one wallet transaction.")}
          </p>
          <button
            disabled={busy || !inviteStatus?.valid || inviteStatus?.member}
            onClick={() =>
              void run(async () => {
                await registry("join", [
                  {
                    engine: invite.engine,
                    nonce: BigInt(invite.nonce),
                    expiresAt: BigInt(invite.expiresAt),
                    maxUses: invite.maxUses,
                  },
                  invite.signature,
                ]);
                setJoined(true);
                await refresh();
                choose(invite.engine.toLowerCase());
              })
            }
          >
            Join a squad
          </button>
        </article>
      )}
      <details className="squad-create">
        <summary>
          <span>Create a squad</span>
          <span className="sw-summary-hint">
            A shared space for your group’s predictions
          </span>
        </summary>
        <div className="create-shell">
          <nav className="create-progress" aria-label="Squad creation steps">
            {["Your squad", "Events & rules", "Review & create"].map(
              (title, i) => (
                <button
                  type="button"
                  key={title}
                  disabled={busy || i > createStep}
                  aria-current={i === createStep ? "step" : undefined}
                  onClick={() => setCreateStep(i)}
                >
                  <span>{i + 1}</span>
                  {title}
                </button>
              ),
            )}
          </nav>
          <div className="create-step" hidden={createStep !== 0}>
            <span className="sw-eyebrow">01 / Your squad</span>
            <h3>Start with your circle.</h3>
            <p>
              Choose a name your friends will recognise. You can invite them
              after setup.
            </p>
            <label>
              Squad name
              <input
                placeholder="e.g. The Weekend Club"
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </label>
            <p className="fine">
              Up to 64 bytes. Your squad will have its own events and funding.
            </p>
            <button
              className="primary"
              disabled={
                busy || !name.trim() || toBytes(name.trim()).length > 64
              }
              onClick={() => setCreateStep(1)}
            >
              Continue to events →
            </button>
          </div>
          <div className="create-step" hidden={createStep !== 1}>
            <span className="sw-eyebrow">02 / Events & rules</span>
            <h3>What will you predict?</h3>
            <p>
              Add clear Yes/No questions. Include the source or criteria that
              will settle each answer.
            </p>
            <label>
              Prediction questions · one per line (up to 8)
              <textarea
                rows={5}
                placeholder="Will our team ship a working demo before 6 PM? State how each answer will be checked."
                value={questions}
                onChange={(e) => setQuestions(e.target.value)}
              />
            </label>
            <p className="fine">
              {questions.split("\n").filter((s) => s.trim()).length} of 8
              questions · One question per line
            </p>
            <div className="create-field-grid">
              {" "}
              <label>
                Time until events close · minutes
                <input
                  value={minutes}
                  onChange={(e) => setMinutes(e.target.value)}
                />
              </label>{" "}
              <label>
                Event resolution
                <select
                  value={resolutionMode}
                  disabled={busy}
                  onChange={(e) => setResolutionMode(e.target.value)}
                >
                  <option value="wallet">Creator wallet resolves</option>
                  <option value="vote" disabled={!data?.voteResolver}>
                    Squad voting
                  </option>
                </select>
              </label>
            </div>
            <div
              className="create-presets"
              role="group"
              aria-label="Event duration"
            >
              {(
                [
                  ["60", "1 hour"],
                  ["360", "6 hours"],
                  ["1440", "24 hours"],
                ] as const
              ).map(([value, label]) => (
                <button
                  type="button"
                  key={value}
                  aria-pressed={minutes === value}
                  disabled={busy}
                  onClick={() => setMinutes(value)}
                >
                  {label}
                </button>
              ))}
            </div>
            <p className="create-note">
              {resolutionMode === "vote"
                ? "Squad voting needs at least three eligible members who have traded. Open the vote before events close."
                : "Your wallet will publish the final result. Choose squad voting if your group should review and decide together."}{" "}
              Questions and resolution rules are fixed when created.
            </p>
            <div className="create-navigation">
              <button
                className="secondary"
                disabled={busy}
                onClick={() => setCreateStep(0)}
              >
                Back
              </button>
              <button
                className="primary"
                disabled={
                  busy ||
                  !questions.trim() ||
                  questions.split("\n").filter((s) => s.trim()).length > 8 ||
                  questions.split("\n").some((s) => s.trim().length > 4096) ||
                  !/^\d+$/.test(minutes) ||
                  Number(minutes) < 1 ||
                  Number(minutes) > 525600
                }
                onClick={() => setCreateStep(2)}
              >
                Review setup →
              </button>
            </div>
          </div>
          <div className="create-step" hidden={createStep !== 2}>
            <span className="sw-eyebrow">03 / Review & create</span>
            <h3>Ready for your first prediction.</h3>
            <div className="create-review">
              <div>
                <span>Squad</span>
                <strong>{name}</strong>
              </div>
              <div>
                <span>Events</span>
                <strong>
                  {questions.split("\n").filter((s) => s.trim()).length}
                </strong>
              </div>
              <div>
                <span>Closes after</span>
                <strong>{minutes} minutes</strong>
              </div>
              <div>
                <span>Resolution</span>
                <strong>
                  {resolutionMode === "vote" ? "Squad voting" : "Your wallet"}
                </strong>
              </div>
            </div>
            <label>
              Pool funding (test tokens)
              <input
                value={funding}
                onChange={(e) => setFunding(e.target.value)}
              />
            </label>
            <p className="fine">
              Funds back your squad’s payouts. Pricing depth: 100 · Trading fee:
              0.3%.
            </p>
            <details className="create-optional">
              <summary>
                Connect an ENS name <span>Optional</span>
              </summary>
              <label>
                Existing ENS name you control (optional)
                <input
                  value={ensName}
                  onChange={(e) => setEnsName(e.target.value)}
                />
              </label>
              <p className="fine">
                Use an existing name you control. This step links the name; it
                does not register one.
              </p>
            </details>
            <p className="create-note">
              Your wallet will confirm funding approval, squad creation, each
              question and membership
              {ensName.trim() ? ", plus ENS linking" : ""}. If interrupted, use
              Continue saved squad setup below. Review this setup before
              starting wallet confirmations.
            </p>
            <div className="create-navigation">
              <button
                className="secondary"
                disabled={busy}
                onClick={() => setCreateStep(1)}
              >
                Back
              </button>
            </div>
            <button
              className="primary create-submit"
              disabled={busy || !wallet || !data || !!pending}
              onClick={() =>
                void run(async () => {
                  const q = questions
                    .split("\n")
                    .map((s) => s.trim())
                    .filter(Boolean);
                  if (
                    !name.trim() ||
                    toBytes(name.trim()).length > 64 ||
                    q.length < 1 ||
                    q.length > 8 ||
                    q.some((s) => s.length > 4096) ||
                    !/^\d+(\.\d{1,6})?$/.test(funding) ||
                    parseUnits(funding, 6) <= 0n ||
                    !/^\d+$/.test(minutes) ||
                    Number(minutes) < 1 ||
                    Number(minutes) > 525600
                  )
                    throw Error(
                      "Enter a name, positive funding, 1–8 clear events and a close time from 1 to 525600 minutes.",
                    );
                  const { pc } = clients();
                  if (ensName.trim()) {
                    const existing = await pc.getEnsText({
                      name: normalize(ensName.trim()),
                      key: "org.vertigo.engine",
                      strict: true,
                    });
                    if (existing)
                      throw Error(
                        "That ENS name is already linked. Use a separate existing name you control or leave the field empty.",
                      );
                  }
                  const amount = parseUnits(funding, 6);
                  const balance = await pc.readContract({
                    address: data.collateral,
                    abi: erc20Abi,
                    functionName: "balanceOf",
                    args: [wallet],
                  });
                  if (balance < amount)
                    throw Error(
                      "Not enough test tokens to fund this pool. Mint test funding first.",
                    );
                  await send({
                    to: data.collateral,
                    data: encodeFunctionData({
                      abi: erc20Abi,
                      functionName: "approve",
                      args: [data.factory, amount],
                    }),
                    value: "0",
                  });
                  const h = await send({
                    to: data.factory,
                    data: encodeFunctionData({
                      abi: vertigoFactoryAbi,
                      functionName: "createSquad",
                      args: [
                        {
                          name: name.trim(),
                          ensNode: ensName.trim()
                            ? namehash(normalize(ensName.trim()))
                            : zero,
                          config: {
                            eventCount: 8,
                            liquidityWad: 100n * 10n ** 18n,
                            feeBps: 30,
                            floorWad: 2n * 10n ** 16n,
                          },
                          funding: amount,
                          events: q.map((s, eventId) => ({
                            eventId,
                            criteriaHash: keccak256(toBytes(s)),
                            closesAt: BigInt(
                              Math.floor(Date.now() / 1000) +
                                Number(minutes) * 60,
                            ),
                            resolver:
                              resolutionMode === "vote"
                                ? data.voteResolver
                                : wallet,
                          })),
                        },
                      ],
                    }),
                    value: "0",
                  });
                  const receipt = await pc.getTransactionReceipt({ hash: h });
                  let created: any;
                  for (const log of receipt.logs) {
                    if (
                      log.address.toLowerCase() !== data.factory.toLowerCase()
                    )
                      continue;
                    try {
                      const d = decodeEventLog({
                        abi: vertigoFactoryAbi,
                        data: log.data,
                        topics: log.topics,
                      });
                      if (d.eventName === "SquadCreated") created = d.args;
                    } catch {}
                  }
                  if (!created)
                    throw Error(
                      "Creation confirmed but receipt could not be read. Refresh squads before retrying.",
                    );
                  const p = {
                    engine: created.engine,
                    questions: q,
                    ensName: ensName.trim(),
                  };
                  setPending(p);
                  setName("");
                  setQuestions("");
                  try {
                    localStorage.setItem(
                      `vertigo-squad-pending:${wallet.toLowerCase()}`,
                      JSON.stringify(p),
                    );
                  } catch {}
                  await finish(p);
                  setName("");
                  setQuestions("");
                })
              }
            >
              Create a squad
            </button>
            <button
              disabled={busy || !wallet || !data}
              onClick={() =>
                void run(async () => {
                  if (
                    !/^\d+(\.\d{1,6})?$/.test(funding) ||
                    parseUnits(funding, 6) <= 0n
                  )
                    throw Error("Enter positive funding first.");
                  await send({
                    to: data.collateral,
                    data: encodeFunctionData({
                      abi: [
                        {
                          type: "function",
                          name: "mint",
                          stateMutability: "nonpayable",
                          inputs: [
                            { name: "to", type: "address" },
                            { name: "amount", type: "uint256" },
                          ],
                          outputs: [],
                        },
                      ],
                      functionName: "mint",
                      args: [wallet, parseUnits(funding, 6)],
                    }),
                    value: "0",
                  });
                  await refresh();
                })
              }
            >
              Get test tokens for funding
            </button>
          </div>
        </div>
      </details>
      {pending && (
        <button
          disabled={busy || !wallet || !data}
          onClick={() => void run(() => finish(pending))}
        >
          Continue saved squad setup
        </button>
      )}
      {market && (
        <article className="sw-members">
          <div className="sw-section-head">
            <h3>People in this squad</h3>
            <span className="sw-badge">
              {market.squad.members.length} members
            </span>
          </div>
          {!market.squad.members.length && (
            <p>
              No members yet. An admin can add friends or share an invitation
              below.
            </p>
          )}
          <div className="sw-member-grid">
            {(allMembers
              ? market.squad.members
              : market.squad.members.slice(0, MEMBER_PREVIEW)
            ).map((a: string) => (
              <div className="sw-member" key={a}>
                <span
                  className="sw-member-avatar"
                  aria-hidden="true"
                  style={{ "--hue": memberHue(a) } as CSSProperties}
                >
                  {a.slice(2, 4).toUpperCase()}
                </span>
                <a
                  title={a}
                  href={`https://sepolia.etherscan.io/address/${a}`}
                  target="_blank"
                  rel="noreferrer"
                >
                  {a.slice(0, 6)}…{a.slice(-4)}
                </a>
                {a.toLowerCase() === wallet?.toLowerCase() && (
                  <span className="sw-badge">You</span>
                )}
                {admin && (
                  <button
                    className="sw-member-remove"
                    aria-label={`Remove ${a}`}
                    title="Remove member"
                    disabled={busy}
                    onClick={() =>
                      void run(async () => {
                        await registry("removeMember", [address, a]);
                        await refresh();
                      })
                    }
                  >
                    ×
                  </button>
                )}
              </div>
            ))}
          </div>
          {market.squad.members.length > MEMBER_PREVIEW && (
            <button
              className="sw-member-more"
              onClick={() => setAllMembers((v) => !v)}
            >
              {allMembers
                ? "Show fewer"
                : `Show all ${market.squad.members.length} members`}
            </button>
          )}
          <div className="sw-section-head sw-tools-head">
            <h3>Squad tools</h3>
            <span className="sw-badge">{admin ? "Admin" : "Member"}</span>
          </div>
          {admin && (
            <>
              <details>
                <summary>
                  <span>Events & squad name</span>
                  <small>Resolution mode, new events and the squad name</small>
                </summary>
                <label>
                  Event resolution
                  <select
                    value={resolutionMode}
                    disabled={busy}
                    onChange={(e) => setResolutionMode(e.target.value)}
                  >
                    <option value="wallet">Creator wallet resolves</option>
                    <option value="vote" disabled={!data?.voteResolver}>
                      Squad voting
                    </option>
                  </select>
                </label>
                <p>
                  For squad voting, add at least three gate-bound members and
                  open each event's vote before close. This is done in the
                  voting panel, not automatically during creation.
                </p>
                <label>
                  Existing ENS name to link
                  <input
                    value={ensName}
                    onChange={(e) => setEnsName(e.target.value)}
                  />
                </label>
                <button
                  disabled={busy}
                  onClick={() => void run(() => linkEns(ensName, address!))}
                >
                  Link ENS records and verify
                </button>
                <label>
                  New event criteria
                  <textarea
                    value={text}
                    onChange={(e) => setText(e.target.value)}
                  />
                </label>
                <label>
                  New event closes in minutes
                  <input
                    value={minutes}
                    onChange={(e) => setMinutes(e.target.value)}
                  />
                </label>
                <button
                  disabled={busy}
                  onClick={() =>
                    void run(async () => {
                      const free = Array.from(
                        { length: 8 },
                        (_, id) => id,
                      ).find(
                        (id) => !market.events.some((e: any) => e.id === id),
                      );
                      if (
                        free === undefined ||
                        !text.trim() ||
                        text.length > 4096 ||
                        !/^\d+$/.test(minutes) ||
                        Number(minutes) < 1 ||
                        Number(minutes) > 525600
                      )
                        throw Error(
                          "Choose clear criteria and a valid close time; the squad must have a free event slot.",
                        );
                      await send({
                        to: address,
                        data: encodeFunctionData({
                          abi: lopmmEngineAbi,
                          functionName: "defineEvent",
                          args: [
                            free,
                            keccak256(toBytes(text.trim())),
                            BigInt(
                              Math.floor(Date.now() / 1000) +
                                Number(minutes) * 60,
                            ),
                            resolutionMode === "vote"
                              ? data.voteResolver
                              : wallet,
                          ],
                        }),
                        value: "0",
                      });
                      await registry("setEventText", [
                        address,
                        free,
                        text.trim(),
                      ]);
                      await refresh();
                    })
                  }
                >
                  Define a new event (engine owner)
                </button>
              </details>
              <details>
                <summary>
                  <span>Members & invitations</span>
                  <small>Add friends by address or share an invite link</small>
                </summary>
                <label>
                  Add wallet addresses
                  <textarea
                    value={addresses}
                    onChange={(e) => setAddresses(e.target.value)}
                  />
                </label>
                <button
                  disabled={busy}
                  onClick={() =>
                    void run(async () => {
                      const list = addresses.trim().split(/\s+/);
                      if (!list.length || list.some((a) => !isAddress(a)))
                        throw Error("Enter valid public wallet addresses.");
                      await registry("addMembers", [address, list]);
                      setAddresses("");
                      await refresh();
                    })
                  }
                >
                  Add members
                </button>
                <label>
                  Invite expires in hours
                  <input
                    value={hours}
                    onChange={(e) => setHours(e.target.value)}
                  />
                </label>
                <label>
                  Invite maximum uses (0 means unlimited)
                  <input
                    value={uses}
                    onChange={(e) => setUses(e.target.value)}
                  />
                </label>
                <button
                  disabled={busy}
                  onClick={() =>
                    void run(async () => {
                      if (
                        !/^\d+$/.test(hours) ||
                        Number(hours) < 1 ||
                        Number(hours) > 8760 ||
                        !/^\d+$/.test(uses) ||
                        BigInt(uses) >= 2n ** 32n
                      )
                        throw Error(
                          "Choose 1–8760 hours and a valid use limit.",
                        );
                      const { wc } = clients();
                      if (
                        (await wc.getChainId()) !== 11155111 ||
                        (await wc.getAddresses())[0]?.toLowerCase() !==
                          wallet.toLowerCase()
                      )
                        throw Error("Connect the signed-in wallet on Sepolia.");
                      const i = {
                        engine: address!,
                        nonce: BigInt(
                          keccak256(crypto.getRandomValues(new Uint8Array(32))),
                        ),
                        expiresAt: BigInt(
                          Math.floor(Date.now() / 1000) + Number(hours) * 3600,
                        ),
                        maxUses: Number(uses),
                      };
                      const signature = await wc.signTypedData({
                        account: wallet,
                        domain: {
                          name: "VertigoRegistry",
                          version: "1",
                          chainId: 11155111,
                          verifyingContract: data.registry,
                        },
                        types: {
                          Invite: [
                            { name: "engine", type: "address" },
                            { name: "nonce", type: "uint256" },
                            { name: "expiresAt", type: "uint64" },
                            { name: "maxUses", type: "uint32" },
                          ],
                        },
                        primaryType: "Invite",
                        message: i,
                      });
                      setNonce(i.nonce.toString());
                      setLink(
                        `${window.location.origin}/join?${new URLSearchParams({ e: i.engine, n: i.nonce.toString(), x: i.expiresAt.toString(), m: String(i.maxUses), s: signature })}`,
                      );
                    })
                  }
                >
                  Create invitation
                </button>
                {link && (
                  <p>
                    <a href={link}>{link}</a>
                  </p>
                )}
                <label>
                  Invite nonce to revoke
                  <input
                    value={nonce}
                    onChange={(e) => setNonce(e.target.value)}
                  />
                </label>
                <button
                  disabled={busy}
                  onClick={() =>
                    void run(async () => {
                      if (!/^\d+$/.test(nonce) || BigInt(nonce) >= 2n ** 256n)
                        throw Error("Enter a valid invite nonce.");
                      await registry("revokeInvite", [address, BigInt(nonce)]);
                      setLink("");
                    })
                  }
                >
                  Revoke invitation
                </button>
              </details>
              <details>
                <summary>
                  <span>Shared predictions</span>
                  <small>Save a combination for the squad to try</small>
                </summary>
                <p>
                  Save a combination for your friends to try. Everyone buys
                  their own position.
                </p>
                <label>
                  Shared slip title
                  <input
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                  />
                </label>
                <label>
                  Event IDs and sides (example: 0:Y,1:N)
                  <input
                    value={slip}
                    onChange={(e) => setSlip(e.target.value)}
                  />
                </label>
                <button
                  disabled={busy}
                  onClick={() =>
                    void run(async () => {
                      const legs = slip
                        .split(",")
                        .map((s) => {
                          const m = /^\s*([0-7]):([YN])\s*$/i.exec(s);
                          if (!m)
                            throw Error(
                              "Use event:side pairs such as 0:Y,1:N.",
                            );
                          return {
                            id: Number(m[1]),
                            yes: m[2]!.toUpperCase() === "Y",
                          };
                        })
                        .sort((a, b) => a.id - b.id);
                      if (
                        legs.length > 3 ||
                        new Set(legs.map((l) => l.id)).size !== legs.length ||
                        !title.trim() ||
                        toBytes(title).length > 96 ||
                        legs.some(
                          (l) =>
                            !market.events.some(
                              (e: any) => e.id === l.id && e.state === 0,
                            ),
                        )
                      )
                        throw Error(
                          "Choose 1–3 distinct open events and a short title.",
                        );
                      await registry("addParlay", [
                        address,
                        legs.reduce((m, l) => m | (1 << l.id), 0),
                        legs.reduce((s, l) => s * 2 + Number(l.yes), 0),
                        title,
                      ]);
                      await refresh();
                    })
                  }
                >
                  Publish shared slip
                </button>
                {market.squad.parlays.map((p: any) => (
                  <p key={p.index}>
                    {p.title}
                    <button
                      disabled={busy}
                      onClick={() =>
                        void run(async () => {
                          await registry("removeParlay", [address, p.index]);
                          await refresh();
                        })
                      }
                    >
                      Remove shared slip
                    </button>
                  </p>
                ))}
              </details>
            </>
          )}
          <details>
            <summary>
              <span>Resolve closed events</span>
              <small>Submit the outcome once an event has closed</small>
            </summary>
            <p>
              Use the actual frozen criteria. Only the assigned resolver can
              submit an outcome after closing.
            </p>
            {market.events
              .filter(
                (e: any) =>
                  !e.resolved &&
                  e.resolver.toLowerCase() === wallet?.toLowerCase(),
              )
              .map((e: any) => (
                <article key={e.id}>
                  <p>{e.publishedText || e.question}</p>
                  {[
                    [0, "No"],
                    [1, "Yes"],
                    [2, "Void"],
                  ].map(([outcome, label]) => (
                    <button
                      key={String(label)}
                      disabled={busy || Number(e.closesAt) > Date.now() / 1000}
                      onClick={() =>
                        void run(async () => {
                          await send({
                            to: address,
                            data: encodeFunctionData({
                              abi: lopmmEngineAbi,
                              functionName: "resolve",
                              args: [e.id, Number(outcome)],
                            }),
                            value: "0",
                          });
                          await refresh();
                        })
                      }
                    >
                      Resolve {String(label)}
                    </button>
                  ))}
                </article>
              ))}
          </details>
          <details>
            <summary>
              <span>Advanced · restore an event description</span>
              <small>
                Republish criteria text that matches the frozen hash
              </small>
            </summary>
            <label>
              Event ID
              <input
                value={eventId}
                onChange={(e) => setEventId(e.target.value)}
              />
            </label>
            <label>
              Original criteria text
              <textarea
                value={text}
                onChange={(e) => setText(e.target.value)}
              />
            </label>
            <button
              disabled={busy || !wallet}
              onClick={() =>
                void run(async () => {
                  if (!/^[0-7]$/.test(eventId) || !text)
                    throw Error(
                      "Choose an event and its original criteria text.",
                    );
                  await registry("setEventText", [
                    address,
                    Number(eventId),
                    text,
                  ]);
                  await refresh();
                })
              }
            >
              Publish matching description
            </button>
            <p>
              The contract accepts only text matching the criteria frozen at
              event creation.
            </p>
          </details>
        </article>
      )}
    </section>
  );
}
