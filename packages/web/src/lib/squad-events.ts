import { createPublicClient, http, type Address, type Hex } from "viem";
import { sepolia } from "viem/chains";
import { lopmmEngineAbi, vertigoRegistryAbi } from "@vertigo/protocol-client/abi";
import manifest from "../../../../deployments/11155111.json";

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
  transport: http("https://ethereum-sepolia-rpc.publicnode.com", { batch: { wait: 16 }, retryCount: 3 }),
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
