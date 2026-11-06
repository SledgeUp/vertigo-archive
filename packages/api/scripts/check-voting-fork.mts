/** Local fork only. No user wallet keys are read and no public transactions are sent.
 * Run from the repository root:
 * ANVIL_BIN=/path/to/anvil pnpm exec tsx --env-file=.env packages/api/scripts/check-voting-fork.mts
 */
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import {
  createWalletClient,
  encodeFunctionData,
  erc20Abi,
  http,
  keccak256,
  stringToHex,
  type Address,
  type Hex,
} from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { sepolia } from "viem/chains";
import {
  createEngineReadClient,
  lopmmEngineAbi,
  capacityGateAbi,
} from "@vertigo/protocol-client/engine";
import { vertigoRegistryAbi } from "@vertigo/protocol-client/abi";
import { buildPermissionChange } from "@vertigo/ens";
import { createApp } from "../src/app";
import { Store } from "../src/store";
import { tokenHash } from "../src/auth";

const root = new URL("../../../", import.meta.url);
const manifest = JSON.parse(
  readFileSync(new URL("deployments/11155111.json", root), "utf8"),
);
assert(process.env.RPC_URL, "RPC_URL is needed for fork reads.");
const upstream = createEngineReadClient(process.env.RPC_URL);
assert.equal(await upstream.getChainId(), 11155111);
// Pinned before the live Mumbai event slots filled. Never rewrite live event criteria.
const forkBlock = BigInt(process.env.VOTING_FORK_BLOCK || "12077552");
const local = "http://127.0.0.1:18545"; // All transaction transports are this literal loopback URL.
const anvil = spawn(
  process.env.ANVIL_BIN || "anvil",
  [
    "--fork-url",
    process.env.RPC_URL,
    "--fork-block-number",
    String(forkBlock),
    "--chain-id",
    "11155111",
    "--port",
    "18545",
    "--host",
    "127.0.0.1",
    "--quiet",
  ],
  { stdio: ["ignore", "ignore", "pipe"] },
);
let startupError = "";
anvil.stderr?.on("data", (data) => {
  startupError += String(data).replace(/https?:\/\/\S+/g, "[RPC]");
});
anvil.on("error", () => {
  console.error("Could not start Anvil. Set ANVIL_BIN.");
});
const store = new Store(); // Isolated memory database; never opens the application's database.
const client = createEngineReadClient(local);
const rpc = (method: string, params: any[] = []) =>
  client.request({ method, params } as any) as Promise<any>;
