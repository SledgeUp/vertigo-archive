import { LiveService } from "./live";
import { WorldService } from "./world";
import { Store } from "./store";
import manifest from "../../../deployments/11155111.json";
process.loadEnvFile("../../.env");
const e = process.env,
  store = new Store();
const world = new WorldService(store, {
  appId: e.WORLD_APP_ID!,
  rpId: e.WORLD_RP_ID!,
  signingKey: e.WORLD_RP_SIGNING_KEY!,
  action: e.WORLD_ACTION!,
  environment: e.WORLD_EXPECTED_ENVIRONMENT as "staging" | "production",
  humanSalt: e.HUMAN_ID_SALT!,
  capacityKey: e.CAPACITY_SIGNER_PRIVATE_KEY as `0x${string}`,
  gate: manifest.gate as `0x${string}`,
  engine: manifest.squadEngine as `0x${string}`,
});
const live = new LiveService(manifest, e.RPC_URL!, store, world);
try {
  for (const id of ["mumbai", "public"]) {
    const market = await live.market(id);
    console.log(
      JSON.stringify({
        engine: id,
        address: market.engine,
        events: market.events.map((e: any) => ({
          id: e.id,
          state: e.state,
          question: e.question,
        })),
        signerAndBindingsVerified: true,
      }),
    );
  }
} finally {
  store.close();
}
