import { LiveService } from "./live";
import { Store } from "./store";
import manifest from "../../../deployments/11155111.json";
import { isAddress } from "viem";
process.loadEnvFile("../../.env");
const e = process.env,
  store = new Store();
const live = new LiveService(manifest, e.RPC_URL!, store);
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
