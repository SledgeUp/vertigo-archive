import { VertigoError } from "@vertigo/interfaces";
import {
  createPublicClient,
  http,
  parseAbi,
  encodeFunctionData,
  isAddress,
  zeroAddress,
  keccak256,
  stringToHex,
  type Address,
  type Hex,
} from "viem";
import { normalize } from "viem/ens";
import { sepolia } from "viem/chains";
import { buildRecordWrite, ENS_KEYS } from "./index";
export const TEXT_ROLE = 1n << 4n;
export const permissionAbi = parseAbi([
  "function grantSetterRoles(bytes setter,address account) returns (bool)",
  "function revokeRoles(uint256 resource,uint256 roleBitmap,address account) returns (bool)",
  "function roles(uint256 resource,address account) view returns (uint256)",
  "function hasRoles(uint256 resource,uint256 roleBitmap,address account) view returns (bool)",
]);
export function permissionInput(
  name: string,
  parent: string,
  delegate: Address,
  key: string,
) {
  if (
    typeof name !== "string" ||
    typeof parent !== "string" ||
    typeof key !== "string"
  )
    throw new VertigoError(
      "INVALID_ENS_PERMISSION",
      "Name, parent and record key are required.",
    );
  const normalized = normalize(name),
    root = normalize(parent);
  if (normalized !== root && !normalized.endsWith(`.${root}`))
    throw new VertigoError(
      "INVALID_ENS_PERMISSION",
      "Name is outside the configured ENS namespace.",
    );
  if (
    typeof delegate !== "string" ||
    !isAddress(delegate) ||
    delegate === zeroAddress
  )
    throw new VertigoError(
      "INVALID_ENS_PERMISSION",
      "Enter a nonzero delegate wallet address.",
    );
  if (!ENS_KEYS.includes(key as (typeof ENS_KEYS)[number]))
    throw new VertigoError(
      "INVALID_ENS_PERMISSION",
      "Unsupported Vertigo record key.",
    );
  return { name: normalized, resource: BigInt(keccak256(stringToHex(key))) };
}
export function buildPermissionChange(
  resolver: Address,
  name: string,
  parent: string,
  delegate: Address,
  key: string,
  action: "grant" | "revoke",
) {
  const input = permissionInput(name, parent, delegate, key);
  if (action !== "grant" && action !== "revoke")
    throw new VertigoError("INVALID_ENS_PERMISSION", "Choose grant or revoke.");
  const data =
    action === "grant"
      ? encodeFunctionData({
          abi: permissionAbi,
          functionName: "grantSetterRoles",
          args: [
            buildRecordWrite(resolver, input.name, key, "").data,
            delegate,
          ],
        })
      : encodeFunctionData({
          abi: permissionAbi,
          functionName: "revokeRoles",
          args: [input.resource, TEXT_ROLE, delegate],
        });
  return {
    chainId: sepolia.id,
    to: resolver,
    data,
    action,
    name: input.name,
    delegate,
    key,
    scope: "This text key on every name served by this resolver.",
  };
}
export async function readPermission(
  rpc: string,
  resolver: Address,
  name: string,
  parent: string,
  delegate: Address,
  key: string,
  actor: Address,
) {
  const input = permissionInput(name, parent, delegate, key);
  const client = createPublicClient({
    chain: sepolia,
    transport: http(rpc, { timeout: 15000 }),
  });
  if ((await client.getChainId()) !== sepolia.id)
    throw new VertigoError(
      "INVALID_ENS_PERMISSION",
      "ENS RPC must be Ethereum Sepolia.",
    );
  const actual = await client.getEnsResolver({ name: input.name });
  if (actual.toLowerCase() !== resolver.toLowerCase())
    throw new VertigoError(
      "INVALID_ENS_PERMISSION",
      "Name is not served by the configured resolver.",
    );
  const [scoped, root, canManage, delegateCanManage] = await Promise.all([
    client.readContract({
      address: resolver,
      abi: permissionAbi,
      functionName: "roles",
      args: [input.resource, delegate],
    }),
    client.readContract({
      address: resolver,
      abi: permissionAbi,
      functionName: "roles",
      args: [0n, delegate],
    }),
    client.readContract({
      address: resolver,
      abi: permissionAbi,
      functionName: "hasRoles",
      args: [input.resource, TEXT_ROLE << 128n, actor],
    }),
    client.readContract({
      address: resolver,
      abi: permissionAbi,
      functionName: "hasRoles",
      args: [input.resource, TEXT_ROLE << 128n, delegate],
    }),
  ]);
  return {
    name: input.name,
    resolver,
    delegate,
    key,
    scoped: !!(scoped & TEXT_ROLE),
    root: !!(root & TEXT_ROLE),
    canWrite: !!((scoped | root) & TEXT_ROLE),
    canManage,
    delegateCanManage: !!delegateCanManage,
    scope: "This text key on every name served by this resolver.",
  };
}
export async function checkWrite(
  rpc: string,
  resolver: Address,
  name: string,
  parent: string,
  delegate: Address,
  key: string,
  value: string,
) {
  permissionInput(name, parent, delegate, key);
  const client = createPublicClient({
    chain: sepolia,
    transport: http(rpc, { timeout: 15000 }),
  });
  const tx = buildRecordWrite(resolver, name, key, value);
  try {
    await client.call({ account: delegate, to: tx.to, data: tx.data });
    return { allowed: true, broadcast: false };
  } catch (error) {
    const e = error as { shortMessage?: string; details?: string };
    if (!/revert/i.test(`${e.shortMessage ?? ""} ${e.details ?? ""}`))
      throw error;
    return {
      allowed: false,
      broadcast: false,
      reason: "The resolver reverted this write.",
    };
  }
}
export async function verifyPermissionReceipt(
  rpc: string,
  resolver: Address,
  expected: { to: Address; data: Hex },
  sender: Address,
  hash: Hex,
) {
  if (!/^0x[0-9a-fA-F]{64}$/.test(hash))
    throw new VertigoError(
      "INVALID_ENS_PERMISSION",
      "Invalid transaction hash.",
    );
  const c = createPublicClient({ chain: sepolia, transport: http(rpc) });
  if ((await c.getChainId()) !== sepolia.id)
    throw new VertigoError("INVALID_ENS_PERMISSION", "Expected Sepolia.");
  const [tx, receipt] = await Promise.all([
    c.getTransaction({ hash }),
    c.getTransactionReceipt({ hash }),
  ]);
  if (
    receipt.status !== "success" ||
    tx.from.toLowerCase() !== sender.toLowerCase() ||
    tx.to?.toLowerCase() !== resolver.toLowerCase() ||
    tx.input.toLowerCase() !== expected.data.toLowerCase()
  )
    throw new VertigoError(
      "INVALID_ENS_PERMISSION",
      "Receipt does not match this successful wallet action.",
    );
  return {
    hash,
    blockNumber: receipt.blockNumber.toString(),
    chainId: sepolia.id,
    sender,
    resolver,
    status: receipt.status,
  };
}
