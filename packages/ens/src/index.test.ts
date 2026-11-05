import { it, expect } from "vitest";
import { decodeFunctionData, toHex } from "viem";
import { packetToBytes } from "viem/ens";
import { buildRecordWrite, resolverAbi } from "./index";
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
