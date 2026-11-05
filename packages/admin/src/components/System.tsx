"use client";

import { useEffect, useState } from "react";
import { encodeFunctionData, erc20Abi, type Address } from "viem";
import { capacityGateAbi, lopmmEngineAbi } from "@vertigo/protocol-client/abi";
import { addresses } from "../lib/config";
import { beaconAbi, loadSystem, type EngineView, type SystemView } from "../lib/data";
import { asAddress, parseUsdc, same, usdc } from "../lib/format";
import { useWallet } from "../lib/wallet";
import { mintAbi } from "./Squads";
import { Action, AddressLink, Field } from "./ui";

interface Props {
  engines: EngineView[];
  refresh(): Promise<void>;
}

export function Treasury({ engines, refresh }: Props) {
  const { account, send } = useWallet();
  const [mintTo, setMintTo] = useState("");
  const [mintAmount, setMintAmount] = useState("1000");
  const [engine, setEngine] = useState(engines[0]?.engine ?? "");
  const [fundAmount, setFundAmount] = useState("500");
  const [withdrawAmount, setWithdrawAmount] = useState("");
  const target = engines.find((e) => same(e.engine, engine));
  const excess = target ? target.balanceUsdc - target.reservedUsdc : 0n;

  return (
    <div className="grid">
      <div className="card">
        <h3>Mint test collateral</h3>
        <div className="sub">Valueless test token with permissionless mint; for demo wallets only.</div>
        <div className="row">
          <Field label="Recipient (default: you)">
            <input value={mintTo} onChange={(e) => setMintTo(e.target.value)} placeholder={account ?? "0x…"} />
          </Field>
          <Field label="Amount">
            <input value={mintAmount} onChange={(e) => setMintAmount(e.target.value)} />
          </Field>
        </div>
        <Action
          label="Mint"
          disabled={!account}
          run={async () => {
            const to = mintTo.trim() ? asAddress(mintTo) : (account as Address);
            await send("Mint test collateral", {
              to: addresses.collateral,
              data: encodeFunctionData({ abi: mintAbi, functionName: "mint", args: [to, parseUsdc(mintAmount)] }),
            });
          }}
        />
      </div>
      <div className="card">
        <h3>Engine funds</h3>
        <div className="sub">Withdrawals are limited to collateral above outstanding position reserves.</div>
        <Field label="Engine">
          <select value={engine} onChange={(e) => setEngine(e.target.value)}>
            {engines.map((e) => (
              <option key={e.engine} value={e.engine}>{e.name}</option>
            ))}
          </select>
        </Field>
        {target && (
          <div className="stats">
            <div className="stat"><b>{usdc(target.balanceUsdc)}</b><span>balance</span></div>
            <div className="stat"><b>{usdc(target.reservedUsdc)}</b><span>reserved</span></div>
            <div className="stat"><b>{usdc(excess)}</b><span>withdrawable</span></div>
          </div>
        )}
        <div className="row">
          <Field label="Add funding (from your wallet)">
            <input value={fundAmount} onChange={(e) => setFundAmount(e.target.value)} />
          </Field>
          <Action
            label="Fund"
            disabled={!account || !target}
            run={async () => {
              await send(`Fund ${target!.name}`, {
                to: addresses.collateral,
                data: encodeFunctionData({ abi: erc20Abi, functionName: "transfer", args: [target!.engine, parseUsdc(fundAmount)] }),
              });
              await refresh();
            }}
          />
        </div>
        <div className="row">
          <Field label="Withdraw excess to you (owner only)">
            <input value={withdrawAmount} onChange={(e) => setWithdrawAmount(e.target.value)} placeholder={usdc(excess)} />
          </Field>
          <Action
            label="Withdraw"
            variant="secondary"
            disabled={!account || !target}
            run={async () => {
              await send(`Withdraw from ${target!.name}`, {
                to: target!.engine,
                data: encodeFunctionData({
                  abi: lopmmEngineAbi,
                  functionName: "withdrawExcess",
                  args: [account as Address, parseUsdc(withdrawAmount || "0")],
                }),
              });
              await refresh();
            }}
          />
        </div>
      </div>
    </div>
  );
}

