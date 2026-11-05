import { expect, it, vi, beforeEach } from "vitest";
import { decodeFunctionData, keccak256, stringToHex } from "viem";
import {
  buildPermissionChange,
  permissionInput,
  permissionAbi,
  TEXT_ROLE,
  readPermission,
  checkWrite,
  verifyPermissionReceipt,
} from "./permissions";
import { resolverAbi } from "./index";
const resolver = "0x0000000000000000000000000000000000000001",
  delegate = "0x0000000000000000000000000000000000000002";
it("grants only a text-key setter, with a DNS name and no admin bitmap", () => {
  const tx = buildPermissionChange(
    resolver,
    "mumbai.example.eth",
    "example.eth",
    delegate,
    "org.vertigo.evidence",
    "grant",
  );
  const call = decodeFunctionData({ abi: permissionAbi, data: tx.data });
  expect(call.functionName).toBe("grantSetterRoles");
  const setter = decodeFunctionData({
    abi: resolverAbi,
    data: call.args![0] as `0x${string}`,
  });
  expect(setter.functionName).toBe("setText");
  expect(setter.args?.[1]).toBe("org.vertigo.evidence");
  expect(call.args?.[1]).toBe(delegate);
  expect(tx.chainId).toBe(11155111);
});
it("revokes the exact key resource and regular text role", () => {
  const tx = buildPermissionChange(
    resolver,
    "mumbai.example.eth",
    "example.eth",
    delegate,
    "org.vertigo.evidence",
    "revoke",
  );
  const call = decodeFunctionData({ abi: permissionAbi, data: tx.data });
  expect(call.functionName).toBe("revokeRoles");
  expect(call.args).toEqual([
    BigInt(keccak256(stringToHex("org.vertigo.evidence"))),
    TEXT_ROLE,
    delegate,
  ]);
});
it("rejects namespace lookalikes, zero delegates, unsupported keys and actions", () => {
  for (const name of [
    "other.eth",
    "example.eth.attacker.eth",
    "fakeexample.eth",
  ])
    expect(() =>
      permissionInput(name, "example.eth", delegate, "org.vertigo.evidence"),
    ).toThrow(/namespace/);
  expect(() =>
    permissionInput(
      "example.eth",
      "example.eth",
      "0x0000000000000000000000000000000000000000",
      "org.vertigo.evidence",
    ),
  ).toThrow(/nonzero/);
  expect(() =>
    permissionInput("example.eth", "example.eth", delegate, "avatar"),
  ).toThrow(/Unsupported/);
  expect(() =>
    buildPermissionChange(
      resolver,
      "example.eth",
      "example.eth",
      delegate,
      "org.vertigo.evidence",
      "root" as never,
    ),
  ).toThrow(/grant or revoke/);
});

const rpc = vi.hoisted(() => ({
  getChainId: vi.fn(),
  getEnsResolver: vi.fn(),
  readContract: vi.fn(),
  call: vi.fn(),
  getTransaction: vi.fn(),
  getTransactionReceipt: vi.fn(),
}));
vi.mock("viem", async (original) => ({
  ...(await original<typeof import("viem")>()),
  createPublicClient: () => rpc,
}));
beforeEach(() => {
  vi.resetAllMocks();
  rpc.getChainId.mockResolvedValue(11155111);
  rpc.getEnsResolver.mockResolvedValue(resolver);
});
it("reports broader access after a scoped grant is removed", async () => {
  rpc.readContract
    .mockResolvedValueOnce(0n)
    .mockResolvedValueOnce(TEXT_ROLE)
    .mockResolvedValueOnce(true);
  expect(
    await readPermission(
      "rpc",
      resolver,
      "example.eth",
      "example.eth",
      delegate,
      "org.vertigo.evidence",
      resolver,
    ),
  ).toMatchObject({
    scoped: false,
    root: true,
    canWrite: true,
    canManage: true,
  });
});
it("does not classify a network failure as a permission denial", async () => {
  rpc.call.mockRejectedValue(new Error("network unavailable"));
  await expect(
    checkWrite(
      "rpc",
      resolver,
      "example.eth",
      "example.eth",
      delegate,
      "org.vertigo.evidence",
      "x",
    ),
  ).rejects.toThrow(/network/);
  rpc.call.mockRejectedValue({ shortMessage: "execution reverted" });
  expect(
    await checkWrite(
      "rpc",
      resolver,
      "example.eth",
      "example.eth",
      delegate,
      "org.vertigo.evidence",
      "x",
    ),
  ).toMatchObject({ allowed: false, broadcast: false });
});
it("rejects receipts with wrong sender, destination, calldata or failed status", async () => {
  const hash = ("0x" + "12".repeat(32)) as `0x${string}`;
  rpc.getTransactionReceipt.mockResolvedValue({
    status: "success",
    blockNumber: 1n,
  });
  const tx = { from: delegate, to: resolver, input: "0x1234" };
  for (const bad of [
    { ...tx, from: resolver },
    { ...tx, to: delegate },
    { ...tx, input: "0x5678" },
  ]) {
    rpc.getTransaction.mockResolvedValue(bad);
    await expect(
      verifyPermissionReceipt(
        "rpc",
        resolver,
        { to: resolver, data: "0x1234" },
        delegate,
        hash,
      ),
    ).rejects.toThrow(/Receipt/);
  }
  rpc.getTransaction.mockResolvedValue(tx);
  rpc.getTransactionReceipt.mockResolvedValue({ status: "reverted" });
  await expect(
    verifyPermissionReceipt(
      "rpc",
      resolver,
      { to: resolver, data: "0x1234" },
      delegate,
      hash,
    ),
  ).rejects.toThrow(/Receipt/);
});
