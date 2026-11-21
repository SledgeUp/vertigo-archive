"use client";
import { useEffect, useState, type CSSProperties } from "react";
import {
  encodeFunctionData,
  isAddress,
  keccak256,
  recoverAddress,
  type Address,
} from "viem";
import {
  lopmmEngineAbi,
  vertigoRegistryAbi,
} from "@vertigo/protocol-client/abi";

const MEMBER_PREVIEW = 9;
// Stable per-address hue, so a member keeps the same avatar color everywhere.
const memberHue = (a: string) => parseInt(a.slice(2, 8), 16) % 360;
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
  const [allMembers, setAllMembers] = useState(false);
  const [link, setLink] = useState(""),
    [invite, setInvite] = useState<any>(null),
    [inviteStatus, setInviteStatus] = useState<any>(null),
    [admin, setAdmin] = useState(false),
    [addresses, setAddresses] = useState(""),
    [nonce, setNonce] = useState(""),
    [hours, setHours] = useState("24"),
    [uses, setUses] = useState("10"),
    [text, setText] = useState(""),
    [eventId, setEventId] = useState("0"),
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
  return (
    <section className="squad-management" aria-label="Squad management">
      <div className="sw-section-head">
        <div>
          <span className="sw-eyebrow">Squad</span>
          <h2>Members and results</h2>
        </div>
        <span className="sw-badge">
          {admin ? "Squad admin" : "Squad space"}
        </span>
      </div>
      <p>
        Choose a squad to see its members, manage invitations and resolve closed
        events.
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
              {(
                data.engines.find(
                  (e: any) =>
                    e.address.toLowerCase() === s.engine.toLowerCase(),
                )?.name ?? s.name
              )
                .slice(0, 1)
                .toUpperCase()}
            </span>
            <span>
              {data.engines.find(
                (e: any) => e.address.toLowerCase() === s.engine.toLowerCase(),
              )?.name ?? s.name}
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
            </>
          )}
          <details>
            <summary>
              <span>Resolve closed events</span>
              <small>Submit the outcome once an event has closed</small>
            </summary>
            <p>
              Only an event's assigned resolver can submit its outcome, after
              the event closes. Use the criteria fixed when it was created.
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
