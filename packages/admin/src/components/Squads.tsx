"use client";

import { useEffect, useState } from "react";
import { encodeFunctionData, type Address } from "viem";
import { vertigoRegistryAbi } from "@vertigo/protocol-client/abi";
import { addresses, chain } from "../lib/config";
import type { EngineView } from "../lib/data";
import { asAddress, same, short } from "../lib/format";
import { useWallet } from "../lib/wallet";
import { Action, AddressLink, Field } from "./ui";

const mintAbi = [
  {
    type: "function",
    name: "mint",
    stateMutability: "nonpayable",
    inputs: [{ name: "to", type: "address" }, { name: "amount", type: "uint256" }],
    outputs: [],
  },
] as const;
export { mintAbi };

interface Props {
  engines: EngineView[];
  refresh(): Promise<void>;
}

function randomNonce(): bigint {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return BigInt(`0x${Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("")}`);
}

export function MembersAndInvites({ engines, refresh }: Props) {
  const { account, send, client } = useWallet();
  const [engine, setEngine] = useState(engines[0]?.engine ?? "");
  const [hours, setHours] = useState("48");
  const [maxUses, setMaxUses] = useState("0");
  const [link, setLink] = useState("");
  const [copied, setCopied] = useState(false);
  const [newMembers, setNewMembers] = useState("");
  const [revokeNonce, setRevokeNonce] = useState("");
  const target = engines.find((e) => same(e.engine, engine));
  useEffect(() => {
    if (!engine && engines[0]) setEngine(engines[0].engine);
  }, [engines, engine]);

  async function makeLink() {
    if (!target) throw new Error("Pick a squad");
    if (!addresses.registry) throw new Error("Registry not deployed");
    const wallet = await client();
    const invite = {
      engine: target.engine,
      nonce: randomNonce(),
      expiresAt: BigInt(Math.floor(Date.now() / 1000) + Math.max(1, Number(hours)) * 3600),
      maxUses: Number(maxUses) || 0,
    };
    const signature = await wallet.signTypedData({
      account: wallet.account!,
      domain: { name: "VertigoRegistry", version: "1", chainId: chain.id, verifyingContract: addresses.registry },
      types: {
        Invite: [
          { name: "engine", type: "address" },
          { name: "nonce", type: "uint256" },
          { name: "expiresAt", type: "uint64" },
          { name: "maxUses", type: "uint32" },
        ],
      },
      primaryType: "Invite",
      message: invite,
    });
    const params = new URLSearchParams({
      e: invite.engine,
      n: invite.nonce.toString(),
      x: invite.expiresAt.toString(),
      m: String(invite.maxUses),
      s: signature,
    });
    setLink(`${window.location.origin}/join?${params}`);
    setCopied(false);
  }

  return (
    <div className="card">
      <h3>Members &amp; invite links</h3>
      <div className="sub">Links are signed by you (no gas). Members join with MetaMask or WalletConnect in one transaction.</div>
      <Field label="Squad">
        <select value={engine} onChange={(e) => { setEngine(e.target.value); setLink(""); }}>
          {engines.map((e) => (
            <option key={e.engine} value={e.engine}>{e.name}</option>
          ))}
        </select>
      </Field>
      <div className="row">
        <Field label="Expires in (hours)">
          <input value={hours} onChange={(e) => setHours(e.target.value)} />
        </Field>
        <Field label="Max uses (0 = unlimited)">
          <input value={maxUses} onChange={(e) => setMaxUses(e.target.value)} />
        </Field>
        <Action label="Generate invite link" run={makeLink} disabled={!account} />
      </div>
      {link && (
        <div className="link-box mono">
          {link}
          <div style={{ marginTop: 8 }}>
            <button
              className="btn secondary"
              onClick={() => void navigator.clipboard.writeText(link).then(() => setCopied(true))}
            >
              {copied ? "Copied" : "Copy link"}
            </button>
          </div>
        </div>
      )}
      <h3 style={{ marginTop: 16 }}>Members ({target?.members.length ?? 0})</h3>
      <table>
        <tbody>
          {target?.members.map((member) => (
            <tr key={member}>
              <td><AddressLink address={member} /></td>
              <td style={{ width: 90 }}>
                <Action
                  label="Remove"
                  variant="secondary"
                  run={async () => {
                    await send(`Remove ${short(member)}`, {
                      to: addresses.registry,
                      data: encodeFunctionData({ abi: vertigoRegistryAbi, functionName: "removeMember", args: [target.engine, member] }),
                    });
                    await refresh();
                  }}
                />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <Field label="Add members directly (one address per line)">
        <textarea value={newMembers} onChange={(e) => setNewMembers(e.target.value)} />
      </Field>
      <Action
        label="Add members"
        disabled={!account}
        run={async () => {
          if (!target) throw new Error("Pick a squad");
          const list = newMembers.split(/\s+/).filter(Boolean).map(asAddress) as Address[];
          if (!list.length) throw new Error("Enter at least one address");
          await send(`Add ${list.length} member(s)`, {
            to: addresses.registry,
            data: encodeFunctionData({ abi: vertigoRegistryAbi, functionName: "addMembers", args: [target.engine, list] }),
          });
          setNewMembers("");
          await refresh();
        }}
      />
      <div className="row" style={{ marginTop: 12 }}>
        <Field label="Revoke invite (nonce from the link's n=)">
          <input value={revokeNonce} onChange={(e) => setRevokeNonce(e.target.value)} />
        </Field>
        <Action
          label="Revoke"
          variant="secondary"
          disabled={!account}
          run={async () => {
            if (!target) throw new Error("Pick a squad");
            await send("Revoke invite", {
              to: addresses.registry,
              data: encodeFunctionData({ abi: vertigoRegistryAbi, functionName: "revokeInvite", args: [target.engine, BigInt(revokeNonce.trim())] }),
            });
          }}
        />
      </div>
    </div>
  );
}
