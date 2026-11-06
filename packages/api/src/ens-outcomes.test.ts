import { it, expect, vi, afterEach } from "vitest";
import { hashTypedData } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { ensOutcomeTypedData } from "@vertigo/protocol-client/engine";
import { EnsOutcomes } from "./ens-outcomes";
const mocks = vi.hoisted(() => ({ preview: vi.fn() }));
vi.mock("@vertigo/protocol-client/engine", async (original) => ({
  ...(await original<typeof import("@vertigo/protocol-client/engine")>()),
  previewEnsProposal: mocks.preview,
}));
afterEach(() => vi.restoreAllMocks());
const account = privateKeyToAccount(("0x" + "11".repeat(32)) as `0x${string}`);
const address = "0x0000000000000000000000000000000000000001",
  other = "0x0000000000000000000000000000000000000002";
const context = {
  chainId: 11155111,
  resolver: address,
  engine: address,
  eventId: 0,
  dnsName: "0x00" as const,
  eventNode: ("0x" + "22".repeat(32)) as `0x${string}`,
  criteriaHash: ("0x" + "33".repeat(32)) as `0x${string}`,
  closesAt: 1000n,
  maxDeadline: 1600n,
  proposer: account.address,
  phase: "open" as const,
} as const;
function setup() {
  const client = {
    readContract: vi.fn(),
    verifyTypedData: vi.fn().mockResolvedValue(true),
    call: vi.fn(),
  };
  const service = new EnsOutcomes({
    client,
    manifest: { voteResolver: address },
  } as any);
  vi.spyOn(service, "context").mockResolvedValue({
    supported: true,
    context,
    vote: { phase: "open" },
    recordResolver: other,
    now: 1200n,
  } as any);
  client.readContract.mockImplementation(async () =>
    hashTypedData(ensOutcomeTypedData(context, payload, 1600n)),
  );
  return { service, client };
}
const session = { id: "s", wallet: account.address, expiresAt: 9999999999 };
const body = {
  engineId: "mumbai",
  eventId: 0,
  outcome: "YES",
  evidence: "ipfs://test",
};
const payload = `v1;engine=${address};event=0;outcome=YES;evidence=ipfs://test`;
it("rejects a different proposer before signing or preparing writes", async () => {
  const { service, client } = setup();
  await expect(
    service.prepare({ ...session, wallet: other }, body),
  ).rejects.toMatchObject({ code: "NOT_PROPOSER" });
  expect(client.readContract).not.toHaveBeenCalled();
});
it("binds publication to the current signature schema and canonical resolver", async () => {
  const { service } = setup();
  const prepared = await service.prepare(session, body);
  expect(prepared.payload).toBe(payload);
  expect(prepared.records).toEqual([]);
  const signature = await account.signTypedData(
    ensOutcomeTypedData(context, payload, 1600n),
  );
  const result = await service.prepare(session, { ...body, signature });
  expect(result.records).toHaveLength(2);
  expect(result.records.map((r: any) => r.transaction.to)).toEqual([
    other,
    other,
  ]);
  expect(result.records[1].value).toBe(
    `v1;deadline=1600;signature=${signature}`,
  );
});
it("rejects schema mismatches and invalid signatures", async () => {
  const { service, client } = setup();
  client.readContract.mockResolvedValue("0x00");
  await expect(service.prepare(session, body)).rejects.toMatchObject({
    code: "SIGNATURE_SCHEMA_MISMATCH",
  });
  client.readContract.mockResolvedValue(
    hashTypedData(ensOutcomeTypedData(context, payload, 1600n)),
  );
  client.verifyTypedData.mockResolvedValue(false);
  await expect(
    service.prepare(session, { ...body, signature: "0xab" }),
  ).rejects.toMatchObject({ code: "INVALID_SIGNATURE" });
});
it("refuses publication outside the proposal window", async () => {
  const { service } = setup();
  vi.mocked(service.context).mockResolvedValue({
    supported: true,
    context,
    vote: { phase: "open" },
    recordResolver: other,
    now: 1601n,
  } as any);
  await expect(service.prepare(session, body)).rejects.toMatchObject({
    code: "OUTSIDE_PROPOSAL_WINDOW",
  });
});
it("requires an exact reviewed hash and a successful contract preview before import", async () => {
  const { service, client } = setup();
  await expect(service.submit(session, body)).rejects.toMatchObject({
    code: "REVIEW_REQUIRED",
  });
  const hash = "0x" + "44".repeat(32);
  mocks.preview.mockResolvedValue({ ok: false, reason: "BadSignature" });
  await expect(
    service.submit(session, { ...body, payloadHash: hash }),
  ).rejects.toMatchObject({ code: "ENS_PREVIEW_FAILED" });
  mocks.preview.mockResolvedValue({
    ok: true,
    snapshot: { payloadHash: "0x" + "55".repeat(32) },
  });
  await expect(
    service.submit(session, { ...body, payloadHash: hash }),
  ).rejects.toMatchObject({ code: "ENS_RECORD_CHANGED" });
  expect(client.call).not.toHaveBeenCalled();
  mocks.preview.mockResolvedValue({
    ok: true,
    snapshot: { payloadHash: hash },
  });
  await service.submit(session, { ...body, payloadHash: hash });
  expect(client.call).toHaveBeenCalledWith(
    expect.objectContaining({ account: account.address, to: address }),
  );
});

it("allows signed publication before close but keeps importing dependent on live preview", async () => {
  const { service } = setup();
  vi.mocked(service.context).mockResolvedValue({
    supported: true,
    context,
    vote: { phase: "open" },
    recordResolver: other,
    now: 900n,
  } as any);
  const prepared = await service.prepare(session, body);
  expect(prepared.payload).toBe(payload);
  mocks.preview.mockResolvedValue({ ok: false, reason: "OutsideWindow" });
  await expect(
    service.submit(session, { ...body, payloadHash: "0x" + "44".repeat(32) }),
  ).rejects.toMatchObject({ code: "ENS_PREVIEW_FAILED" });
});
