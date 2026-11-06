"use client";

import { useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { encodeFunctionData, isAddress, recoverAddress, type Address, type Hex } from "viem";
import { vertigoFactoryAbi, vertigoRegistryAbi } from "@vertigo/protocol-client/abi";
import { addresses, publicClient } from "../lib/config";
import { when } from "../lib/format";
import { useWallet } from "../lib/wallet";
import { Action, ActivityFeed, AddressLink, ConnectBar } from "./ui";

interface InviteView {
  engine: Address;
  nonce: bigint;
  expiresAt: bigint;
  maxUses: number;
  signature: Hex;
}

function parse(params: URLSearchParams): InviteView | null {
  const engine = params.get("e") ?? "";
  const signature = params.get("s") ?? "";
  try {
    if (!isAddress(engine) || !/^0x[0-9a-fA-F]{130}$/.test(signature)) return null;
    return {
      engine,
      nonce: BigInt(params.get("n") ?? ""),
      expiresAt: BigInt(params.get("x") ?? ""),
      maxUses: Number(params.get("m") ?? "0"),
      signature: signature as Hex,
    };
  } catch {
    return null;
  }
}

export function JoinClient() {
  const params = useSearchParams();
  const invite = parse(new URLSearchParams(params.toString()));
  const { account, send } = useWallet();
  const [squadName, setSquadName] = useState("");
  const [signer, setSigner] = useState<{ address: Address; admin: boolean } | null>(null);
  const [member, setMember] = useState(false);
  const [joined, setJoined] = useState(false);

  useEffect(() => {
    if (!invite || !addresses.registry) return;
    void (async () => {
      const index = await publicClient.readContract({
        address: addresses.factory,
        abi: vertigoFactoryAbi,
        functionName: "indexOf",
        args: [invite.engine],
      });
      if (index > 0n) {
        const squad = await publicClient.readContract({
          address: addresses.factory,
          abi: vertigoFactoryAbi,
          functionName: "squadAt",
          args: [index - 1n],
        });
        setSquadName(squad.name);
      }
      const digest = await publicClient.readContract({
        address: addresses.registry,
        abi: vertigoRegistryAbi,
        functionName: "inviteDigest",
        args: [{ engine: invite.engine, nonce: invite.nonce, expiresAt: invite.expiresAt, maxUses: invite.maxUses }],
      });
      const address = await recoverAddress({ hash: digest, signature: invite.signature });
      const admin = await publicClient.readContract({
        address: addresses.registry,
        abi: vertigoRegistryAbi,
        functionName: "isAdmin",
        args: [invite.engine, address],
      });
      setSigner({ address, admin });
    })().catch(() => setSigner(null));
    // invite fields are derived from the URL; re-run when it changes
  }, [params.toString()]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!invite || !account || !addresses.registry) return;
    publicClient
      .readContract({ address: addresses.registry, abi: vertigoRegistryAbi, functionName: "isMember", args: [invite.engine, account] })
      .then(setMember)
      .catch(() => setMember(false));
  }, [account, joined, params.toString()]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!invite) {
    return (
      <div className="center card">
        <h3>Invalid invite link</h3>
        <div className="muted">Ask the squad admin for a new link.</div>
      </div>
    );
  }
  const expired = Number(invite.expiresAt) * 1000 < Date.now();

  return (
    <div className="center">
      <div className="card">
        <div className="brand">
          Join <span>{squadName || "a Vertigo squad"}</span>
        </div>
        <div className="sub" style={{ marginTop: 6 }}>
          Squad engine <AddressLink address={invite.engine} /> on Sepolia
        </div>
        {signer && (
          <div className={signer.admin ? "ok" : "error"}>
            {signer.admin ? "Signed by a squad admin" : "Not signed by a squad admin; joining will fail"}{" "}
            (<AddressLink address={signer.address} />)
          </div>
        )}
        <div className="muted" style={{ margin: "8px 0" }}>
          Expires {when(Number(invite.expiresAt))}
          {invite.maxUses ? ` · up to ${invite.maxUses} members` : ""}
        </div>
        {expired && <div className="error">This invite has expired.</div>}
        <div style={{ margin: "14px 0" }}>
          <ConnectBar />
        </div>
        {account &&
          (member ? (
            <div className="ok">You are a member of this squad.</div>
          ) : (
            <Action
              label="Join squad"
              disabled={expired}
              run={async () => {
                await send("Join squad", {
                  to: addresses.registry,
                  data: encodeFunctionData({
                    abi: vertigoRegistryAbi,
                    functionName: "join",
                    args: [
                      { engine: invite.engine, nonce: invite.nonce, expiresAt: invite.expiresAt, maxUses: invite.maxUses },
                      invite.signature,
                    ],
                  }),
                });
                setJoined(true);
              }}
            />
          ))}
        <div className="muted" style={{ marginTop: 12, fontSize: 12 }}>
          Joining records your wallet as a squad member onchain (one Sepolia transaction). You need a little Sepolia ETH
          for gas.
        </div>
      </div>
      <ActivityFeed />
    </div>
  );
}
