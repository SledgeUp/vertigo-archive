import { createPublicClient, http, type Address } from "viem";
import { sepolia } from "viem/chains";
import manifest from "../../../../deployments/11155111.json";

/** Addresses come from the committed deployment manifest (proxies stay stable across upgrades). */
export const deployment = manifest as typeof manifest & {
  registry?: string;
  voteResolver?: string;
  uniswap?: { hook: string; poolManager: string; universalRouter: string; pools: Record<string, string> };
};

export const addresses = {
  router: deployment.router as Address,
  collateral: deployment.collateral as Address,
  gate: deployment.gate as Address,
  factory: deployment.factory as Address,
  registry: (deployment.registry ?? "") as Address,
  voteResolver: (deployment.voteResolver ?? "") as Address,
  engineBeacon: deployment.engineBeacon as Address,
  positionsBeacon: deployment.positionsBeacon as Address,
  publicEngine: deployment.engine as Address,
  uniswapHook: (deployment.uniswap?.hook ?? "") as Address,
  poolManager: (deployment.uniswap?.poolManager ?? "") as Address,
};

/** Uniswap v4 pool id per engine, from the rollout receipts. */
export const uniswapPools: Record<string, string> = Object.fromEntries(
  Object.entries(deployment.uniswap?.pools ?? {}).map(([engine, id]) => [engine.toLowerCase(), id]),
);

export const chain = sepolia;
export const rpcUrl =
  process.env.NEXT_PUBLIC_SEPOLIA_RPC || "https://ethereum-sepolia-rpc.publicnode.com";
export const walletConnectProjectId = process.env.NEXT_PUBLIC_WALLETCONNECT_PROJECT_ID ?? "";
export const explorer = "https://sepolia.etherscan.io";

/** Reads are batched into multicalls so the dashboard stays under public RPC rate limits. */
export const publicClient = createPublicClient({
  chain,
  transport: http(rpcUrl, { batch: { wait: 16 }, retryCount: 4 }),
  batch: { multicall: { wait: 16 } },
});

export const COLLATERAL_DECIMALS = 6;
export const MAX_EVENTS = 8;
