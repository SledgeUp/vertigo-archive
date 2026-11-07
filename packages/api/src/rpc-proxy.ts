import type { Hono } from "hono";
import { cors } from "hono/cors";

/** Read-only JSON-RPC methods the browser apps need; anything else is refused. */
const READ_METHODS = new Set([
  "eth_chainId",
  "net_version",
  "eth_blockNumber",
  "eth_call",
  "eth_estimateGas",
  "eth_getBalance",
  "eth_getCode",
  "eth_getStorageAt",
  "eth_getLogs",
  "eth_getBlockByNumber",
  "eth_getBlockByHash",
  "eth_getTransactionByHash",
  "eth_getTransactionReceipt",
  "eth_getTransactionCount",
  "eth_gasPrice",
  "eth_maxPriorityFeePerGas",
  "eth_feeHistory",
]);
const MAX_BATCH = 100;

/**
 * POST /api/rpc: forwards read-only Sepolia JSON-RPC to the server's RPC list (the keyed provider
 * first, then fallbacks), so browsers neither hit public-node rate limits nor see the RPC key.
 * Registered before the app-wide origin check; `origins` are the sites allowed to call it.
 */
export function mountRpcProxy(app: Hono, rpcUrls: string[], origins: string[]) {
  if (!rpcUrls.length) return;
  app.use("/api/rpc", cors({ origin: origins, allowMethods: ["POST", "OPTIONS"] }));
  app.post("/api/rpc", async (c) => {
    let body: unknown;
    try {
      body = await c.req.json();
    } catch {
      return c.json({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } }, 400);
    }
    const calls = Array.isArray(body) ? body : [body];
    if (
      !calls.length ||
      calls.length > MAX_BATCH ||
      calls.some((r) => !r || typeof r !== "object" || !READ_METHODS.has((r as { method?: string }).method ?? ""))
    )
      return c.json({ jsonrpc: "2.0", id: null, error: { code: -32601, message: "Method not allowed" } }, 403);
    const payload = JSON.stringify(body);
    for (const url of rpcUrls) {
      try {
        const res = await fetch(url, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: payload,
          signal: AbortSignal.timeout(15000),
        });
        if (res.status === 429 || res.status >= 500) continue;
        const text = await res.text();
        // A provider-side range limit or pruned history on eth_getLogs comes back as a JSON-RPC
        // error; try the next.
        if (rpcUrls.length > 1 && url !== rpcUrls.at(-1) && /block range|range limit|exceed|pruned|history/i.test(text)) continue;
        return c.body(text, res.status as 200, { "content-type": "application/json", "cache-control": "no-store" });
      } catch {
        continue;
      }
    }
    return c.json({ jsonrpc: "2.0", id: null, error: { code: -32603, message: "Upstream RPC unavailable" } }, 502);
  });
}