export function SystemControls({ engines }: Props) {
  const { account, send } = useWallet();
  const [system, setSystem] = useState<SystemView | null>(null);
  const [signer, setSigner] = useState("");
  const [registerEngine, setRegisterEngine] = useState("");
  const [registerCap, setRegisterCap] = useState("20");
  const [promotional, setPromotional] = useState(false);
  const [upgradeTarget, setUpgradeTarget] = useState("engineBeacon");
  const [implementation, setImplementation] = useState("");
  const reload = () => loadSystem().then(setSystem).catch(() => setSystem(null));
  useEffect(() => {
    void reload();
  }, [engines]);

  const upgradeTargets: Record<string, { label: string; address: Address; beacon: boolean }> = {
    engineBeacon: { label: "Engine beacon (all engines)", address: addresses.engineBeacon, beacon: true },
    positionsBeacon: { label: "Positions beacon (all position tokens)", address: addresses.positionsBeacon, beacon: true },
    gate: { label: "CapacityGate proxy", address: addresses.gate, beacon: false },
    factory: { label: "Factory proxy", address: addresses.factory, beacon: false },
    ...(addresses.registry ? { registry: { label: "Registry proxy", address: addresses.registry, beacon: false } } : {}),
  };
  const uupsAbi = [
    {
      type: "function",
      name: "upgradeToAndCall",
      stateMutability: "payable",
      inputs: [{ name: "newImplementation", type: "address" }, { name: "data", type: "bytes" }],
      outputs: [],
    },
  ] as const;

  return (
    <div className="grid">
      <div className="card">
        <h3>Capacity gate</h3>
        {system && (
          <div className="sub">
            Owner <AddressLink address={system.gateOwner} /> · signer <AddressLink address={system.gateSigner} /> ·
            promotional cap {usdc(system.promotionalCap)} ·{" "}
            <span className={`badge ${system.gatePaused ? "no" : "yes"}`}>{system.gatePaused ? "paused" : "live"}</span>
          </div>
        )}
        <div className="row">
          <Action
            label={system?.gatePaused ? "Unpause trading" : "Pause all trading"}
            variant={system?.gatePaused ? "yes" : "no"}
            disabled={!account || !system}
            run={async () => {
              await send(system!.gatePaused ? "Unpause gate" : "Pause gate", {
                to: addresses.gate,
                data: encodeFunctionData({ abi: capacityGateAbi, functionName: "setPaused", args: [!system!.gatePaused] }),
              });
              await reload();
            }}
          />
        </div>
        <div className="row" style={{ marginTop: 10 }}>
          <Field label="Rotate voucher signer (API signer address)">
            <input value={signer} onChange={(e) => setSigner(e.target.value)} />
          </Field>
          <Action
            label="Rotate"
            disabled={!account}
            run={async () => {
              await send("Rotate signer", {
                to: addresses.gate,
                data: encodeFunctionData({ abi: capacityGateAbi, functionName: "rotateSigner", args: [asAddress(signer)] }),
              });
              await reload();
            }}
          />
        </div>
        <div className="row">
          <Field label="Register engine">
            <input value={registerEngine} onChange={(e) => setRegisterEngine(e.target.value)} />
          </Field>
          <Field label="Daily cap">
            <input value={registerCap} onChange={(e) => setRegisterCap(e.target.value)} />
          </Field>
          <Field label="Promotional">
            <select value={String(promotional)} onChange={(e) => setPromotional(e.target.value === "true")}>
              <option value="false">No</option>
              <option value="true">Yes</option>
            </select>
          </Field>
          <Action
            label="Register"
            variant="secondary"
            disabled={!account}
            run={async () => {
              await send("Register engine", {
                to: addresses.gate,
                data: encodeFunctionData({
                  abi: capacityGateAbi,
                  functionName: "registerEngine",
                  args: [asAddress(registerEngine), parseUsdc(registerCap), promotional],
                }),
              });
            }}
          />
        </div>
      </div>
      <div className="card">
        <h3>Upgrades</h3>
        {system && (
          <table>
            <tbody>
              <tr><td>Engine beacon</td><td><AddressLink address={system.engineBeacon.implementation} /></td><td>owner <AddressLink address={system.engineBeacon.owner} /></td></tr>
              <tr><td>Positions beacon</td><td><AddressLink address={system.positionsBeacon.implementation} /></td><td>owner <AddressLink address={system.positionsBeacon.owner} /></td></tr>
              <tr><td>Gate</td><td><AddressLink address={system.gateImplementation} /></td><td>owner <AddressLink address={system.gateOwner} /></td></tr>
              <tr><td>Factory</td><td><AddressLink address={system.factoryImplementation} /></td><td>owner <AddressLink address={system.factoryOwner} /></td></tr>
              {system.registryImplementation && (
                <tr><td>Registry</td><td><AddressLink address={system.registryImplementation} /></td><td>owner {system.registryOwner && <AddressLink address={system.registryOwner} />}</td></tr>
              )}
            </tbody>
          </table>
        )}
        <div className="row" style={{ marginTop: 10 }}>
          <Field label="Contract">
            <select value={upgradeTarget} onChange={(e) => setUpgradeTarget(e.target.value)}>
              {Object.entries(upgradeTargets).map(([key, t]) => (
                <option key={key} value={key}>{t.label}</option>
              ))}
            </select>
          </Field>
          <Field label="New implementation address">
            <input value={implementation} onChange={(e) => setImplementation(e.target.value)} />
          </Field>
          <Action
            label="Upgrade"
            variant="no"
            disabled={!account}
            run={async () => {
              const t = upgradeTargets[upgradeTarget]!;
              const impl = asAddress(implementation);
              await send(`Upgrade ${t.label}`, {
                to: t.address,
                data: t.beacon
                  ? encodeFunctionData({ abi: beaconAbi, functionName: "upgradeTo", args: [impl] })
                  : encodeFunctionData({ abi: uupsAbi, functionName: "upgradeToAndCall", args: [impl, "0x"] }),
              });
              await reload();
            }}
          />
        </div>
        <div className="banner">Upgrades change live code holding user funds. Deploy and test the implementation first.</div>
      </div>
    </div>
  );
}
