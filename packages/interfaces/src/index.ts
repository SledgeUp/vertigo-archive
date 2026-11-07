export const SCHEMA_VERSION = "0.1.0" as const;
export const SEPOLIA_CHAIN_ID = 11155111;
export type Address = `0x${string}`;
export type Mode = "fixture" | "live";
export type Outcome = 0 | 1 | 2;
export type EventState = 0 | 1 | 2;
export interface MarketEvent {
  id: number;
  engineId: string;
  question: string;
  description: string;
  cluster: "Prices" | "Ethereum" | "Squad";
  source: string;
  probability: string;
  state: EventState;
  outcome: Outcome | null;
  closesAt: number;
  resolver: string;
}
export interface Engine {
  id: string;
  address: Address | null;
  name: string;
  ensName: string | null;
  chainId: number;
}
export interface Leg {
  eventId: number;
  yes: boolean;
}
export interface Quote {
  schemaVersion: typeof SCHEMA_VERSION;
  id: string;
  mode: Mode;
  engineId: string;
  engineAddress: Address | null;
  chainId: number;
  stateVersion: string;
  legs: Leg[];
  mask: number;
  side: number;
  currentProbability: string;
  effectiveTarget: string;
  premium: string;
  fee: string;
  total: string;
  budget: string;
  expiresAt: number;
  payoutTable: {
    pattern: number;
    label: string;
    payout: string;
    net: string;
  }[];
  warnings: string[];
}
export interface Position {
  id: string;
  mode: Mode;
  engineId: string;
  owner: Address;
  quote: Quote;
  createdAt: number;
  claimed: boolean;
  payout: string | null;
  transactionHash: Address | null;
}
export interface Squad {
  id: string;
  name: string;
  ensName: string | null;
  engineId: string;
  members: { name: string; role: string }[];
  funding: string;
  fundingMode: "fixture" | "onchain";
}
export interface Config {
  mode: Mode;
  schemaVersion: typeof SCHEMA_VERSION;
  publicChainId: number;
  engines: Engine[];
  world: {
    configured: boolean;
    verificationRequired?: boolean;
    appId: string | null;
    environment: "staging" | "sandbox" | "production";
    action: string;
  };
  ens: { configured: boolean; parentName: string | null };
  protocolReady: boolean;
}
export interface CapacityVoucher {
  poolId: Address;
  humanId: Address;
  wallet: Address;
  tier: number;
  epoch: string;
  maxSpend: string;
  expiresAt: string;
  nonce: string;
}
export const capacityTypes = {
  CapacityVoucher: [
    { name: "poolId", type: "bytes32" },
    { name: "humanId", type: "bytes32" },
    { name: "wallet", type: "address" },
    { name: "tier", type: "uint8" },
    { name: "epoch", type: "uint64" },
    { name: "maxSpend", type: "uint256" },
    { name: "expiresAt", type: "uint64" },
    { name: "nonce", type: "uint256" },
  ],
} as const;
export interface ProtocolProvider {
  readonly mode: Mode;
  engines(): Promise<Engine[]>;
  markets(engineId: string): Promise<MarketEvent[]>;
  quote(engineId: string, legs: Leg[], budget: string): Promise<Quote>;
  trade(owner: Address, quoteId: string): Promise<Position>;
  positions(owner: Address): Promise<Position[]>;
  claim(owner: Address, id: string): Promise<Position>;
}
export class VertigoError extends Error {
  constructor(
    public code: string,
    message: string,
    public status = 400,
  ) {
    super(message);
  }
}
export function parseUnits(value: string, decimals = 6): bigint {
  if (!Number.isInteger(decimals) || decimals < 0 || decimals > 18)
    throw new Error("Invalid decimals");
  if (!/^(0|[1-9]\d*)(\.\d+)?$/.test(value) || value.length > 100)
    throw new VertigoError(
      "INVALID_AMOUNT",
      "Enter a positive decimal amount.",
    );
  const [whole, frac = ""] = value.split(".");
  if (frac.length > decimals)
    throw new VertigoError(
      "INVALID_AMOUNT",
      `Use at most ${decimals} decimal places.`,
    );
  return (
    BigInt(whole!) * 10n ** BigInt(decimals) +
    BigInt(frac.padEnd(decimals, "0") || "0")
  );
}
export function formatUnits(value: bigint, decimals = 6): string {
  const negative = value < 0n;
  const n = negative ? -value : value;
  const base = 10n ** BigInt(decimals);
  const fraction = (n % base)
    .toString()
    .padStart(decimals, "0")
    .replace(/0+$/, "");
  return `${negative ? "-" : ""}${n / base}${fraction ? "." + fraction : ""}`;
}
export function validateLegs(legs: Leg[]): Leg[] {
  if (!Array.isArray(legs) || legs.length < 1 || legs.length > 3)
    throw new VertigoError("INVALID_LEGS", "Choose one to three events.");
  if (
    legs.some(
      (l) =>
        !l ||
        typeof l !== "object" ||
        !Number.isInteger(l.eventId) ||
        l.eventId < 0 ||
        l.eventId > 11 ||
        typeof l.yes !== "boolean",
    )
  )
    throw new VertigoError("INVALID_LEGS", "Invalid event selection.");
  if (new Set(legs.map((l) => l.eventId)).size !== legs.length)
    throw new VertigoError("INVALID_LEGS", "An event may appear only once.");
  return [...legs].sort((a, b) => a.eventId - b.eventId);
}

// Protocol scaffold compatibility. Contract ABI/signing review remains outstanding.
export const INTERFACE_VERSION = "0.1.0-draft" as const;
export const WAD = 10n ** 18n;
export const COLLATERAL_DECIMALS = 6 as const;
export const EventState = { Open: 0, Closed: 1, Resolved: 2 } as const;
export const EventOutcome = { No: 0, Yes: 1, Void: 2 } as const;
export type EventOutcome = (typeof EventOutcome)[keyof typeof EventOutcome];
export type ResolutionState =
  | { state: typeof EventState.Open | typeof EventState.Closed }
  | { state: typeof EventState.Resolved; outcome: EventOutcome };
