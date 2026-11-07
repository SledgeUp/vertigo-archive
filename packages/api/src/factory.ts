import {
  createEngineReadClient,
  capacityGateAbi,
} from "@vertigo/protocol-client/engine";
import { createApp } from "./app";
import { RedisStore, Store, type DocumentStore } from "./store";
import type { Address } from "@vertigo/interfaces";
import manifest from "../../../deployments/11155111.json";

/**
 * Builds the API from environment variables, for the local Node server and for serverless
 * hosting (the web app's /api route on Vercel). Storage is Upstash Redis when KV_REST_API_* or
 * UPSTASH_REDIS_REST_* is set, otherwise a local SQLite file.
 */
export function createConfiguredApp(
  env: Record<string, string | undefined> = process.env,
  options: { broadcast?: (value: unknown) => void; store?: DocumentStore } = {},
) {
  if (
    env.WORLD_EXPECTED_ENVIRONMENT &&
    !["staging", "sandbox", "production"].includes(
      env.WORLD_EXPECTED_ENVIRONMENT,
    )
  )
    throw new Error("Invalid World environment.");
  const origin = env.WEB_ORIGIN ?? "http://127.0.0.1:3000";
  const store =
    options.store ??
    RedisStore.fromEnv(env) ??
    new Store(env.DATABASE_PATH ?? ".data/vertigo.sqlite");
  const { app } = createApp({
    store,
    mode: env.VERTIGO_MODE ?? "fixture",
    liveManifest: manifest,
    origin,
    rpcUrl: env.RPC_URL,
    rpcProxyOrigins: (env.RPC_PROXY_ORIGINS ?? "")
      .split(",")
      .map((o) => o.trim())
      .filter(Boolean),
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
      verificationRequired: env.WORLD_VERIFICATION_REQUIRED !== "false",
      readBoundHuman:
        env.RPC_URL && env.CAPACITY_GATE_ADDRESS
          ? (wallet) =>
              createEngineReadClient(env.RPC_URL!).readContract({
                address: env.CAPACITY_GATE_ADDRESS as Address,
                abi: capacityGateAbi,
                functionName: "humanOf",
                args: [wallet],
              })
          : undefined,
      capacityKey: env.CAPACITY_SIGNER_PRIVATE_KEY as Address | undefined,
      gate: env.CAPACITY_GATE_ADDRESS as Address | undefined,
      engine: env.ENGINE_ADDRESS as Address | undefined,
    },
    broadcast: options.broadcast,
  });
  return { app, store, origin };
}
