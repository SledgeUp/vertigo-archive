import { createPublicClient, type Address, type Hex } from "viem";
import { sepolia } from "viem/chains";
import { lopmmEngineAbi, vertigoRegistryAbi } from "@vertigo/protocol-client/abi";
import manifest from "../../../../deployments/11155111.json";
import { readTransport } from "./rpc";

/** Read-only view of one deployed squad's events, for the globe's squad panel. */
export interface SquadEvent {
  id: number;
  text: string;
  criteriaHash: Hex;
  closesAt: number;
  /** 0 open, 1 closed, 2 resolved. */
  state: number;
  resolved: boolean;
  outcome: number;
  /** Current Yes probability (0..1) from the engine's own book, null if unavailable. */
  yes: number | null;
}

const ZERO = `0x${"00".repeat(32)}`;
const client = createPublicClient({
  chain: sepolia,
  transport: readTransport(),
  batch: { multicall: { wait: 16 } },
});

export async function readSquadEvents(engine: Address): Promise<SquadEvent[]> {
  const count = await client.readContract({ address: engine, abi: lopmmEngineAbi, functionName: "eventCount" });
  const events = await Promise.all(
    Array.from({ length: Number(count) }, async (_, id) => {
      const [info, state] = await client.readContract({
        address: engine,
        abi: lopmmEngineAbi,
        functionName: "eventInfo",
        args: [id],
      });
      if (info.criteriaHash === ZERO) return null;
      const [text, quote] = await Promise.all([
        client
          .readContract({
            address: manifest.registry as Address,
            abi: vertigoRegistryAbi,
            functionName: "eventText",
            args: [engine, id],
          })
          .catch(() => ""),
        client
          .readContract({ address: engine, abi: lopmmEngineAbi, functionName: "quote", args: [1 << id] })
          .catch(() => null),
      ]);
      return {
        id,
        text,
        criteriaHash: info.criteriaHash,
        closesAt: Number(info.closesAt),
        state,
        resolved: info.resolved,
        outcome: info.outcome,
        yes: quote?.[1] != null ? Number(quote[1]) / 1e18 : null,
      } satisfies SquadEvent;
    }),
  );
  return events.filter((e): e is SquadEvent => e !== null);
}

/** Money and activity of one squad engine, for the globe's markers and HUD. */
export interface SquadStats {
  engine: Address;
  /** Collateral held by the engine, raw 6-decimal units. */
  balanceUsdc: bigint;
  /** Outstanding maximum payouts the engine keeps covered. */
  reservedUsdc: bigint;
  openMarkets: number;
  positions: number;
}

const erc20BalanceAbi = [
  {
    type: "function",
    name: "balanceOf",
    stateMutability: "view",
    inputs: [{ name: "owner", type: "address" }],
    outputs: [{ type: "uint256" }],
  },
] as const;
const nextIdAbi = [
  { type: "function", name: "nextId", stateMutability: "view", inputs: [], outputs: [{ type: "uint256" }] },
] as const;

/** Stats for many engines in one batched read; engines that fail to read are left out. */
export async function readSquadStats(engines: Address[]): Promise<SquadStats[]> {
  const results = await Promise.allSettled(
    engines.map(async (engine) => {
      const [balanceUsdc, reservedUsdc, count, positions] = await Promise.all([
        client.readContract({
          address: manifest.collateral as Address,
          abi: erc20BalanceAbi,
          functionName: "balanceOf",
          args: [engine],
        }),
        client.readContract({ address: engine, abi: lopmmEngineAbi, functionName: "reservedUsdc" }),
        client.readContract({ address: engine, abi: lopmmEngineAbi, functionName: "eventCount" }),
        client.readContract({ address: engine, abi: lopmmEngineAbi, functionName: "positions" }),
      ]);
      const [states, nextId] = await Promise.all([
        Promise.all(
          Array.from({ length: Number(count) }, (_, id) =>
            client.readContract({ address: engine, abi: lopmmEngineAbi, functionName: "eventInfo", args: [id] }),
          ),
        ),
        client.readContract({ address: positions, abi: nextIdAbi, functionName: "nextId" }),
      ]);
      return {
        engine,
        balanceUsdc,
        reservedUsdc,
        openMarkets: states.filter(([info, state]) => info.criteriaHash !== ZERO && state === 0).length,
        positions: Number(nextId) - 1,
      } satisfies SquadStats;
    }),
  );
  return results.flatMap((r) => (r.status === "fulfilled" ? [r.value] : []));
}
