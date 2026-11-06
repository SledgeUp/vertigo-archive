import {
  encodeFunctionData,
  decodeAbiParameters,
  parseAbi,
  namehash,
  isAddress,
  zeroAddress,
  type Address,
  type Hex,
} from "viem";
import { normalize, packetToBytes } from "viem/ens";
import { toHex } from "viem";
export const OUTCOME_KEY = "org.vertigo.outcome";
export const extendedResolverAbi = parseAbi([
  "function resolve(bytes name,bytes data) view returns (bytes)",
]);
const textAbi = parseAbi([
  "function text(bytes32 node,string key) view returns (string)",
]);
/** ENSIP-10: the DNS name, not the inner node parameter, selects the records. */
export function buildExtendedTextRead(
  resolver: Address,
  name: string,
  key: string,
) {
  const normalized = normalize(name);
  return {
    to: resolver,
    data: encodeFunctionData({
      abi: extendedResolverAbi,
      functionName: "resolve",
      args: [
        toHex(packetToBytes(normalized)),
        encodeFunctionData({
          abi: textAbi,
          functionName: "text",
          args: [namehash(normalized), key],
        }),
      ],
    }),
  };
}
/** Decode raw eth_call returndata: outer bytes, then inner ABI-encoded string. */
export function decodeExtendedTextRead(data: Hex) {
  const [inner] = decodeAbiParameters([{ type: "bytes" }], data);
  return decodeAbiParameters([{ type: "string" }], inner)[0];
}
export function eventOutcomeName(
  squadName: string,
  eventId: number,
  expectedSquadNode?: Hex,
) {
  if (!Number.isInteger(eventId) || eventId < 0 || eventId > 7)
    throw Error("Event ID must be 0–7.");
  const squad = normalize(squadName);
  if (expectedSquadNode && namehash(squad) !== expectedSquadNode)
    throw Error("Squad name does not match the factory ENS node.");
  return `event${eventId}.${squad}`;
}
export interface OutcomeRecord {
  engine: Address;
  eventId: number;
  outcome: "YES" | "NO";
  evidence: string;
}
/** Wire format only. A text record is not proof of proposer authorization. */
export function encodeOutcomeRecord(record: OutcomeRecord) {
  if (
    !isAddress(record.engine) ||
    record.engine.toLowerCase() === zeroAddress ||
    !Number.isInteger(record.eventId) ||
    record.eventId < 0 ||
    record.eventId > 7 ||
    !["YES", "NO"].includes(record.outcome) ||
    !/^(https:\/\/|ipfs:\/\/|ar:\/\/)[!-~]+$/.test(record.evidence) ||
    /[;]/.test(record.evidence)
  )
    throw Error(
      "Invalid outcome record. Use Yes/No and an ASCII evidence URI without semicolons.",
    );
  const payload = `v1;engine=${record.engine.toLowerCase()};event=${record.eventId};outcome=${record.outcome};evidence=${record.evidence}`;
  if (payload.length > 256)
    throw Error("Outcome record exceeds 256 ASCII bytes.");
  return payload;
}
export function decodeOutcomeRecord(
  payload: string,
  expected?: { engine: Address; eventId: number },
): OutcomeRecord {
  const m =
    /^v1;engine=(0x[0-9a-f]{40});event=([0-7]);outcome=(YES|NO);evidence=([!-~]+)$/.exec(
      payload,
    );
  if (!m) throw Error("Invalid outcome record format.");
  const record = {
    engine: m[1] as Address,
    eventId: Number(m[2]),
    outcome: m[3] as "YES" | "NO",
    evidence: m[4]!,
  };
  if (encodeOutcomeRecord(record) !== payload)
    throw Error("Noncanonical outcome record.");
  if (
    expected &&
    (record.engine !== expected.engine.toLowerCase() ||
      record.eventId !== expected.eventId)
  )
    throw Error("Outcome record targets another engine or event.");
  return record;
}
