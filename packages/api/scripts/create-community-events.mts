// Creates only the catalogued Sepolia pools/events. Signing key is read from hidden stdin,
// never from a tracked file. Re-running resumes by factory identity and frozen criteria.
import { readFileSync, writeFileSync } from "node:fs";
import assert from "node:assert/strict";
import {
  createWalletClient,
  http,
  encodeFunctionData,
  keccak256,
  stringToHex,
  parseAbi,
  erc20Abi,
  zeroHash,
  decodeEventLog,
} from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { sepolia } from "viem/chains";
import {
  createEngineReadClient,
  vertigoFactoryAbi,
  lopmmEngineAbi,
} from "@vertigo/protocol-client/engine";
import { vertigoRegistryAbi } from "@vertigo/protocol-client/abi";
const root = new URL("../../../", import.meta.url),
  path = new URL("deployments/community-events.json", root);
const data = JSON.parse(readFileSync(path, "utf8")),
  m = JSON.parse(
    readFileSync(new URL("deployments/11155111.json", root), "utf8"),
  );
assert(process.env.RPC_URL);
const c = createEngineReadClient(process.env.RPC_URL);
assert.equal(await c.getChainId(), 11155111);
console.log("Waiting for signing key on hidden stdin.");
const key = await new Promise<string>((resolve) => {
  process.stdin.once("data", (b) => resolve(String(b).trim()));
  process.stdin.resume();
});
const account = privateKeyToAccount(key as `0x${string}`);
const owner = await c.readContract({
  address: m.squadEngine,
  abi: lopmmEngineAbi,
  functionName: "owner",
});
assert.equal(
  account.address.toLowerCase(),
  owner.toLowerCase(),
  "Key is not the existing Mumbai owner",
);
const w = createWalletClient({
  account,
  chain: sepolia,
  transport: http(process.env.RPC_URL),
});
const save = () => writeFileSync(path, JSON.stringify(data, null, 2) + "\n");
let gasSpent = 0n;
async function send(
  to: any,
  abi: any,
  functionName: string,
  args: any[],
  label: string,
) {
  const call = {
    account: account.address,
    to,
    data: encodeFunctionData({ abi, functionName, args }),
  };
  await c.call(call);
  const gas = await c.estimateGas(call);
  const price = await c.getGasPrice();
  assert(
    gasSpent + gas * price < 5n * 10n ** 16n,
    "Session gas budget exceeded",
  );
  const hash = await w.sendTransaction({
    ...call,
    account,
    gas: (gas * 12n) / 10n,
  });
  const r = await c.waitForTransactionReceipt({ hash });
  assert.equal(r.status, "success");
  gasSpent += r.gasUsed * r.effectiveGasPrice;
  data.transactions.push({ label, hash, block: String(r.blockNumber) });
  save();
  console.log(label, hash);
  return r;
}
const block = await c.getBlock();
assert(
  BigInt(data.closesAt) > block.timestamp + 3600n,
  "Catalog closing time is too soon",
);
console.log(
  "Verified signer",
  account.address,
  "balance wei",
  String(await c.getBalance({ address: account.address })),
);
const count = await c.readContract({
  address: m.factory,
  abi: vertigoFactoryAbi,
  functionName: "squadCount",
});
const existing = await Promise.all(
  Array.from({ length: Number(count) }, (_, i) =>
    c.readContract({
      address: m.factory,
      abi: vertigoFactoryAbi,
      functionName: "squadAt",
      args: [BigInt(i)],
    }),
  ),
);
const funding = 500_000_000n;
for (let pool = 0; pool < data.pools.length; pool++) {
  const spec = data.pools[pool],
    events = data.events.filter((e: any) => e.pool === pool);
  for (const e of events) e.criteriaHash = keccak256(stringToHex(e.criteria));
  let squad = existing.find(
    (s: any) =>
      s.name === spec.name &&
      s.admin.toLowerCase() === account.address.toLowerCase(),
  );
  if (!squad) {
    const balance = await c.readContract({
      address: m.collateral,
      abi: erc20Abi,
      functionName: "balanceOf",
      args: [account.address],
    });
    if (balance < funding)
      await send(
        m.collateral,
        parseAbi(["function mint(address,uint256)"]),
        "mint",
        [account.address, funding - balance],
        "Mint test collateral",
      );
    const allowance = await c.readContract({
      address: m.collateral,
      abi: erc20Abi,
      functionName: "allowance",
      args: [account.address, m.factory],
    });
    if (allowance < funding)
      await send(
        m.collateral,
        erc20Abi,
        "approve",
        [m.factory, funding],
        `Approve ${spec.name} funding`,
      );
    const r = await send(
      m.factory,
      vertigoFactoryAbi,
      "createSquad",
      [
        {
          name: spec.name,
          ensNode: zeroHash,
          config: {
            eventCount: 8,
            liquidityWad: 100n * 10n ** 18n,
            feeBps: 30,
            floorWad: 2n * 10n ** 16n,
          },
          funding,
          events: events.map((e: any) => ({
            eventId: e.eventId,
            criteriaHash: e.criteriaHash,
            closesAt: BigInt(data.closesAt),
            resolver: account.address,
          })),
        },
      ],
      `Create ${spec.name}`,
    );
    const created: any = r.logs
      .flatMap((l) => {
        try {
          return [
            decodeEventLog({
              abi: vertigoFactoryAbi,
              data: l.data,
              topics: l.topics,
            }),
          ];
        } catch {
          return [];
        }
      })
      .find((l) => l.eventName === "SquadCreated");
    assert(created);
    squad = created.args;
  }
  spec.engine = squad.engine;
  spec.positions = squad.positions;
  spec.resolver = account.address;
  save();
  for (const e of events) {
    e.engine = spec.engine;
    const [info] = await c.readContract({
      address: spec.engine,
      abi: lopmmEngineAbi,
      functionName: "eventInfo",
      args: [e.eventId],
    });
    assert.equal(info.criteriaHash, e.criteriaHash);
    assert.equal(Number(info.closesAt), data.closesAt);
    assert.equal(info.resolver.toLowerCase(), account.address.toLowerCase());
    const text = await c.readContract({
      address: m.registry,
      abi: vertigoRegistryAbi,
      functionName: "eventText",
      args: [spec.engine, e.eventId],
    });
    if (text !== e.criteria)
      await send(
        m.registry,
        vertigoRegistryAbi,
        "setEventText",
        [spec.engine, e.eventId, e.criteria],
        `Publish ${spec.name} event ${e.eventId}`,
      );
  }
  const member = await c.readContract({
    address: m.registry,
    abi: vertigoRegistryAbi,
    functionName: "isMember",
    args: [spec.engine, account.address],
  });
  if (!member)
    await send(
      m.registry,
      vertigoRegistryAbi,
      "addMembers",
      [spec.engine, [account.address]],
      `Add ${spec.name} creator`,
    );
  save();
}
assert.equal(data.events.length, 15);
data.verifiedAt = new Date().toISOString();
save();
console.log(
  "Verified 15 events in two funded pools. Gas cost wei:",
  String(gasSpent),
);
process.stdin.pause();
