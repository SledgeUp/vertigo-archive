import { readPortfolio } from "./portfolio";
import { VotingService } from "./voting";
import { ActivityService } from "./activity";
import { EnsOutcomes } from "./ens-outcomes";
import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { cors } from "hono/cors";
import { getCookie, setCookie } from "hono/cookie";
import { secureHeaders } from "hono/secure-headers";
import { getAddress, isAddress, type Hex } from "viem";
import {
  type Config,
  type Address,
  SCHEMA_VERSION,
  VertigoError,
  type Leg,
} from "@vertigo/interfaces";
import {
  readRecords,
  buildRecordWrite,
  buildPermissionChange,
  readPermission,
  checkWrite,
  verifyPermissionReceipt,
} from "@vertigo/ens";
import { Store, type DocumentStore } from "./store";
import { FixtureProvider, DEMO_WALLET } from "./fixture-provider";
import { Auth } from "./auth";
import { wire, LiveService, type LiveManifest } from "./live";
import { WorldService, type WorldConfig } from "./world";
import { mountRpcProxy } from "./rpc-proxy";
import { rpcList } from "@vertigo/protocol-client/engine";
export interface AppOptions {
  store?: DocumentStore;
  mode?: string;
  origin?: string;
  world?: WorldConfig;
  rpcUrl?: string;
  resolver?: Address;
  parent?: string;
  liveManifest?: LiveManifest;
  broadcast?: (value: unknown) => void;
  /** Extra sites (e.g. the admin portal) allowed to call the read-only /api/rpc proxy. */
  rpcProxyOrigins?: string[];
}
export function createApp(options: AppOptions = {}) {
  const store = options.store ?? new Store(),
    inputMode = options.mode ?? "fixture",
    origin = options.origin ?? "http://127.0.0.1:3000";
  const mode = inputMode === "live" ? "live" : "fixture";
  if (!["fixture", "live"].includes(inputMode))
    throw new Error("VERTIGO_MODE must be fixture or live.");
  const provider = mode === "fixture" ? new FixtureProvider(store) : null,
    auth = new Auth(store, origin),
    world = options.world ? new WorldService(store, options.world) : null;
  const live =
    mode === "live" && world && options.rpcUrl && options.liveManifest
      ? new LiveService(options.liveManifest, options.rpcUrl, store, world)
      : null;
  function liveService() {
    if (!live)
      throw new VertigoError(
        "PROTOCOL_NOT_CONFIGURED",
        "Live engine configuration is unavailable.",
        503,
      );
    return live;
  }
  const app = new Hono();
  mountRpcProxy(
    app,
    rpcList(options.rpcUrl ?? ""),
    [origin, ...(options.rpcProxyOrigins ?? [])],
  );
  app.use("*", secureHeaders());
  app.use("*", cors({ origin, credentials: true }));
  app.use(
    "*",
    bodyLimit({
      maxSize: 131072,
      onError: (c) =>
        c.json(
          {
            error: { code: "BODY_TOO_LARGE", message: "Request is too large." },
          },
          413,
        ),
    }),
  );
  app.use("/api/*", async (c, next) => {
    const requestOrigin = c.req.header("origin");
    if (
      !["GET", "HEAD", "OPTIONS"].includes(c.req.method) &&
      requestOrigin &&
      requestOrigin !== origin
    )
      throw new VertigoError(
        "FORBIDDEN_ORIGIN",
        "Request origin is not allowed.",
        403,
      );
    c.header("Cache-Control", "no-store");
    await next();
  });
  app.onError((e, c) => {
    if (e instanceof VertigoError)
      return c.json(
        { error: { code: e.code, message: e.message } },
        e.status as 400,
      );
    if (e instanceof SyntaxError)
      return c.json(
        { error: { code: "INVALID_REQUEST", message: "Malformed request." } },
        400,
      );
    console.error("Request failed:", e.name);
    return c.json(
      {
        error: {
          code: "INTERNAL_ERROR",
          message: "The request could not be completed.",
        },
      },
      500,
    );
  });
  const fixture = () => {
    if (!provider)
      throw new VertigoError(
        "PROTOCOL_NOT_CONFIGURED",
        "Live protocol provider is not connected. Engineer A must supply the deployed client.",
        503,
      );
    return provider;
  };
  const requireDemo = () => {
    if (!provider)
      throw new VertigoError(
        "FIXTURES_DISABLED",
        "Demo actions are disabled in live mode.",
        403,
      );
    return provider;
  };
  const changed = () =>
    options.broadcast?.({
      schemaVersion: SCHEMA_VERSION,
      type: "snapshot-required",
      mode,
      at: Date.now(),
    });
  const session = (c: Parameters<typeof getCookie>[0]) =>
    auth.session(getCookie(c, "vertigo_session"));
  app.get("/health", async (c) =>
    c.json({
      ok: true,
      mode,
      protocolReady: !!live,
      database: "ready",
      schemaVersion: SCHEMA_VERSION,
    }),
  );
  app.get("/api/config", async (c) => {
    const w = options.world;
    return c.json({
      mode,
      schemaVersion: SCHEMA_VERSION,
      publicChainId: 11155111,
      engines: live ? await live.engines() : provider ? await provider.engines() : [],
      world: {
        configured: !!(
          w?.appId &&
          w.rpId &&
          w.signingKey &&
          w.humanSalt.length >= 32
        ),
        verificationRequired: w?.verificationRequired !== false,
        appId: w?.appId ?? null,
        environment: w?.environment ?? "sandbox",
        action: w?.action ?? "vertigo-capacity-v1",
      },
      ens: {
        configured: !!(options.rpcUrl && options.resolver),
        parentName: options.parent ?? null,
      },
      protocolReady: !!live,
    } satisfies Config);
  });
  const activity = live ? new ActivityService(live) : null;
  app.get("/api/live/activity", async (c) => {
    if (!activity) liveService();
    return c.json(
      await activity!.read(
        c.req.query("engine") ?? "mumbai",
        c.req.query("cursor"),
      ),
    );
  });
  app.get("/api/live/vote", async (c) =>
    c.json(
      await new VotingService(liveService()).view(
        c.req.query("engine") ?? "mumbai",
        Number(c.req.query("event")),
        c.req.query("wallet") as Address | undefined,
      ),
    ),
  );
  app.post("/api/live/vote/prepare", async (c) =>
    c.json(
      await new VotingService(liveService()).prepare(
        (await session(c)),
        await c.req.json(),
      ),
    ),
  );
  app.post("/api/live/vote/confirm", async (c) => {
    const b = await c.req.json();
    return c.json(
      await new VotingService(liveService()).confirm((await session(c)), b.id, b.hash),
    );
  });
  app.get("/api/live/ens-vote", async (c) =>
    c.json(
      wire(
        await new EnsOutcomes(liveService()).preview(
          c.req.query("engine") ?? "mumbai",
          Number(c.req.query("event")),
        ),
      ),
    ),
  );
  app.post("/api/live/ens-vote/prepare", async (c) =>
    c.json(
      await new EnsOutcomes(liveService()).prepare(
        (await session(c)),
        await c.req.json(),
      ),
    ),
  );
  app.post("/api/live/ens-vote/submit", async (c) =>
    c.json(
      await new EnsOutcomes(liveService()).submit(
        (await session(c)),
        await c.req.json(),
      ),
    ),
  );
  app.get("/api/live/squads", async (c) =>
    c.json(await liveService().squads()),
  );
  app.get("/api/live/market", async (c) =>
    c.json(
      await liveService().market(
        c.req.query("engine") ?? "mumbai",
        c.req.query("wallet") as Address | undefined,
      ),
    ),
  );
  app.post("/api/live/selection", async (c) => {
    const b = await c.req.json();
    return c.json(await liveService().selection(b.engineId, b.legs));
  });
  app.post("/api/live/quote", async (c) =>
    c.json(await liveService().quote((await session(c)), await c.req.json())),
  );
  app.post("/api/live/confirm", async (c) => {
    const s = (await session(c)),
      b = await c.req.json();
    return c.json(await liveService().confirm(s, b.quoteId, b.hash));
  });
  app.post("/api/live/sell", async (c) =>
    c.json(await liveService().sell((await session(c)), await c.req.json())),
  );
  app.get("/api/live/portfolio", async (c) => {
    const user = await session(c);
    return c.json(await readPortfolio(liveService(), user.wallet));
  });
  app.get("/api/live/positions", async (c) => {
    const s = (await session(c)),
      cursor = Number(c.req.query("cursor") ?? 1);
    if (!Number.isSafeInteger(cursor) || cursor < 1)
      throw new VertigoError("INVALID_CURSOR", "Invalid position cursor.");
    return c.json(
      await liveService().positions(
        c.req.query("engine") ?? "mumbai",
        s.wallet,
        cursor,
      ),
    );
  });
  app.post("/api/live/mint", async (c) => {
    const s = (await session(c));
    await liveService().ready(c.req.query("engine") ?? "mumbai");
    return c.json(await liveService().mint(s.wallet));
  });
  app.get("/api/markets", async (c) =>
    c.json(
      await fixture().markets(
        c.req.query("engine") && c.req.query("engine") !== "mumbai"
          ? c.req.query("engine")!
          : await fixture().activeEngineId(),
      ),
    ),
  );
  app.get("/api/squads/:id", async (c) => {
    if (c.req.param("id") !== "mumbai")
      throw new VertigoError("SQUAD_NOT_FOUND", "Squad not found.", 404);
    requireDemo();
    return c.json({
      id: "mumbai",
      name: "Mumbai builders",
      ensName: null,
      engineId: await fixture().activeEngineId(),
      members: [
        { name: "You", role: "App & identity" },
        { name: "Engineer A", role: "Protocol & math" },
      ],
      funding: "1000",
      fundingMode: "fixture",
    });
  });
  app.post("/api/quote", async (c) => {
    const b = await c.req.json();
    return c.json(
      await fixture().quote(
        b.engineId === "mumbai" ? await fixture().activeEngineId() : b.engineId,
        b.legs,
        b.budget,
      ),
    );
  });
  app.get("/api/quote", async (c) => {
    const legs = (c.req.query("legs") ?? "").split(",").map(Number),
      side = Number(c.req.query("side"));
    if (!Number.isInteger(side) || side < 0 || side >= 1 << legs.length)
      throw new VertigoError("INVALID_LEGS", "Invalid side pattern.");
    return c.json(
      await fixture().quote(
        c.req.query("engine") && c.req.query("engine") !== "mumbai"
          ? c.req.query("engine")!
          : await fixture().activeEngineId(),
        legs.map((eventId, i) => ({
          eventId,
          yes: !!((side >> (legs.length - 1 - i)) & 1),
        })),
        c.req.query("stake") ?? "2",
      ),
    );
  });
  app.get("/api/positions/:address", async (c) => {
    const address = c.req.param("address");
    if (!isAddress(address))
      throw new VertigoError("INVALID_WALLET", "Invalid wallet address.");
    return c.json(await fixture().positions(getAddress(address)));
  });
  app.get("/api/auth/session", async (c) => {
    const s = (await session(c));
    return c.json({ wallet: s.wallet, expiresAt: s.expiresAt });
  });
  app.post("/api/auth/challenge", async (c) => {
    const b = await c.req.json();
    return c.json(await auth.challenge(b.wallet));
  });
  app.post("/api/auth/verify", async (c) => {
    const b = await c.req.json();
    const { token, session } = await auth.verify(b.id, b.signature);
    setCookie(c, "vertigo_session", token, {
      httpOnly: true,
      sameSite: "Strict",
      secure: origin.startsWith("https:"),
      maxAge: 3600,
      path: "/api",
    });
    return c.json({ wallet: session.wallet, expiresAt: session.expiresAt });
  });
  app.post("/api/auth/logout", async (c) => {
    const token = getCookie(c, "vertigo_session");
    if (token) {
      try {
        await store.delete("session", (await auth.session(token)).id);
      } catch {}
    }
    setCookie(c, "vertigo_session", "", { maxAge: 0, path: "/api" });
    return c.json({ ok: true });
  });
  app.get("/api/idkit/status", async (c) => {
    const s = (await session(c));
    return c.json(
      (await world?.status(s)) ?? {
        verified: false,
        environment: null,
        verifiedAt: null,
      },
    );
  });
  app.post("/api/idkit/rp-signature", async (c) => {
    if (!world)
      throw new VertigoError(
        "WORLD_NOT_CONFIGURED",
        "World credentials are not configured.",
        503,
      );
    return c.json(await world.request(await session(c)));
  });
  app.post("/api/idkit/verify", async (c) => {
    if (!world)
      throw new VertigoError(
        "WORLD_NOT_CONFIGURED",
        "World credentials are not configured.",
        503,
      );
    const s = (await session(c)),
      b = await c.req.json();
    return c.json(await world.verify(s, b));
  });
  app.get("/api/demo/status", async (c) => {
    requireDemo();
    return c.json({
      enabled: !!(await store.get("demo-identity", DEMO_WALLET)),
      mode: "fixture",
    });
  });
  app.post("/api/demo/identity", async (c) => {
    requireDemo();
    await store.set("demo-identity", DEMO_WALLET, { verified: true });
    return c.json({
      wallet: DEMO_WALLET,
      verified: true,
      mode: "fixture",
      notice: "Sample identity only; no World proof was requested.",
    });
  });
  const demoOwner = async () => {
    if (!(await store.get("demo-identity", DEMO_WALLET)))
      throw new VertigoError(
        "VERIFICATION_REQUIRED",
        "Enable the sample demo identity first.",
        403,
      );
    return DEMO_WALLET;
  };
  app.post("/api/demo/trade", async (c) => {
    const p = requireDemo(),
      owner = await demoOwner(),
      b = await c.req.json();
    const result = await p.trade(owner, b.quoteId);
    changed();
    return c.json(result, 201);
  });
  app.post("/api/demo/resolve", async (c) => {
    const p = requireDemo();
    await demoOwner();
    const engineId = await p.activeEngineId();
    const markets = await p.markets(engineId);
    const outcomes = Object.fromEntries(
      markets
        .filter((m) => m.state !== 2)
        .map((m) => [m.id, m.id === 2 ? 2 : 1]),
    ) as Record<number, 0 | 1 | 2>;
    if (!Object.keys(outcomes).length)
      throw new VertigoError(
        "ALREADY_RESOLVED",
        "Demo round already resolved.",
      );
    await p.resolve(engineId, outcomes);
    changed();
    return c.json({
      mode: "fixture",
      outcomes,
      notice: "Controlled fixture outcome; not CRE or a human vote.",
    });
  });
  app.post("/api/demo/new-round", async (c) => {
    const p = requireDemo();
    await demoOwner();
    const round = await p.newRound();
    changed();
    return c.json(round, 201);
  });
  app.post("/api/demo/claim", async (c) => {
    const p = requireDemo(),
      owner = await demoOwner(),
      b = await c.req.json();
    const result = await p.claim(owner, b.positionId);
    changed();
    return c.json(result);
  });
  app.get("/api/ens/records", async (c) => {
    if (!options.rpcUrl || !options.resolver)
      throw new VertigoError(
        "ENS_NOT_CONFIGURED",
        "Configure a Sepolia RPC and ENS resolver address.",
        503,
      );
    return c.json(
      await readRecords(
        options.rpcUrl.split(",")[0]!.trim(),
        options.resolver,
        c.req.query("name") ?? "",
      ),
    );
  });
  app.post("/api/ens/prepare-write", async (c) => {
    (await session(c));
    if (!options.resolver)
      throw new VertigoError(
        "ENS_NOT_CONFIGURED",
        "Configure the ENS resolver address.",
        503,
      );
    const b = await c.req.json();
    return c.json(buildRecordWrite(options.resolver, b.name, b.key, b.value));
  });
  function ensSettings() {
    if (!options.rpcUrl || !options.resolver || !options.parent)
      throw new VertigoError(
        "ENS_NOT_CONFIGURED",
        "Configure the ENS RPC, parent and resolver.",
        503,
      );
    return {
      // ENS clients take one URL; RPC_URL may list fallbacks for the engine reads.
      rpc: options.rpcUrl.split(",")[0]!.trim(),
      resolver: options.resolver,
      parent: options.parent,
    };
  }
  app.get("/api/ens/permissions", async (c) => {
    const actor = (await session(c)).wallet,
      e = ensSettings();
    return c.json(
      await readPermission(
        e.rpc,
        e.resolver,
        c.req.query("name") ?? "",
        e.parent,
        c.req.query("delegate") as Address,
        c.req.query("key") ?? "",
        actor,
      ),
    );
  });
  app.post("/api/ens/permissions/:operation", async (c) => {
    const actor = (await session(c)).wallet,
      e = ensSettings(),
      b = await c.req.json();
    const state = await readPermission(
      e.rpc,
      e.resolver,
      b.name,
      e.parent,
      b.delegate,
      b.key,
      actor,
    );
    const operation = c.req.param("operation");
    if (operation === "simulate") {
      const result = await checkWrite(
        e.rpc,
        e.resolver,
        b.name,
        e.parent,
        b.delegate,
        b.key,
        b.value,
      );
      await store.set("ens-permission-check", crypto.randomUUID(), {
        ...result,
        name: state.name,
        key: b.key,
        delegate: b.delegate,
        resolver: e.resolver,
        checkedAt: Date.now(),
        permission: state,
      });
      return c.json(result);
    }
    if (operation === "prepare-write") {
      if (actor.toLowerCase() !== b.delegate.toLowerCase())
        throw new VertigoError(
          "FORBIDDEN",
          "Connect the delegate wallet for this write.",
          403,
        );
      return c.json(buildRecordWrite(e.resolver, b.name, b.key, b.value));
    }
    if (operation === "prepare") {
      if (b.scopeAccepted !== true)
        throw new VertigoError(
          "SCOPE_REQUIRED",
          "Acknowledge that this key permission covers all names on this resolver.",
        );
      if (actor.toLowerCase() === b.delegate.toLowerCase())
        throw new VertigoError(
          "INVALID_DELEGATE",
          "Choose a different delegate wallet.",
        );
      if (!state.canManage)
        throw new VertigoError(
          "FORBIDDEN",
          "This wallet cannot manage the selected key.",
          403,
        );
      return c.json(
        buildPermissionChange(
          e.resolver,
          b.name,
          e.parent,
          b.delegate,
          b.key,
          b.action,
        ),
      );
    }
    if (operation === "receipt") {
      const expected =
        b.action === "write"
          ? buildRecordWrite(e.resolver, b.name, b.key, b.value)
          : buildPermissionChange(
              e.resolver,
              b.name,
              e.parent,
              b.delegate,
              b.key,
              b.action,
            );
      if (
        b.action === "write" &&
        actor.toLowerCase() !== b.delegate.toLowerCase()
      )
        throw new VertigoError(
          "FORBIDDEN",
          "Connect the delegate wallet for the delegated write.",
          403,
        );
      const receipt = await verifyPermissionReceipt(
        e.rpc,
        e.resolver,
        expected,
        actor,
        b.hash,
      );
      const evidence = {
        ...receipt,
        action: b.action,
        name: state.name,
        key: b.key,
        delegate: b.delegate,
        permissionAfter: state,
        ...(b.action === "write" ? { value: b.value } : {}),
      };
      await store.set("ens-permission-evidence", receipt.hash, evidence);
      return c.json(evidence);
    }
    throw new VertigoError("NOT_FOUND", "Unknown permission operation.", 404);
  });
  app.get("/api/ens/permission-checks", async (c) => {
    (await session(c));
    const e = ensSettings();
    return c.json(
      (await store.list<{ resolver: string }>("ens-permission-check")).filter((r) => r.resolver.toLowerCase() === e.resolver.toLowerCase()),
    );
  });
  app.get("/api/ens/permission-evidence", async (c) => {
    (await session(c));
    const e = ensSettings();
    return c.json(
      (await store.list<{ resolver: string }>("ens-permission-evidence")).filter((r) => r.resolver.toLowerCase() === e.resolver.toLowerCase()),
    );
  });
  app.post("/api/events", async (c) => {
    (await session(c));
    throw new VertigoError(
      "PROTOCOL_NOT_CONFIGURED",
      "Event creation needs the deployed registry client.",
      503,
    );
  });
  app.post("/api/demo/replay", async (c) => {
    throw new VertigoError(
      "NOT_IMPLEMENTED",
      "Replay is not implemented yet.",
      501,
    );
  });
  app.notFound((c) =>
    c.json({ error: { code: "NOT_FOUND", message: "Route not found." } }, 404),
  );
  return { app, store, provider };
}
