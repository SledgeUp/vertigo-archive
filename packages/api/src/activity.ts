import {
  readActivity,
  type ActivityItem,
} from "@vertigo/protocol-client/engine";
import { VertigoError } from "@vertigo/interfaces";
import { isAddress } from "viem";
import { LiveService, wire } from "./live";

export function activityPage(
  items: ActivityItem[],
  from: bigint,
  beforeLog: number,
  to: bigint,
  deployed: bigint,
) {
  const sorted = items
    .filter((i) => i.blockNumber < to || i.logIndex < beforeLog)
    .sort((a, b) =>
      a.blockNumber === b.blockNumber
        ? b.logIndex - a.logIndex
        : a.blockNumber > b.blockNumber
          ? -1
          : 1,
    );
  const page = sorted.slice(0, 30),
    last = page.at(-1);
  return wire({
    items: page,
    fromBlock: from,
    toBlock: to,
    nextCursor:
      sorted.length > 30 && last
        ? `${last.blockNumber}:${last.logIndex}`
        : from > deployed
          ? `${from - 1n}:2147483647`
          : null,
  });
}
export class ActivityService {
  private cache = new Map<string, { until: number; value: any }>();
  constructor(readonly live: LiveService) {}
  async read(engineId: string, cursor?: string) {
    if (cursor && !/^\d{1,16}:\d{1,10}$/.test(cursor))
      throw new VertigoError("INVALID_CURSOR", "Invalid history cursor.");
    const key = `${engineId}:${cursor || "latest"}`;
    const cached = this.cache.get(key);
    if (cached && cached.until > Date.now()) return cached.value;
    await this.live.ready(engineId);
    const latest = await this.live.client.getBlockNumber({ cacheTime: 0 });
    const head = latest > 2n ? latest - 2n : 0n;
    const deployed = BigInt(this.live.manifest.deployedAtBlock);
    const to = cursor ? BigInt(cursor.split(":")[0]!) : head;
    const beforeLog = cursor ? Number(cursor.split(":")[1]) : 2147483647;
    if (to > head || to < deployed || beforeLog > 2147483647)
      throw new VertigoError(
        "INVALID_CURSOR",
        "History cursor is outside the confirmed deployment range. Refresh history.",
      );
    const from = to - 1999n > deployed ? to - 1999n : deployed;
    const resolver = this.live.manifest.voteResolver;
    const items = await readActivity(
      this.live.client,
      this.live.engine(engineId),
      {
        fromBlock: from,
        toBlock: to,
        chunk: 500n,
        voteResolver:
          typeof resolver === "string" && isAddress(resolver)
            ? resolver
            : undefined,
      },
    );
    const value = {
      ...activityPage(items, from, beforeLog, to, deployed),
      engineId,
      confirmations: 2,
    };
    if (this.cache.size >= 32)
      this.cache.delete(this.cache.keys().next().value!);
    this.cache.set(key, { until: Date.now() + 15000, value });
    return value;
  }
}
