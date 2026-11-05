import { it, expect, vi, beforeEach } from "vitest";
import { decodeFunctionData, toHex } from "viem";
import { packetToBytes } from "viem/ens";
import { buildRecordWrite, resolverAbi, readRecords, ENS_KEYS } from "./index";
const client = vi.hoisted(() => ({
  getChainId: vi.fn(),
  getCode: vi.fn(),
  getEnsResolver: vi.fn(),
  getEnsText: vi.fn(),
}));
vi.mock("viem", async (original) => ({
  ...(await original<typeof import("viem")>()),
  createPublicClient: () => client,
}));
const resolver = "0x0000000000000000000000000000000000000001";
beforeEach(() => {
  vi.clearAllMocks();
  client.getChainId.mockResolvedValue(11155111);
  client.getCode.mockResolvedValue("0x1234");
  client.getEnsResolver.mockResolvedValue(resolver);
  client.getEnsText.mockResolvedValue("record-value");
});
it("uses DNS-encoded names for V2 setters rather than namehash", () => {
  const request = buildRecordWrite(
    "0x0000000000000000000000000000000000000001",
    "squad.example.eth",
    "org.vertigo.evidence",
    "ipfs://evidence",
  );
  const decoded = decodeFunctionData({ abi: resolverAbi, data: request.data });
  expect(decoded.functionName).toBe("setText");
  expect(decoded.args?.[0]).toBe(toHex(packetToBytes("squad.example.eth")));
  expect(request.chainId).toBe(11155111);
});
it("rejects unrelated record keys", () => {
  expect(() =>
    buildRecordWrite(
      "0x0000000000000000000000000000000000000001",
      "x.eth",
      "avatar",
      "arbitrary",
    ),
  ).toThrow(/Unsupported/);
});

it("reads text through universal resolution after matching the configured resolver", async () => {
  const result = await readRecords(
    "https://rpc.invalid",
    resolver,
    "squad.example.eth",
  );
  expect(client.getEnsResolver).toHaveBeenCalledWith({
    name: "squad.example.eth",
  });
  expect(client.getEnsText).toHaveBeenCalledTimes(ENS_KEYS.length);
  expect(client.getEnsText).toHaveBeenCalledWith({
    name: "squad.example.eth",
    key: "org.vertigo.chain",
    strict: true,
  });
  expect(result.records["org.vertigo.chain"]).toBe("record-value");
});
it("rejects a name whose actual resolver differs from the configured instance", async () => {
  client.getEnsResolver.mockResolvedValue(
    "0x0000000000000000000000000000000000000002",
  );
  await expect(
    readRecords("https://rpc.invalid", resolver, "squad.example.eth"),
  ).rejects.toThrow(/configured squad resolver/);
  expect(client.getEnsText).not.toHaveBeenCalled();
});
it("rejects wrong-chain reads before contacting ENS", async () => {
  client.getChainId.mockResolvedValue(1);
  await expect(
    readRecords("https://rpc.invalid", resolver, "squad.example.eth"),
  ).rejects.toThrow(/Sepolia/);
  expect(client.getEnsResolver).not.toHaveBeenCalled();
});
