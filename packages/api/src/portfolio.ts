import type { Address } from "viem";
import type { LiveService } from "./live";
/** Scan all factory squads with bounded concurrency; keep partial failures explicit. */
export async function readPortfolio(live: LiveService, wallet: Address) {
  await live.squads();
  const engines = live.engines();
  const positions: any[] = [],
    failedSquads: string[] = [];
  let index = 0;
  async function worker() {
    while (index < engines.length) {
      const squad = engines[index++]!;
      const collected: any[] = [];
      try {
        let cursor: number | null = 1;
        while (cursor !== null) {
          const page = await live.positions(squad.id, wallet, cursor);
          collected.push(
            ...page.positions.map((p: any) => ({
              ...p,
              squadName: squad.name,
            })),
          );
          cursor = page.nextCursor;
        }
        positions.push(...collected);
      } catch {
        failedSquads.push(squad.name);
      }
    }
  }
  await Promise.all([worker(), worker()]);
  return {
    positions,
    failedSquads,
    openCount: positions.filter((p) => p.status === "open").length,
  };
}
