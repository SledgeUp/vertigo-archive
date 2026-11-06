import {
  createPublicClient,
  http,
  parseAbi,
  labelhash,
  isAddress,
  zeroAddress,
} from "viem";
import { normalize } from "viem/ens";
import { sepolia } from "viem/chains";
import { buildRecordWrite, readRecords } from "./index";
const owner = process.argv[2];
const name = normalize(process.argv[3] ?? "vertigo-mumbai-2026.eth");
if (!owner || !isAddress(owner))
  throw new Error("Supply the public owner address.");
const parts = name.split(".");
if (parts.length !== 2 || parts[1] !== "eth")
  throw new Error("Supply a parent .eth name.");
// Official Sepolia ETHRegistry, deployment ABI at ENS contracts-v2 commit 07e55a0.
const registry = "0xd4ebcbbdf463c9c45784603db0ddd499bc44a8b4";
const client = createPublicClient({
  chain: sepolia,
  transport: http(process.env.RPC_URL?.split(",")[0]?.trim(), { timeout: 15000 }),
});
if ((await client.getChainId()) !== sepolia.id)
  throw new Error("Expected Sepolia.");
const abi = parseAbi([
  "function getOwner(uint256 anyId) view returns (address)",
  "function getStatus(uint256 anyId) view returns (uint8)",
  "function getResolver(string label) view returns (address)",
  "function getSubregistry(string label) view returns (address)",
]);
const id = BigInt(labelhash(parts[0]!));
// Public RPC backends can disagree at the newest head. Inspect a short confirmed snapshot.
const blockNumber = (await client.getBlockNumber()) - 5n;
const [actualOwner, status, resolver, subregistry] = await Promise.all([
  client.readContract({
    address: registry,
    abi,
    functionName: "getOwner",
    args: [id],
    blockNumber,
  }),
  client.readContract({
    address: registry,
    abi,
    functionName: "getStatus",
    args: [id],
    blockNumber,
  }),
  client.readContract({
    address: registry,
    abi,
    functionName: "getResolver",
    args: [parts[0]!],
    blockNumber,
  }),
  client.readContract({
    address: registry,
    abi,
    functionName: "getSubregistry",
    args: [parts[0]!],
    blockNumber,
  }),
]);
if (status !== 2 || actualOwner.toLowerCase() !== owner.toLowerCase())
  throw new Error(
    "Registered owner does not match the supplied wallet on Sepolia.",
  );
if (resolver === zeroAddress)
  throw new Error("Parent is registered, but no resolver is configured yet.");
const parentRecords = await readRecords(process.env.RPC_URL!, resolver, name);
const squad = `mumbai.${name}`;
const squadRecords = await readRecords(process.env.RPC_URL!, resolver, squad);
const write = buildRecordWrite(
  resolver,
  squad,
  "org.vertigo.chain",
  "11155111",
);
async function canWrite(account: `0x${string}`) {
  try {
    await client.call({ account, to: write.to, data: write.data });
    return true;
  } catch (error) {
    const e = error as { shortMessage?: string; details?: string };
    if (!/revert/i.test(`${e.shortMessage ?? ""} ${e.details ?? ""}`))
      throw error;
    return false;
  }
}
const [ownerWriteSimulation, unrelatedWalletWriteSimulation] =
  await Promise.all([
    canWrite(owner),
    canWrite("0x0000000000000000000000000000000000000001"),
  ]);
console.log(
  JSON.stringify(
    {
      chainId: sepolia.id,
      blockNumber: blockNumber.toString(),
      name,
      owner: actualOwner,
      registry,
      status,
      resolver,
      subregistry,
      parentRecords: parentRecords.records,
      squadRecords: squadRecords.records,
      ownerWriteSimulation,
      unrelatedWalletWriteSimulation,
      proposedWrite: {
        name: squad,
        key: "org.vertigo.chain",
        value: "11155111",
        ...write,
      },
      broadcast: false,
    },
    null,
    2,
  ),
);
