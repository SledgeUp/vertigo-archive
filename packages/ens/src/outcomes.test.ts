import { it, expect } from "vitest";
import { encodeAbiParameters, namehash, decodeFunctionData } from "viem";
import {
  eventOutcomeName,
  encodeOutcomeRecord,
  decodeOutcomeRecord,
  buildExtendedTextRead,
  decodeExtendedTextRead,
  extendedResolverAbi,
} from "./outcomes";
const engine = "0xe527Fe4c9c0A3967f613AA80B7861A366DA54338" as const;
it("binds event DNS names to the factory node", () => {
  expect(
    eventOutcomeName(
      "mumbai.vertigo-mumbai-2026.eth",
      2,
      namehash("mumbai.vertigo-mumbai-2026.eth"),
    ),
  ).toBe("event2.mumbai.vertigo-mumbai-2026.eth");
  expect(() => eventOutcomeName("other.eth", 2, namehash("squad.eth"))).toThrow(
    /factory/,
  );
  expect(() => eventOutcomeName("squad.eth", 8)).toThrow();
});
it("encodes canonical records and rejects wrong targets, ambiguous delimiters and invalid evidence", () => {
  const r = {
    engine,
    eventId: 2,
    outcome: "YES" as const,
    evidence: "ipfs://bafyproof",
  };
  const p = encodeOutcomeRecord(r);
  expect(decodeOutcomeRecord(p, { engine, eventId: 2 })).toEqual({
    ...r,
    engine: engine.toLowerCase(),
  });
  expect(() => decodeOutcomeRecord(p, { engine, eventId: 1 })).toThrow(
    /another/,
  );
  expect(() =>
    encodeOutcomeRecord({ ...r, evidence: "https://x.test/a;b" }),
  ).toThrow();
  expect(() =>
    encodeOutcomeRecord({
      ...r,
      evidence: "https://x.test/" + "x".repeat(256),
    }),
  ).toThrow(/256/);
  expect(() => decodeOutcomeRecord(p.replace("YES", "VOID"))).toThrow();
  expect(() => decodeOutcomeRecord(p + "\n")).toThrow();
});
it("builds ENSIP-10 calls and decodes both ABI layers", () => {
  const tx = buildExtendedTextRead(
    engine,
    "event2.squad.eth",
    "org.vertigo.outcome",
  );
  const call = decodeFunctionData({ abi: extendedResolverAbi, data: tx.data });
  expect(call.functionName).toBe("resolve");
  const inner = encodeAbiParameters([{ type: "string" }], ["proof"]);
  const outer = encodeAbiParameters([{ type: "bytes" }], [inner]);
  expect(decodeExtendedTextRead(outer)).toBe("proof");
});
