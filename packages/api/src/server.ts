import { serve } from "@hono/node-server";
import { WebSocketServer } from "ws";
import { createConfiguredApp } from "./factory";
const env = process.env,
  port = Number(env.API_PORT ?? 4000);
if (!Number.isInteger(port) || port < 1 || port > 65535)
  throw new Error("Invalid API_PORT.");
const wss = new WebSocketServer({ noServer: true, maxPayload: 1024 });
const { app, store, origin } = createConfiguredApp(env, {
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
