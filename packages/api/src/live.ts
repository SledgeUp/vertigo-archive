import {
  erc20Abi,
  parseAbi,
  formatUnits,
  parseUnits,
  keccak256,
  stringToHex,
  namehash,
  type Address,
  type Hex,
} from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { randomUUID } from "node:crypto";
import {
  createEngineReadClient,
  readEngine,
  readQuote,
  readPosition,
  quoteByAmount,
  buildAmountTrade,
  buildQuoteCall,
  encodeCapacityAuth,
  readPositionsOf,
  readSquadMeta,
  readSquads,
  vertigoFactoryAbi,
  buildClaimTransaction,
  selectionFromLegs,
  lopmmEngineAbi,
  capacityGateAbi,
  readVenue,
  buildUniswapTrade,
  quoteSell,
  buildAquaSell,
  buildUniswapSell,
  UNISWAP_SEPOLIA,
  type Venue,
} from "@vertigo/protocol-client/engine";
import { VertigoError, type Engine, type Leg } from "@vertigo/interfaces";
import type { DocumentStore } from "./store";
import communityEvents from "../../../deployments/community-events.json";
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
          ensName: null,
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
    for (const key of ["gate", "router", "collateral"] as const)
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
    const venue = await readVenue(this.client, engine);
    return wire({
      engineId: id,
      voteResolver: this.manifest.voteResolver,
      ...snap,
      venue: { mode: venue.mode, venues: venue.venues, hook: venue.hook },
      events: events.filter((e) => e.criteriaHash !== "0x" + "00".repeat(32)),
      balance,
      squad,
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
      budget: string;
    },
  ) {
    if (
      !b ||
      !Array.isArray(b.legs) ||
      b.legs.some((leg) => !leg || typeof leg.yes !== "boolean") ||
      typeof b.budget !== "string" ||
      !/^\d{1,20}(\.\d{1,6})?$/.test(b.budget) ||
      parseUnits(b.budget, 6) <= 0n
    )
      throw new VertigoError(
        "INVALID_QUOTE",
        "Enter a positive amount with at most six decimal places and choose one to three events.",
      );
    await this.ready(b.engineId);
    const engine = this.engine(b.engineId);
    try {
      selectionFromLegs(b.legs);
    } catch {
      throw new VertigoError(
        "INVALID_QUOTE",
        "Choose one to three different events with Yes or No outcomes.",
      );
    }
    const binding = await this.world.capacityBinding(s);
    const amountUsdc = parseUnits(b.budget, 6);
    const deadline = BigInt(Math.floor(Date.now() / 1000) + 180);
    const result = await quoteByAmount(this.client, engine, {
      legs: b.legs,
      amountUsdc,
      humanId: binding.humanId,
      deadline,
    });
    if (!result.ok) throw new VertigoError(result.reason, result.message, 409);
    if (
      result.totalPaymentUsdc <= 0n ||
      result.totalPaymentUsdc > amountUsdc ||
      result.maxPaymentUsdc !== amountUsdc
    )
      throw new VertigoError(
        "BUDGET_EXCEEDED",
        "The quote exceeds your maximum payment.",
      );
    // The venue is the operator's onchain switch (admin portal), never the member's choice:
    // Uniswap-only engines trade on Uniswap v4; 1inch-only and dual-venue engines use 1inch.
    const venueInfo = await readVenue(this.client, engine);
    const venue: Venue = venueInfo.mode === 1 ? "uniswap" : "oneinch";
    const auth = await this.world.issueCapacity(s, engine);
    const authorization = { voucher: auth.voucher, signature: auth.signature };
    if (venue === "uniswap") {
      if (!venueInfo.poolKey)
        throw new VertigoError(
          "VENUE_DISABLED",
          "This squad has no Uniswap pool.",
          409,
        );
      const uni = buildUniswapTrade(result, authorization, {
        poolKey: venueInfo.poolKey,
      });
      // The engine runs the same voucher and capacity checks in the hook; check them now
      // without a transaction (the router call itself needs the Permit2 approvals first).
      await this.client.readContract({
        address: result.snapshot.gate,
        abi: capacityGateAbi,
        functionName: "check",
        args: [
          engine,
          s.wallet,
          result.totalPaymentUsdc,
          encodeCapacityAuth(authorization),
        ],
      });
      const quote = wire({
        ...result.quote,
        targetRule: result.preview.nextSnapshot.targetRule,
        id: randomUUID(),
        owner: s.wallet,
        engineId: b.engineId,
        engine,
        expiresAt: Number(deadline),
        snapshot: result.snapshot,
        selection: result.selection,
        positionId: result.positionId,
        totalPaymentUsdc: result.totalPaymentUsdc,
        allowance: result.allowance,
        venue,
        transaction: uni.trade,
        approvals: [
          {
            kind: "erc20",
            token: result.snapshot.collateral,
            spender: UNISWAP_SEPOLIA.permit2,
            amount: result.totalPaymentUsdc,
            tx: uni.approvals.token,
          },
          {
            kind: "permit2",
            token: result.snapshot.collateral,
            spender: UNISWAP_SEPOLIA.universalRouter,
            permit2: UNISWAP_SEPOLIA.permit2,
            amount: result.totalPaymentUsdc,
            tx: uni.approvals.permit2,
          },
        ],
        rows: result.quote.payoutTable.map((row) => ({
          scenario: row.label,
          payout: row.payout,
          net: row.net,
        })),
        authorizationEnvironment: auth.environment,
      });
      await this.store.set("live-quote", quote.id, quote);
      return quote;
    }
    const { approve, trade } = buildAmountTrade(result, authorization);
    const quoteCall = buildQuoteCall({
      router: result.snapshot.router,
      encodedOrder: result.snapshot.encodedOrder,
      collateral: result.snapshot.collateral,
      positions: result.snapshot.positions,
      positionId: result.positionId,
      maxPaymentUsdc: amountUsdc,
      deadline,
      mask: result.selection.mask,
      side: result.selection.side,
      stateVersion: result.stateVersion,
      requestedWad: result.requestedWad,
      auth: encodeCapacityAuth(authorization),
    });
    // The actual router validates the signature, cumulative capacity, open events,
    // reserves and exact state version without sending a transaction.
    await this.client.call({
      account: s.wallet,
      to: quoteCall.to,
      data: quoteCall.data,
    });
    const quote = wire({
      ...result.quote,
      targetRule: result.preview.nextSnapshot.targetRule,
      id: randomUUID(),
      owner: s.wallet,
      engineId: b.engineId,
      engine,
      expiresAt: Number(deadline),
      snapshot: result.snapshot,
      selection: result.selection,
      positionId: result.positionId,
      totalPaymentUsdc: result.totalPaymentUsdc,
      allowance: result.allowance,
      transaction: trade,
      quote: quoteCall,
      rows: result.quote.payoutTable.map((row) => ({
        scenario: row.label,
        payout: row.payout,
        net: row.net,
      })),
      authorizationEnvironment: auth.environment,
      approve,
      venue,
    });
    await this.store.set("live-quote", quote.id, quote);
    return quote;
  }
  async saved(s: Session, id: string) {
    const q = await this.store.get<any>("live-quote", id);
    if (!q || !eq(q.owner, s.wallet))
      throw new VertigoError(
        "QUOTE_NOT_FOUND",
        "Quote does not belong to this wallet.",
        404,
      );
    return q;
  }
  async confirm(s: Session, id: string, hash: Hex) {
    const q = await this.saved(s, id);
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
    await this.store.set("live-trade", hash, {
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
    const now = Date.now() / 1000;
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
        // Single-event positions can be sold back while their event is open.
        canSell:
          p.status === "open" &&
          p.legs?.length === 1 &&
          p.legs[0]!.closesAt > now,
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
  /**
   * Sale transactions for one of the wallet's positions, bound to the current state version.
   * The venue follows the operator's onchain switch, as for purchases: Uniswap-only engines sell
   * through the Universal Router, the others through 1inch Aqua.
   */
  async sell(s: Session, b: { engineId: string; positionId: string }) {
    if (
      !b ||
      typeof b.positionId !== "string" ||
      !/^\d{1,20}$/.test(b.positionId)
    )
      throw new VertigoError("INVALID_SALE", "Choose a position to sell.");
    const snap = await this.ready(b.engineId);
    const engine = this.engine(b.engineId);
    const positionId = BigInt(b.positionId);
    const owner = await this.client
      .readContract({
        address: snap.positions,
        abi: parseAbi(["function ownerOf(uint256) view returns (address)"]),
        functionName: "ownerOf",
        args: [positionId],
      })
      .catch(() => null);
    if (!owner || !eq(owner, s.wallet))
      throw new VertigoError(
        "INVALID_SALE",
        "This wallet does not hold that position.",
        403,
      );
    const q = await quoteSell(this.client, engine, positionId);
    if (!q.ok) throw new VertigoError("NOT_SELLABLE", q.reason, 409);
    const venueInfo = await readVenue(this.client, engine);
    const venue: Venue = venueInfo.mode === 1 ? "uniswap" : "oneinch";
    const deadline = BigInt(Math.floor(Date.now() / 1000) + 180);
    const snapshot = await readEngine(this.client, engine);
    let txs;
    if (venue === "uniswap") {
      if (!venueInfo.poolKey)
        throw new VertigoError(
          "VENUE_DISABLED",
          "This squad has no Uniswap pool.",
          409,
        );
      txs = buildUniswapSell({
        engine,
        positions: snapshot.positions,
        collateral: snapshot.collateral,
        poolKey: venueInfo.poolKey,
        positionId,
        refundUsdc: q.refundUsdc,
        deadline,
      });
    } else {
      txs = buildAquaSell({
        router: snapshot.router,
        encodedOrder: snapshot.encodedOrder,
        positions: snapshot.positions,
        collateral: snapshot.collateral,
        positionId,
        stateVersion: q.stateVersion,
        minRefundUsdc: q.refundUsdc,
        deadline,
      });
    }
    return wire({
      positionId,
      venue,
      refund: formatUnits(q.refundUsdc, 6),
      fee: formatUnits(q.feeUsdc, 6),
      paid: formatUnits(q.paidUsdc, 6),
      refundUsdc: q.refundUsdc,
      expiresAt: Number(deadline),
      spender: venue === "uniswap" ? engine : snapshot.router,
      approve: txs.approve,
      transaction: txs.trade,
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