const proposer = privateKeyToAccount(("0x" + "0".repeat(58) + "a11ce5") as Hex); // Public test-only key.
const owner = "0x034501cA001DcD286D9705AdaFbA21416c7734A0" as Address;
const member = "0x860eA021187e82547C84D71EA8a02Fd21B0e03d2" as Address;
const resolver = manifest.voteResolver as Address;
const engine = manifest.squadEngine as Address;
const ensResolver = "0xFb1dbd6d6a93cB1724909D4C8A2370FfbfA91ed6" as Address;
const testConfig = {
  appId: "app_fork",
  rpId: "rp_fork",
  signingKey: "",
  action: "fork-only",
  environment: "sandbox" as const,
  humanSalt: "fork-only-identity-fixture-salt-000000",
  capacityKey: ("0x" + "0".repeat(58) + "a11ce5") as Hex,
  gate: manifest.gate as Address,
  engine,
};
const evidence: any = {
  mode: "local-sepolia-fork",
  publicTransactionsSent: false,
  forkBlock: String(forkBlock),
  identity:
    "Existing gate bindings; World proof freshness is an isolated in-memory fixture. No World verification performed.",
  checks: [],
};
try {
  let started = false;
  for (let i = 0; i < 80; i++) {
    if (anvil.exitCode !== null) break;
    try {
      assert.match(await rpc("web3_clientVersion"), /anvil/i);
      started = true;
      break;
    } catch {
      await new Promise((r) => setTimeout(r, 250));
    }
  }
  assert(
    started,
    `The isolated Anvil node did not start. ${startupError.slice(0, 1500)}`,
  );
  const forkTime = (await client.getBlock()).timestamp;
  const wallTime = BigInt(Math.floor(Date.now() / 1000));
  if (wallTime > forkTime) {
    await rpc("evm_setNextBlockTimestamp", [Number(wallTime)]);
    await rpc("evm_mine");
  }
  async function send(who: Address, tx: any) {
    assert.equal(local, "http://127.0.0.1:18545");
    await rpc("anvil_impersonateAccount", [who]);
    await rpc("anvil_setBalance", [who, "0x56bc75e2d63100000"]);
    const wallet = createWalletClient({
      chain: sepolia,
      transport: http(local),
      account: who,
    });
    const call = {
      account: who,
      to: tx.to,
      data: tx.data,
      value: BigInt(tx.value || 0),
    };
    await client.call(call);
    const gas = await client.estimateGas(call);
    const hash = await wallet.sendTransaction({
      to: tx.to,
      data: tx.data,
      value: BigInt(tx.value || 0),
      gas: (gas * 13n) / 10n,
    });
    assert.equal(
      (await client.waitForTransactionReceipt({ hash, pollingInterval: 10 }))
        .status,
      "success",
    );
    return hash;
  }
  const admin = await client.readContract({
    address: manifest.registry,
    abi: vertigoRegistryAbi,
    functionName: "owner",
  });
  const gateOwner = await client.readContract({
    address: manifest.gate,
    abi: capacityGateAbi,
    functionName: "owner",
  });
  await send(gateOwner, {
    to: manifest.gate,
    data: encodeFunctionData({
      abi: capacityGateAbi,
      functionName: "rotateSigner",
      args: [proposer.address],
    }),
  });
  const { app } = createApp({
    store,
    mode: "live",
    origin: "http://127.0.0.1:3000",
    rpcUrl: local,
    // Only index NFTs created by this isolated rehearsal, not historical live trades.
    liveManifest: {
      ...manifest,
      capacitySigner: proposer.address,
      deployedAtBlock: Number(forkBlock) + 1,
    },
    world: testConfig,
  });
  function cookie(who: Address) {
    const token = `fork-test-${who}`;
    store.set("session", tokenHash(token), {
      id: tokenHash(token),
      wallet: who,
      expiresAt: Math.floor(Date.now() / 1000) + 3600,
    });
    return `vertigo_session=${token}`;
  }
  async function req(path: string, who?: Address, body?: any) {
    const r = await app.request(path, {
      method: body === undefined ? "GET" : "POST",
      headers: {
        ...(who ? { cookie: cookie(who) } : {}),
        "content-type": "application/json",
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const data: any = await r.json();
    assert(r.ok, `${path}: ${JSON.stringify(data)}`);
    return data;
  }
  async function view(id: number, who = owner) {
    return req(`/api/live/vote?engine=mumbai&event=${id}&wallet=${who}`);
  }
  async function act(
    id: number,
    action: string,
    who: Address,
    extra: any = {},
  ) {
    const v = await view(id, who);
    const p = await req("/api/live/vote/prepare", who, {
      engineId: "mumbai",
      eventId: id,
      action,
      proposer: proposer.address,
      proposalHash: v.proposalHash,
      ...extra,
    });
    const hash = await send(who, p.transaction);
    const confirmation = await req("/api/live/vote/confirm", who, {
      id: p.id,
      hash,
    });
    assert.equal(confirmation.hash, hash);
    return confirmation.view;
  }
  const members = [admin, owner, member];
  const humans = await Promise.all(
    members.map((who) =>
      client.readContract({
        address: manifest.gate,
        abi: capacityGateAbi,
        functionName: "humanOf",
        args: [who],
      }),
    ),
  );
  assert(humans.every((h) => BigInt(h) !== 0n));
  assert.equal(new Set(humans).size, 3);
  await send(admin, {
    to: manifest.registry,
    data: encodeFunctionData({
      abi: vertigoRegistryAbi,
      functionName: "addMembers",
      args: [engine, members],
    }),
  });
  const close = Number((await client.getBlock()).timestamp) + 3600;
  for (const id of [6, 7]) {
    const [info] = await client.readContract({
      address: engine,
      abi: lopmmEngineAbi,
      functionName: "eventInfo",
      args: [id],
    });
    assert.equal(
      BigInt(info.criteriaHash),
      0n,
      `Fork event ${id} is already occupied; choose unused test slots.`,
    );
    const text = `Fork-only voting event ${id}`;
    await send(admin, {
      to: engine,
      data: encodeFunctionData({
        abi: lopmmEngineAbi,
        functionName: "defineEvent",
        args: [id, keccak256(stringToHex(text)), BigInt(close), resolver],
      }),
    });
    await send(admin, {
      to: manifest.registry,
      data: encodeFunctionData({
        abi: vertigoRegistryAbi,
        functionName: "setEventText",
        args: [engine, id, text],
      }),
    });
    assert.equal((await act(id, "open", admin)).vote.phase, "open");
    assert.equal((await view(id)).vote.electorateSize, 3);
  }
  evidence.checks.push(
    "HTTP open: admin only; three real existing gate bindings frozen for both events",
  );
  // Test capacity issuance uses only the fork's newly rotated test signer and memory fixtures.
  const positions: any[] = [];
  for (let i = 0; i < 2; i++) {
    const who = [owner, member][i]!;
    await send(admin, {
      to: engine,
      data: encodeFunctionData({
        abi: lopmmEngineAbi,
        functionName: "setVenue",
        args: [i === 0 ? 0 : 1, manifest.uniswap.hook],
      }),
    });
    store.set("wallet", who.toLowerCase(), {
      humanId: humans[i + 1],
      environment: "sandbox",
      rpId: testConfig.rpId,
      action: testConfig.action,
      verifiedAt: Math.floor(Date.now() / 1000),
    });
    await send(who, await req("/api/live/mint?engine=mumbai", who, {}));
    const q = await req("/api/live/quote", who, {
      engineId: "mumbai",
      legs: [{ eventId: 6, yes: i === 0 }],
      budget: "1",
    });
    assert.equal(q.venue, i === 0 ? "oneinch" : "uniswap");
    if (q.venue === "uniswap") {
      assert.equal(q.approvals.length, 2);
      for (const approval of q.approvals) await send(who, approval.tx);
    } else await send(who, q.approve);
    const hash = await send(who, q.transaction);
    await req("/api/live/confirm", who, { quoteId: q.id, hash });
    positions.push({ who, id: q.positionId });
  }
  evidence.checks.push(
    "HTTP amount quotes on both 1inch and Uniswap, test-signed capacity, venue approvals, trades and exact purchase receipts",
  );
  // Signed ENS publication uses the real shared resolver with permissions granted only on this fork.
  for (const key of ["org.vertigo.outcome", "org.vertigo.outcome.signature"]) {
    await send(
      owner,
      buildPermissionChange(
        ensResolver,
        "event6.mumbai.vertigo-mumbai-2026.eth",
        "vertigo-mumbai-2026.eth",
        proposer.address,
        key,
        "grant",
      ),
    );
  }
  const proposalRequest = {
    engineId: "mumbai",
    eventId: 6,
    outcome: "YES",
    evidence: "https://example.org/fork-vote-evidence",
  };
  const draft = await req(
    "/api/live/ens-vote/prepare",
    proposer.address,
    proposalRequest,
  );
  draft.typedData.message.closesAt = BigInt(draft.typedData.message.closesAt);
  draft.typedData.message.deadline = BigInt(draft.typedData.message.deadline);
  const signature = await proposer.signTypedData(draft.typedData);
  const signed = await req("/api/live/ens-vote/prepare", proposer.address, {
    ...proposalRequest,
    signature,
  });
  for (const record of signed.records)
    await send(proposer.address, record.transaction);
  await rpc("evm_setNextBlockTimestamp", [close]);
  await rpc("evm_mine");
  const preview = await req("/api/live/ens-vote?engine=mumbai&event=6", owner);
  assert.equal(preview.preview.ok, true);
  const imported = await req("/api/live/ens-vote/submit", owner, {
    engineId: "mumbai",
    eventId: 6,
    payloadHash: preview.preview.snapshot.payloadHash,
  });
  await send(owner, imported.transaction);
  assert.equal((await view(6)).vote.phase, "proposed");
  assert.equal(
    (
      await act(6, "challenge", member, {
        reason: "Fork-only challenge to exercise the full vote.",
      })
    ).vote.phase,
    "challenged",
  );
  await act(6, "vote", owner, { outcome: 1 });
  const secondVote = await act(6, "vote", member, { outcome: 1 });
  assert.equal(secondVote.vote.tally.yes, 2);
  assert.equal(secondVote.vote.finalizable, true);
  const duplicate = await app.request("/api/live/vote/prepare", {
    method: "POST",
    headers: { cookie: cookie(owner), "content-type": "application/json" },
    body: JSON.stringify({
      engineId: "mumbai",
      eventId: 6,
      action: "vote",
      outcome: 1,
      proposalHash: secondVote.proposalHash,
    }),
  });
  assert.equal(duplicate.status, 403);
  const final = await act(6, "finalize", proposer.address);
  assert.equal(final.vote.outcome, 1);
  assert.equal(final.info.resolved, true);
  evidence.checks.push(
    "Signed ENS records → preview → import → challenge → two distinct Yes votes → finalize Yes; duplicate vote rejected",
  );
  for (const { who, id } of positions) {
    const held = await req("/api/live/positions?engine=mumbai", who);
    const p = held.positions.find((p: any) => p.positionId === id);
    assert(p?.canClaim);
    assert.equal(p.status, who === owner ? "claimable" : "lost");
    const before = await client.readContract({
      address: manifest.collateral,
      abi: erc20Abi,
      functionName: "balanceOf",
      args: [who],
    });
    await send(who, p.claim);
    const after = await client.readContract({
      address: manifest.collateral,
      abi: erc20Abi,
      functionName: "balanceOf",
      args: [who],
    });
    assert.equal(after - before, BigInt(p.payoutUsdc));
    const claimed = (
      await req("/api/live/positions?engine=mumbai", who)
    ).positions.find((p: any) => p.positionId === id);
    assert.equal(claimed.status, "claimed");
    assert.equal(claimed.canClaim, false);
  }
  evidence.checks.push(
    "Winning NFT claim pays exact displayed amount; losing NFT settles at zero; both become claimed",
  );
  const snapshot = await rpc("evm_snapshot");
  await act(7, "propose", proposer.address, {
    outcome: 0,
    evidence: "ipfs://fork-direct",
  });
  await rpc("evm_increaseTime", [121]);
  await rpc("evm_mine");
  assert.equal((await act(7, "finalize", owner)).vote.outcome, 0);
  evidence.checks.push(
    "Unchallenged direct fallback finalizes No after its challenge deadline",
  );
  assert(await rpc("evm_revert", [snapshot]));
  const snapshot2 = await rpc("evm_snapshot");
  await act(7, "propose", proposer.address, {
    outcome: 1,
    evidence: "ipfs://fork-no-majority",
  });
  await act(7, "challenge", member, { reason: "No majority test" });
  await act(7, "vote", owner, { outcome: 1 });
  await rpc("evm_increaseTime", [301]);
  await rpc("evm_mine");
  assert.equal((await act(7, "finalize", member)).vote.outcome, 2);
  evidence.checks.push(
    "Challenged proposal without strict majority finalizes Void after vote deadline",
  );
  assert(await rpc("evm_revert", [snapshot2]));
  await rpc("evm_setNextBlockTimestamp", [close + 601]);
  await rpc("evm_mine");
  assert.equal((await act(7, "finalize", owner)).vote.outcome, 2);
  evidence.checks.push(
    "Missing proposal finalizes Void after proposal deadline",
  );
  evidence.checkedAt = new Date().toISOString();
  writeFileSync(
    new URL("docs/ens/main-app-voting-fork.json", root),
    JSON.stringify(evidence, null, 2) + "\n",
  );
  console.log(JSON.stringify(evidence, null, 2));
} finally {
  store.close();
  anvil.kill("SIGTERM");
}
