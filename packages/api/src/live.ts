import {
  createPublicClient,
  http,
  erc20Abi,
  parseAbi,
  formatUnits,
  keccak256,
  stringToHex,
  namehash,
  type Address,
  type Hex,
} from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { sepolia } from "viem/chains";
import { randomUUID } from "node:crypto";
import {
  createEngineReadClient,
  readEngine,
  readQuote,
  readPosition,
  prepareTrade,
  buildApproveTransaction,
  buildClaimTransaction,
  selectionFromLegs,
  lopmmEngineAbi,
  vertigoPositionsAbi,
  capacityGateAbi,
  scenarioLabel,
} from "@vertigo/protocol-client/engine";
import { VertigoError, type Engine, type Leg } from "@vertigo/interfaces";
import { Store } from "./store";
import { WorldService } from "./world";
import type { Session } from "./auth";
export interface LiveManifest {
  chainId: number;
  engine: string;
  squadEngine: string;
  gate: string;
  router: string;
  collateral: string;
  positions: string;
  squadPositions: string;
  capacitySigner: string;
  aquaRegistry: string;
  squadName: string;
  squadEnsNode: string;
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
    readonly store: Store,
    readonly world: WorldService,
  ) {
    this.client = createEngineReadClient(rpc);
  }
  engines(): Engine[] {
    return [
      {
        id: "public",
        address: this.manifest.engine as Address,
        name: "Public market",
        ensName: null,
        chainId: 11155111,
      },
      {
        id: "mumbai",
        address: this.manifest.squadEngine as Address,
        name: "Mumbai squad",
        ensName: this.manifest.squadName,
        chainId: 11155111,
      },
    ];
  }
  engine(id: string) {
    const e = this.engines().find((x) => x.id === id);
    if (!e)
      throw new VertigoError(
        "INVALID_ENGINE",
        "Choose an engine from the deployment manifest.",
      );
    return e.address as Address;
  }
  async ready(id: string) {
    const m = this.manifest,
      engine = this.engine(id);
    if (m.chainId !== 11155111 || (await this.client.getChainId()) !== 11155111)
      throw new Error("Expected Ethereum Sepolia.");
    const snap = await readEngine(this.client, engine as Address);
    for (const key of ["gate", "router", "collateral"] as const)
      if (!eq(snap[key], m[key]))
        throw new Error(`Deployed ${key} differs from the manifest.`);
    if (!eq(snap.positions, id === "public" ? m.positions : m.squadPositions))
      throw new Error("Position token differs from manifest.");
    const [registry, decimals] = await Promise.all([
      this.client.readContract({
        address: snap.router,
        abi: parseAbi(["function AQUA() view returns (address)"]),
        functionName: "AQUA",
      }),
      this.client.readContract({
        address: snap.collateral,
        abi: erc20Abi,
        functionName: "decimals",
      }),
    ]);
    if (!eq(registry, m.aquaRegistry) || decimals !== 6)
      throw new Error(
        "Router registry or collateral decimals differ from the deployment.",
      );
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
    if (id === "mumbai") {
      if (namehash(m.squadName) !== m.squadEnsNode)
        throw new Error("Manifest ENS node mismatch.");
      const resolved = await this.client.getEnsText({
        name: m.squadName,
        key: "org.vertigo.engine",
        strict: true,
      });
      if (!resolved || !eq(resolved, engine))
        throw new Error("ENS engine record does not match the manifest.");
    }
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
        return {
          ...wire(info),
          id: eventId,
          state,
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
      ...snap,
      events: events.filter((e) => e.criteriaHash !== "0x" + "00".repeat(32)),
      balance,
      mode: "live",
      network: "Ethereum Sepolia",
      note: "Valueless test collateral. Outcomes are set by each event resolver; ENS text edits do not resolve events.",
    });
  }
  async selection(id: string, legs: Leg[]) {
    await this.ready(id);
    const selection = selectionFromLegs(legs);
    const result = await readQuote(this.client, this.engine(id), selection);
    return wire(result);
  }
  async quote(
    s: Session,
    b: {
      engineId: string;
      legs: Leg[];
      requestedWad: string;
      maxPayment: string;
    },
  ) {
    if (
      !b ||
      !Array.isArray(b.legs) ||
      typeof b.requestedWad !== "string" ||
      !/^\d+$/.test(b.requestedWad) ||
      typeof b.maxPayment !== "string" ||
      !/^\d+$/.test(b.maxPayment) ||
      BigInt(b.maxPayment) <= 0n
    )
      throw new VertigoError(
        "INVALID_QUOTE",
        "Provide valid legs, target and maximum payment.",
      );
    await this.ready(b.engineId);
    const engine = this.engine(b.engineId),
      selection = selectionFromLegs(b.legs),
      target = BigInt(b.requestedWad),
      max = BigInt(b.maxPayment);
    const auth = await this.world.issueCapacity(s, engine);
    const deadline = BigInt(Math.floor(Date.now() / 1000) + 180);
    const prepared = await prepareTrade(this.client, engine, {
      legs: b.legs,
      requestedWad: target,
      authorization: { voucher: auth.voucher, signature: auth.signature },
      deadline,
    });
    if (prepared.preview.totalPaymentUsdc > max)
      throw new VertigoError(
        "BUDGET_EXCEEDED",
        "The quote exceeds your maximum payment.",
      );
    // The actual router validates the signature, cumulative capacity, open events,
    // reserves and exact state version without sending a transaction.
    await this.client.call({
      account: s.wallet,
      to: prepared.quote.to,
      data: prepared.quote.data,
    });
    const quote = wire({
      id: randomUUID(),
      owner: s.wallet,
      engineId: b.engineId,
      engine,
      expiresAt: Number(deadline),
      ...prepared,
      rows: prepared.preview.payoutsUsdc.map((p, i) => ({
        scenario: scenarioLabel(i, b.legs.length),
        payout: formatUnits(p, 6),
        net: formatUnits(prepared.preview.netUsdc[i]!, 6),
      })),
      total: formatUnits(prepared.preview.totalPaymentUsdc, 6),
      authorizationEnvironment: auth.environment,
      approve: buildApproveTransaction(
        prepared.snapshot.collateral,
        prepared.snapshot.router,
        prepared.preview.totalPaymentUsdc,
      ),
    });
    this.store.set("live-quote", quote.id, quote);
    return quote;
  }
  saved(s: Session, id: string) {
    const q = this.store.get<any>("live-quote", id);
    if (!q || !eq(q.owner, s.wallet))
      throw new VertigoError(
        "QUOTE_NOT_FOUND",
        "Quote does not belong to this wallet.",
        404,
      );
    return q;
  }
  async confirm(s: Session, id: string, hash: Hex) {
    const q = this.saved(s, id);
    const [tx, r] = await Promise.all([
      this.client.getTransaction({ hash }),
      this.client.getTransactionReceipt({ hash }),
    ]);
    if (
      r.status !== "success" ||
      !eq(tx.from, s.wallet) ||
      !tx.to ||
      !eq(tx.to, q.transaction.to) ||
      tx.input.toLowerCase() !== q.transaction.data.toLowerCase()
    )
      throw new Error(
        "Transaction does not match the signed-in wallet and quoted purchase.",
      );
    this.store.set("live-trade", hash, {
      hash,
      quoteId: id,
      engine: q.engine,
      positionId: q.positionId,
      block: r.blockNumber.toString(),
    });
    return wire(
      await readPosition(
        this.client,
        q.snapshot.positions,
        BigInt(q.positionId),
      ),
    );
  }
  async positions(id: string, wallet: Address, cursor = 1) {
    const snap = await this.ready(id);
    const next = await this.client.readContract({
      address: snap.positions,
      abi: vertigoPositionsAbi,
      functionName: "nextId",
    });
    const end = Math.min(Number(next), cursor + 25);
    const entries = await Promise.all(
      Array.from({ length: Math.max(0, end - cursor) }, async (_, i) =>
        readPosition(this.client, snap.positions, BigInt(cursor + i)),
      ),
    );
    return wire({
      positions: await Promise.all(
        entries
          .filter((p) => eq(p.owner, wallet))
          .map(async (p) => {
            const states = await Promise.all(
              p.eventIds.map((eventId) =>
                this.client.readContract({
                  address: snap.engine,
                  abi: lopmmEngineAbi,
                  functionName: "eventInfo",
                  args: [eventId],
                }),
              ),
            );
            return {
              ...p,
              canClaim: !p.claimed && states.every(([info]) => info.resolved),
              claim: buildClaimTransaction(this.engine(id), p.positionId),
            };
          }),
      ),
      nextCursor: end < Number(next) ? end : null,
    });
  }
  async mint(wallet: Address) {
    return {
      to: this.manifest.collateral,
      data: (await import("viem")).encodeFunctionData({
        abi: parseAbi(["function mint(address to,uint256 amount)"]),
        functionName: "mint",
        args: [wallet, 20_000_000n],
      }),
      value: "0",
    };
  }
}
