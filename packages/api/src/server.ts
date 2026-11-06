import { serve } from "@hono/node-server";
import { WebSocketServer } from "ws";
import { createApp } from "./app";
import { Store } from "./store";
import type { Address } from "@vertigo/interfaces";
import manifest from "../../../deployments/11155111.json";
const env = process.env,
  port = Number(env.API_PORT ?? 4000);
if (!Number.isInteger(port) || port < 1 || port > 65535)
  throw new Error("Invalid API_PORT.");
if (
  env.WORLD_EXPECTED_ENVIRONMENT &&
  !["staging", "sandbox", "production"].includes(env.WORLD_EXPECTED_ENVIRONMENT)
)
  throw new Error("Invalid World environment.");
const origin = env.WEB_ORIGIN ?? "http://127.0.0.1:3000";
const wss = new WebSocketServer({ noServer: true, maxPayload: 1024 });
const { app, store } = createApp({
  store: new Store(env.DATABASE_PATH ?? ".data/vertigo.sqlite"),
  mode: env.VERTIGO_MODE ?? "fixture",
  liveManifest: manifest,
  origin,
  rpcUrl: env.RPC_URL,
  resolver: env.ENS_RESOLVER_ADDRESS as Address | undefined,
  parent: env.ENS_PARENT_NAME,
  world: {
    appId: env.WORLD_APP_ID ?? "",
    rpId: env.WORLD_RP_ID ?? "",
    signingKey: env.WORLD_RP_SIGNING_KEY ?? "",
    action: env.WORLD_ACTION ?? "vertigo-capacity-v1",
    environment: (env.WORLD_EXPECTED_ENVIRONMENT ?? "sandbox") as
      | "staging"
      | "sandbox"
      | "production",
    humanSalt: env.HUMAN_ID_SALT ?? "",
    capacityKey: env.CAPACITY_SIGNER_PRIVATE_KEY as Address | undefined,
    gate: env.CAPACITY_GATE_ADDRESS as Address | undefined,
    engine: env.ENGINE_ADDRESS as Address | undefined,
  },
  broadcast: (value) => {
    for (const client of wss.clients)
      if (client.readyState === 1) client.send(JSON.stringify(value));
  },
});
const server = serve(
  { fetch: app.fetch, port, hostname: "127.0.0.1" },
  (info) =>
    console.log(
      `Vertigo API http://127.0.0.1:${info.port} · ${env.VERTIGO_MODE ?? "fixture"} mode`,
    ),
);
server.on("upgrade", (request, socket, head) => {
  if (request.url !== "/ws" || request.headers.origin !== origin) {
    socket.destroy();
    return;
  }
  wss.handleUpgrade(request, socket, head, (ws) => {
    ws.send(JSON.stringify({ type: "snapshot-required", reason: "connected" }));
  });
});
for (const signal of ["SIGTERM", "SIGINT"] as const)
  process.on(signal, () => {
    for (const c of wss.clients) c.close();
    wss.close();
    server.close(() => {
      store.close();
      process.exit(0);
    });
  });
