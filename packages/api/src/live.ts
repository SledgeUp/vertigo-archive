import {
  erc20Abi,
  parseAbi,
  formatUnits,
  keccak256,
  stringToHex,
  type Address,
} from "viem";
import { privateKeyToAccount } from "viem/accounts";
import {
  createEngineReadClient,
  readEngine,
  readPositionsOf,
  readSquadMeta,
  readSquads,
  vertigoFactoryAbi,
  buildClaimTransaction,
  lopmmEngineAbi,
  capacityGateAbi,
} from "@vertigo/protocol-client/core";
import { VertigoError, type Engine } from "@vertigo/interfaces";
import type { DocumentStore } from "./store";
import communityEvents from "../../../deployments/community-events.json";
import { WorldService } from "./world";
export interface LiveManifest {
  chainId: number;
  engine: string;
  squadEngine: string;
  gate: string;
  collateral: string;
  positions: string;
  squadPositions: string;
  capacitySigner: string;
  factory?: string;
  registry: string;
  deployedAtBlock: number;
  [key: string]: unknown;
}
export const wire = (value: unknown): any =>
  JSON.parse(
    JSON.stringify(value, (_, v) => (typeof v === "bigint" ? v.toString() : v)),
  );
const eq = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
export class LiveService {
  readonly client: ReturnType<typeof createEngineReadClient>;
  constructor(
    readonly manifest: LiveManifest,
    readonly rpc: string,
    readonly store: DocumentStore,
    readonly world: WorldService,
  ) {
    this.client = createEngineReadClient(rpc);
  }
  readonly discovered = new Map<
    string,
    { engine: Address; positions: Address; name: string }
  >();
  async squads() {
    if (!this.manifest.factory || (await this.client.getChainId()) !== 11155111)
      throw new Error("Sepolia factory is unavailable.");
    const squads = await readSquads(
      this.client,
      this.manifest.factory as Address,
    );
    for (const squad of squads)
      this.discovered.set(squad.engine.toLowerCase(), squad);
    return wire({
      voteResolver: this.manifest.voteResolver,
      factory: this.manifest.factory,
      registry: this.manifest.registry,
      collateral: this.manifest.collateral,
      squads,
      engines: this.engines(),
      featuredPools: communityEvents.pools
        .filter((p) => p.engine && this.discovered.has(p.engine.toLowerCase()))
        .map((p) => ({
          name: p.name,
          engine: p.engine,
          count: communityEvents.events.filter((e) => e.engine === p.engine)
            .length,
        })),
    });
  }
  engines(): Engine[] {
    return [
      {
        id: "public",
        address: this.manifest.engine as Address,
        name: "Public market",
        chainId: 11155111,
      },
      {
        id: "mumbai",
        address: this.manifest.squadEngine as Address,
        name: "Mumbai squad",
        chainId: 11155111,
      },
      ...[...this.discovered.values()]
        .filter(
          (s) =>
            !eq(s.engine, this.manifest.engine) &&
            !eq(s.engine, this.manifest.squadEngine),
        )
        .map((s) => ({
          id: s.engine.toLowerCase(),
          address: s.engine,
          name: s.name,
          chainId: 11155111,
        })),
    ];
  }
  engine(id: string) {
    id = typeof id === "string" ? id.toLowerCase() : id;
    const e = this.engines().find(
      (x) => x.id === id || x.address?.toLowerCase() === id,
    );
    if (!e)
      throw new VertigoError(
        "INVALID_ENGINE",
        "Choose an engine from the deployment manifest.",
      );
    return e.address as Address;
  }
  async ready(id: string) {
    const m = this.manifest;
    if (typeof id !== "string")
      throw new VertigoError("INVALID_ENGINE", "Choose a Vertigo squad.");
    id = id.toLowerCase();
    if (eq(id, m.engine)) id = "public";
    if (eq(id, m.squadEngine)) id = "mumbai";
    if (
      !this.engines().some((e) => e.id === id) &&
      /^0x[0-9a-fA-F]{40}$/.test(id) &&
      m.factory
    ) {
      const index = await this.client.readContract({
        address: m.factory as Address,
        abi: vertigoFactoryAbi,
        functionName: "indexOf",
        args: [id as Address],
      });
      if (index > 0n) {
        const squad = await this.client.readContract({
          address: m.factory as Address,
          abi: vertigoFactoryAbi,
          functionName: "squadAt",
          args: [index - 1n],
        });
        if (!eq(squad.engine, id)) throw new Error("Factory squad mismatch.");
        this.discovered.set(id.toLowerCase(), squad);
      }
    }
    const engine = this.engine(id.toLowerCase());
    if (m.chainId !== 11155111 || (await this.client.getChainId()) !== 11155111)
      throw new Error("Expected Ethereum Sepolia.");
    const snap = await readEngine(this.client, engine as Address);
    for (const key of ["gate", "collateral"] as const)
      if (!eq(snap[key], m[key]))
        throw new Error(`Deployed ${key} differs from the manifest.`);
    const expectedPositions =
      id === "public"
        ? m.positions
        : id === "mumbai"
          ? m.squadPositions
          : this.discovered.get(id.toLowerCase())?.positions;
    if (!expectedPositions || !eq(snap.positions, expectedPositions))
      throw new Error("Position token differs from manifest.");
    const decimals = await this.client.readContract({
      address: snap.collateral,
      abi: erc20Abi,
      functionName: "decimals",
    });
    if (decimals !== 6)
      throw new Error("Collateral decimals differ from the deployment.");
    const signer = await this.client.readContract({
      address: snap.gate,
      abi: capacityGateAbi,
      functionName: "signer",
    });
    const key = this.world.config.capacityKey;
    if (
      !key ||
      !eq(signer, privateKeyToAccount(key).address) ||
      !eq(signer, m.capacitySigner)
    )
      throw new Error(
        "Capacity signer rotation does not match the API and manifest.",
      );
    const pool = await this.client.readContract({
      address: snap.gate,
      abi: capacityGateAbi,
      functionName: "pools",
      args: [engine],
    });
    if (!pool[3] || pool[0] !== keccak256(stringToHex(engine.toLowerCase())))
      throw new Error(
        "Engine is not correctly registered with the capacity gate.",
      );
    // The engine address itself comes from the manifest or the factory (engine() above), and its
    // gate, collateral and position token are checked against the deployment. No venue router or
    // ENS record is consulted: claims and reads call the engine directly.
    return snap;
  }
  async market(id: string, wallet?: Address) {
    const snap = await this.ready(id),
      engine = this.engine(id);
    const count = await this.client.readContract({
      address: engine,
      abi: lopmmEngineAbi,
      functionName: "eventCount",
    });
    const squad = await readSquadMeta(
      this.client,
      this.manifest.registry as Address,
      engine,
    );
    const known = [
      "ETH/USD higher at close than at open",
      "BTC/USD higher at close than at open",
      "ETH outperforms BTC over the window",
      "Squad finishes its prepared pitch within three minutes",
      "Squad completes a fresh quote-trade-resolution-claim in five minutes",
      "At least three people attend the squad demo",
    ];
    const events = await Promise.all(
      Array.from({ length: count }, async (_, eventId) => {
        const [info, state] = await this.client.readContract({
          address: engine,
          abi: lopmmEngineAbi,
          functionName: "eventInfo",
          args: [eventId],
        });
        const probabilities = await this.client.readContract({
          address: engine,
          abi: lopmmEngineAbi,
          functionName: "quote",
          args: [1 << eventId],
        });
        const featured = communityEvents.events.find(
          (e) =>
            e.engine &&
            eq(e.engine, engine) &&
            e.eventId === eventId &&
            keccak256(stringToHex(e.criteria)) === info.criteriaHash,
        );
        return {
          ...wire(info),
          title: featured?.title ?? null,
          category: featured?.category ?? null,
          measurementDate: featured ? communityEvents.measurementDate : null,
          id: eventId,
          state,
          publishedText: squad.eventText[eventId] || null,
          question:
            known.find(
              (t) => keccak256(stringToHex(t)) === info.criteriaHash,
            ) || `Event ${eventId} (criteria ${info.criteriaHash})`,
          probability: formatUnits(probabilities[1]!, 18),
        };
      }),
    );
    const balance = wallet
      ? await this.client.readContract({
          address: snap.collateral,
          abi: erc20Abi,
          functionName: "balanceOf",
          args: [wallet],
        })
      : null;
    return wire({
      engineId: id,
      voteResolver: this.manifest.voteResolver,
      ...snap,
      tradingOpen: false,
      events: events.filter((e) => e.criteriaHash !== "0x" + "00".repeat(32)),
      balance,
      squad,
      mode: "live",
      network: "Ethereum Sepolia",
      note: "Trading is closed. Outcomes are set by each event's resolver; resolved positions can be claimed.",
    });
  }
  async positions(id: string, wallet: Address, cursor = 1) {
    const snap = await this.ready(id);
    const entries = await readPositionsOf(
      this.client,
      this.engine(id),
      snap.positions,
      wallet,
      { fromBlock: BigInt(this.manifest.deployedAtBlock) },
    );
    const [graded, gradedFrom] = await Promise.all([
      this.client
        .readContract({
          address: this.engine(id),
          abi: lopmmEngineAbi,
          functionName: "gradedTargets",
        })
        .catch(() => null),
      this.client
        .readContract({
          address: this.engine(id),
          abi: lopmmEngineAbi,
          functionName: "gradedFromVersion",
        })
        .catch(() => null),
    ]);
    const labels = await Promise.all(
      [...new Set(entries.flatMap((p) => p.legs.map((l) => l.eventId)))].map(
        async (eventId) =>
          [
            eventId,
            await this.client
              .readContract({
                address: this.manifest.registry as Address,
                abi: parseAbi([
                  "function eventText(address,uint8) view returns(string)",
                ]),
                functionName: "eventText",
                args: [this.engine(id), eventId],
              })
              .catch(() => ""),
          ] as const,
      ),
    );
    const eventText = Object.fromEntries(labels);
    // Cursor is an offset within this wallet's current holdings, not every token in the pool.
    const start = cursor - 1;
    const page = entries.slice(start, start + 25);
    return wire({
      positions: page.map((p) => ({
        ...p,
        positionContract: snap.positions,
        payoutRule:
          typeof graded === "boolean" && typeof gradedFrom === "bigint"
            ? graded && BigInt(p.stateVersion) >= gradedFrom
              ? "graded"
              : "proportional"
            : "unknown",
        legs: p.legs.map((leg) => ({
          ...leg,
          question: eventText[leg.eventId] || `Event ${leg.eventId}`,
        })),
        canClaim: p.status === "claimable" || p.status === "lost",
        claim:
          p.status === "claimable" || p.status === "lost"
            ? buildClaimTransaction(this.engine(id), p.positionId)
            : null,
      })),
      nextCursor:
        start + page.length < entries.length ? cursor + page.length : null,
    });
  }
}
