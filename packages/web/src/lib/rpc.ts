import { fallback, http } from "viem";

const PUBLIC_RPC = "https://ethereum-sepolia-rpc.publicnode.com";

/**
 * Browser read transport: the app's own /api/rpc proxy first (server-side keyed RPC, no public
 * rate limits), then the public node if the proxy is unreachable.
 */
export function readTransport() {
  const origin = typeof window === "undefined" ? "http://127.0.0.1:3000" : window.location.origin;
  return fallback([
    http(`${origin}/api/rpc`, { batch: { wait: 16 }, retryCount: 2 }),
    http(PUBLIC_RPC, { batch: { wait: 16 }, retryCount: 3 }),
  ]);
}
