import { randomUUID } from "node:crypto";
import {
  type ProtocolProvider,
  type Engine,
  type MarketEvent,
  type Leg,
  type Quote,
  type Position,
  type Address,
  SCHEMA_VERSION,
  parseUnits,
  formatUnits,
  validateLegs,
  VertigoError,
} from "@vertigo/interfaces";
import fixtureData from "../../protocol-client/src/fresh-book-fixtures.json";
import type { DocumentStore } from "./store";
const fixtures = fixtureData as Record<
  string,
  { target: string; premiumRaw: string; payoutsRaw: string[] }
>;
export const DEMO_WALLET: Address =
  "0x000000000000000000000000000000000000dEaD";
const questions = [
  ["Is ETH higher at the observation block?", "Prices", "Chainlink ETH / USD"],
  ["Is BTC higher at the observation block?", "Prices", "Chainlink BTC / USD"],
  ["Does ETH outperform BTC?", "Prices", "Relative price change"],
  ["Does Ethereum base fee increase?", "Ethereum", "Ethereum block header"],
  [
    "Does transaction count increase?",
    "Ethereum",
    "Ethereum transaction count",
  ],
  ["Can we pitch Vertigo in three minutes?", "Squad", "Named witness · DEMO"],
  [
    "Can the squad complete a five-minute demo?",
    "Squad",
    "Separate reference position · DEMO",
  ],
  ["Will three people attend our demo?", "Squad", "Named witness · DEMO"],
] as const;
export class FixtureProvider implements ProtocolProvider {
  readonly mode = "fixture" as const;
  constructor(
    readonly store: DocumentStore,
    readonly now = () => Math.floor(Date.now() / 1000),
  ) {}
  async engines(): Promise<Engine[]> {
    return [
      {
        id: "mumbai",
        address: null,
        name: "Mumbai builders",
        ensName: null,
        chainId: 31337,
      },
      {
        id: "public",
        address: null,
        name: "Public sandbox",
        ensName: null,
        chainId: 31337,
      },
      ...(await this.store.list<Engine>("engine-definition")),
    ];
  }
  async activeEngineId() {
    return (await this.store.get<string>("settings", "active-engine")) ?? "mumbai";
  }
  newRound() {
    return this.store.transaction(async () => {
      if ((await this.markets(await this.activeEngineId())).some((m) => m.state !== 2))
        throw new VertigoError(
          "ROUND_OPEN",
          "Resolve the current demo round first.",
        );
      const id = "mumbai-" + randomUUID();
      await this.store.set("engine-definition", id, {
        id,
        address: null,
        name: "Mumbai builders",
        ensName: null,
        chainId: 31337,
      });
      await this.store.set("engine", id, {
        version: 0,
        closesAt: this.now() + 86400,
      });
      await this.store.set("settings", "active-engine", id);
      return { engineId: id, mode: "fixture" };
    });
  }
  private async engine(id: string) {
    let x = await this.store.get<{ version: number; closesAt: number }>(
      "engine",
      id,
    );
    // The two named pools exist from the first request; later rounds are created by newRound.
    if (!x && (id === "mumbai" || id === "public")) {
      await this.store.setIfAbsent("engine", id, { version: 0, closesAt: this.now() + 86400 });
      x = await this.store.get<{ version: number; closesAt: number }>("engine", id);
    }
    if (!x) throw new VertigoError("UNKNOWN_ENGINE", "Unknown pool.", 404);
    return x;
  }
  async markets(id: string): Promise<MarketEvent[]> {
    const e = await this.engine(id);
    const outcomes = await Promise.all(
      questions.map((_, i) => this.store.get<{ value: 0 | 1 | 2 }>("outcome", id + ":" + i)),
    );
    return questions.map(([question, cluster, source], i) => {
      const outcome = outcomes[i];
      return {
        id: i,
        engineId: id,
        question,
        description:
          "Fixture event. Real observations and closing rules will be pinned before live trading.",
        cluster,
        source,
        probability: "0.5",
        state: outcome ? 2 : this.now() >= e.closesAt ? 1 : 0,
        outcome: outcome?.value ?? null,
        closesAt: e.closesAt,
        resolver:
          cluster === "Squad"
            ? "Designated squad witness"
            : "Configured objective source",
      };
    });
  }
  async quote(engineId: string, input: Leg[], budget: string): Promise<Quote> {
    const legs = validateLegs(input),
      e = await this.engine(engineId),
      amount = parseUnits(budget);
    if (amount <= 0n || amount > 20_000_000n)
      throw new VertigoError(
        "CAP_EXCEEDED",
        "Demo budget must be between 0 and 20 test tokens.",
      );
    const markets = await this.markets(engineId);
    if (legs.some((l) => markets[l.eventId]?.state !== 0))
      throw new VertigoError("EVENT_CLOSED", "An event is not open.");
    const f = fixtures[String(legs.length)]!,
      premium = BigInt(f.premiumRaw),
      fee = (premium * 25n + 9999n) / 10000n,
      total = premium + fee;
    if (total > amount)
      throw new VertigoError(
        "BUDGET_TOO_SMALL",
        `This fixed fixture costs ${formatUnits(total)} test tokens; increase the budget.`,
      );
    const side = legs.reduce((n, l) => (n << 1) | (l.yes ? 1 : 0), 0),
      n = 1 << legs.length;
    const q: Quote = {
      schemaVersion: SCHEMA_VERSION,
      id: randomUUID(),
      mode: "fixture",
      engineId,
      engineAddress: null,
      chainId: 31337,
      stateVersion: String(e.version),
      legs,
      mask: legs.reduce((n, l) => n | (1 << l.eventId), 0),
      side,
      currentProbability: String(1 / n),
      effectiveTarget: f.target,
      premium: formatUnits(premium),
      fee: formatUnits(fee),
      total: formatUnits(total),
      budget,
      expiresAt: this.now() + 90,
      payoutTable: Array.from({ length: n }, (_, pattern) => {
        const payout = BigInt(f.payoutsRaw[pattern ^ side ^ (n - 1)]!);
        return {
          pattern,
          label: legs
            .map(
              (l, i) =>
                `${l.eventId + 1}: ${(pattern >> (legs.length - 1 - i)) & 1 ? "Yes" : "No"}`,
            )
            .join(" · "),
          payout: formatUnits(payout),
          net: formatUnits(payout - total),
        };
      }),
      warnings: [
        "Fresh-book reference fixtures only. No live pricing, wallet payment or onchain position.",
        "Budget is a maximum; this fixed example does not use the whole budget.",
        "Fixture markets reset to reference pricing; this is not a persistent LOPMM simulation.",
      ],
    };
    await this.store.set("quote", q.id, q);
    return q;
  }
  trade(owner: Address, id: string): Promise<Position> {
    return this.store.transaction(async () => {
      const q = await this.store.get<Quote>("quote", id);
      if (!q)
        throw new VertigoError(
          "QUOTE_NOT_FOUND",
          "Request another quote.",
          404,
        );
      if (this.now() >= q.expiresAt)
        throw new VertigoError(
          "QUOTE_EXPIRED",
          "Quote expired; request another.",
        );
      const e = await this.engine(q.engineId);
      if (String(e.version) !== q.stateVersion)
        throw new VertigoError(
          "STALE_QUOTE",
          "The pool changed; review a fresh quote.",
        );
      const markets = await this.markets(q.engineId);
      if (q.legs.some((l) => markets[l.eventId]?.state !== 0))
        throw new VertigoError("EVENT_CLOSED", "An event is closed.");
      const key = q.engineId + ":" + owner.toLowerCase(),
        spent = BigInt((await this.store.get<string>("spent", key)) ?? "0"),
        cost = parseUnits(q.total);
      if (spent + cost > 20_000_000n)
        throw new VertigoError("CAP_EXCEEDED", "Demo capacity exhausted.");
      await this.store.set("spent", key, String(spent + cost));
      e.version++;
      await this.store.set("engine", q.engineId, e);
      const p: Position = {
        id: randomUUID(),
        mode: "fixture",
        engineId: q.engineId,
        owner,
        quote: q,
        createdAt: this.now(),
        claimed: false,
        payout: null,
        transactionHash: null,
      };
      await this.store.set("position", p.id, p);
      return p;
    });
  }
  async positions(owner: Address) {
    return (await this.store.list<Position>("position")).filter(
      (p) => p.owner.toLowerCase() === owner.toLowerCase(),
    );
  }
  resolve(engineId: string, outcomes: Record<number, 0 | 1 | 2>) {
    return this.store.transaction(async () => {
      const e = await this.engine(engineId);
      for (const [id, value] of Object.entries(outcomes)) {
        if (
          !Number.isInteger(+id) ||
          +id < 0 ||
          +id > 7 ||
          ![0, 1, 2].includes(value)
        )
          throw new VertigoError("INVALID_OUTCOME", "Invalid demo outcome.");
        if (await this.store.get("outcome", engineId + ":" + id))
          throw new VertigoError(
            "ALREADY_RESOLVED",
            "Final outcomes cannot change.",
          );
        await this.store.set("outcome", engineId + ":" + id, { value });
      }
      e.version++;
      await this.store.set("engine", engineId, e);
    });
  }
  claim(owner: Address, id: string): Promise<Position> {
    return this.store.transaction(async () => {
      const p = await this.store.get<Position>("position", id);
      if (!p)
        throw new VertigoError(
          "POSITION_NOT_FOUND",
          "Position not found.",
          404,
        );
      if (p.owner.toLowerCase() !== owner.toLowerCase())
        throw new VertigoError("NOT_OWNER", "This is not your position.", 403);
      if (p.claimed)
        throw new VertigoError("ALREADY_CLAIMED", "Position already claimed.");
      const results = await Promise.all(
        p.quote.legs.map(
          async (l) =>
            (
              await this.store.get<{ value: 0 | 1 | 2 }>(
                "outcome",
                p.engineId + ":" + l.eventId,
              )
            )?.value,
        ),
      );
      if (results.some((x) => x === undefined))
        throw new VertigoError(
          "EVENT_UNRESOLVED",
          "Every selected event must be final.",
        );
      const compatible = p.quote.payoutTable.filter((row) =>
        results.every(
          (r, i) =>
            r === 2 || ((row.pattern >> (results.length - 1 - i)) & 1) === r,
        ),
      );
      const payout =
        compatible.reduce((sum, row) => sum + parseUnits(row.payout), 0n) /
        BigInt(compatible.length);
      p.claimed = true;
      p.payout = formatUnits(payout);
      await this.store.set("position", id, p);
      return p;
    });
  }
}
