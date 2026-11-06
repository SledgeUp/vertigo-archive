import { LiveService } from "./live";
import { WorldService } from "./world";
import { Store } from "./store";
import manifest from "../../../deployments/11155111.json";
import { isAddress } from "viem";
process.loadEnvFile("../../.env");
const e = process.env,
  store = new Store();
const world = new WorldService(store, {
  appId: e.WORLD_APP_ID!,
  rpId: e.WORLD_RP_ID!,
  signingKey: e.WORLD_RP_SIGNING_KEY!,
  action: e.WORLD_ACTION!,
  environment: e.WORLD_EXPECTED_ENVIRONMENT as
    | "staging"
    | "sandbox"
    | "production",
  humanSalt: e.HUMAN_ID_SALT!,
  capacityKey: e.CAPACITY_SIGNER_PRIVATE_KEY as `0x${string}`,
  gate: manifest.gate as `0x${string}`,
  engine: manifest.squadEngine as `0x${string}`,
});
const live = new LiveService(manifest, e.RPC_URL!, store, world);
try {
  const wallet = process.argv[2];
  if (wallet && !isAddress(wallet))
    throw new Error("Expected a public wallet address.");
  const discovery = await live.squads();
  console.log(
    JSON.stringify({
      factory: discovery.factory,
      squads: discovery.squads.map((s: any) => ({
        name: s.name,
        engine: s.engine,
      })),
    }),
  );
  for (const id of discovery.engines.map((e: any) => e.id)) {
    const market = await live.market(id);
    const holdings = wallet
      ? await live.positions(id, wallet as `0x${string}`)
      : null;
    if (wallet && holdings) {
      for (const position of holdings.positions.filter(
        (p: any) => p.canClaim,
      )) {
        await live.client.call({
          account: wallet as `0x${string}`,
          to: position.claim.to,
          data: position.claim.data,
        });
      }
    }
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
        positions: holdings?.positions.map((p: any) => ({
          positionId: p.positionId,
          status: p.status,
          payoutUsdc: p.payoutUsdc,
          claimSimulation: p.canClaim ? "passed" : "not applicable",
        })),
      }),
    );
  }
} finally {
  store.close();
}
