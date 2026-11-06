import {
  createPublicClient,
  http,
  parseAbi,
  encodeFunctionData,
  type Address,
} from "viem";
import { normalize, packetToBytes } from "viem/ens";
import { toHex } from "viem";
import { sepolia } from "viem/chains";
export const resolverAbi = parseAbi([
  "function text(bytes32 node,string key) view returns (string)",
  "function setText(bytes name,string key,string value)",
]);
export const ENS_KEYS = [
  "org.vertigo.chain",
  "org.vertigo.engine",
  "org.vertigo.question",
  "org.vertigo.closesAt",
  "org.vertigo.rule",
  "org.vertigo.source",
  "org.vertigo.outcome",
  "org.vertigo.outcome.signature",
  "org.vertigo.evidence",
] as const;
export async function readRecords(
  rpcUrl: string,
  resolver: Address,
  inputName: string,
) {
  const name = normalize(inputName),
    client = createPublicClient({
      chain: sepolia,
      transport: http(rpcUrl, { timeout: 10000 }),
    });
  if ((await client.getChainId()) !== sepolia.id)
    throw new Error("ENS RPC must be Ethereum Sepolia.");
  const code = await client.getCode({ address: resolver });
  if (!code || code === "0x")
    throw new Error("No resolver code at the configured address.");
  const actualResolver = await client.getEnsResolver({ name });
  if (actualResolver.toLowerCase() !== resolver.toLowerCase())
    throw new Error(
      "Name does not resolve through the configured squad resolver.",
    );
  const values = await Promise.all(
    ENS_KEYS.map(
      async (key) =>
        [
          key,
          (await client.getEnsText({ name, key, strict: true })) ?? "",
        ] as const,
    ),
  );
  return {
    name,
    resolver,
    chainId: sepolia.id,
    records: Object.fromEntries(values),
    note: "Records resolved through the canonical Universal Resolver and matched to the configured squad resolver. Registration ownership and resolver permissions require separate checks.",
  };
}
export function buildRecordWrite(
  resolver: Address,
  inputName: string,
  key: string,
  value: string,
) {
  if (!ENS_KEYS.includes(key as (typeof ENS_KEYS)[number]))
    throw new Error("Unsupported Vertigo record key.");
  if (value.length > 4096) throw new Error("Record value is too large.");
  const name = normalize(inputName),
    dnsName = toHex(packetToBytes(name));
  return {
    chainId: sepolia.id,
    to: resolver,
    data: encodeFunctionData({
      abi: resolverAbi,
      functionName: "setText",
      args: [dnsName, key, value],
    }),
  };
}

export {
  buildPermissionChange,
  permissionInput,
  readPermission,
  checkWrite,
  verifyPermissionReceipt,
} from "./permissions";

export {
  OUTCOME_KEY,
  extendedResolverAbi,
  buildExtendedTextRead,
  decodeExtendedTextRead,
  eventOutcomeName,
  encodeOutcomeRecord,
  decodeOutcomeRecord,
} from "./outcomes";
