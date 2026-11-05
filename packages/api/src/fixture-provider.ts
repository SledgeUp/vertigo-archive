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
import { Store } from "./store";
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
    readonly store: Store,
    readonly now = () => Math.floor(Date.now() / 1000),
  ) {
    for (const e of this.engines())
      if (!store.get("engine", e.id))
        store.set("engine", e.id, { version: 0, closesAt: now() + 86400 });
  }
  engines(): Engine[] {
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
      ...this.store.list<Engine>("engine-definition"),
    ];
  }
  activeEngineId() {
    return this.store.get<string>("settings", "active-engine") ?? "mumbai";
  }
  newRound() {
    return this.store.transaction(() => {
      if (this.markets(this.activeEngineId()).some((m) => m.state !== 2))
        throw new VertigoError(
          "ROUND_OPEN",
          "Resolve the current demo round first.",
        );
      const id = "mumbai-" + randomUUID();
      this.store.set("engine-definition", id, {
        id,
        address: null,
        name: "Mumbai builders",
        ensName: null,
        chainId: 31337,
      });
      this.store.set("engine", id, {
        version: 0,
        closesAt: this.now() + 86400,
      });
      this.store.set("settings", "active-engine", id);
      return { engineId: id, mode: "fixture" };
    });
  }
  private engine(id: string) {
    const x = this.store.get<{ version: number; closesAt: number }>(
      "engine",
      id,
    );
    if (!x) throw new VertigoError("UNKNOWN_ENGINE", "Unknown pool.", 404);
    return x;
  }
  markets(id: string): MarketEvent[] {
    const e = this.engine(id);
    return questions.map(([question, cluster, source], i) => {
      const outcome = this.store.get<{ value: 0 | 1 | 2 }>(
        "outcome",
        id + ":" + i,
      );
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
  quote(engineId: string, input: Leg[], budget: string): Quote {
    const legs = validateLegs(input),
      e = this.engine(engineId),
      amount = parseUnits(budget);
    if (amount <= 0n || amount > 20_000_000n)
      throw new VertigoError(
        "CAP_EXCEEDED",
        "Demo budget must be between 0 and 20 test tokens.",
      );
    if (legs.some((l) => this.markets(engineId)[l.eventId]?.state !== 0))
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
    this.store.set("quote", q.id, q);
    return q;
  }
  trade(owner: Address, id: string): Position {
    return this.store.transaction(() => {
      const q = this.store.get<Quote>("quote", id);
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
      const e = this.engine(q.engineId);
      if (String(e.version) !== q.stateVersion)
        throw new VertigoError(
          "STALE_QUOTE",
          "The pool changed; review a fresh quote.",
        );
      if (q.legs.some((l) => this.markets(q.engineId)[l.eventId]?.state !== 0))
        throw new VertigoError("EVENT_CLOSED", "An event is closed.");
      const key = q.engineId + ":" + owner.toLowerCase(),
        spent = BigInt(this.store.get<string>("spent", key) ?? "0"),
        cost = parseUnits(q.total);
      if (spent + cost > 20_000_000n)
        throw new VertigoError("CAP_EXCEEDED", "Demo capacity exhausted.");
      this.store.set("spent", key, String(spent + cost));
      e.version++;
      this.store.set("engine", q.engineId, e);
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
      this.store.set("position", p.id, p);
      return p;
    });
  }
  positions(owner: Address) {
    return this.store
      .list<Position>("position")
      .filter((p) => p.owner.toLowerCase() === owner.toLowerCase());
  }
  resolve(engineId: string, outcomes: Record<number, 0 | 1 | 2>) {
    this.store.transaction(() => {
      const e = this.engine(engineId);
      for (const [id, value] of Object.entries(outcomes)) {
        if (
          !Number.isInteger(+id) ||
          +id < 0 ||
          +id > 7 ||
          ![0, 1, 2].includes(value)
        )
          throw new VertigoError("INVALID_OUTCOME", "Invalid demo outcome.");
        if (this.store.get("outcome", engineId + ":" + id))
          throw new VertigoError(
            "ALREADY_RESOLVED",
            "Final outcomes cannot change.",
          );
        this.store.set("outcome", engineId + ":" + id, { value });
      }
      e.version++;
      this.store.set("engine", engineId, e);
    });
  }
  claim(owner: Address, id: string): Position {
    return this.store.transaction(() => {
      const p = this.store.get<Position>("position", id);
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
      const results = p.quote.legs.map(
        (l) =>
          this.store.get<{ value: 0 | 1 | 2 }>(
            "outcome",
            p.engineId + ":" + l.eventId,
          )?.value,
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
      this.store.set("position", id, p);
      return p;
    });
  }
}
