/**
 * Read-only validation of the legacy read and claim workflows (PR #46 review). Uses only an RPC
 * and the deployment manifest: no World ID, capacity-signer or venue configuration.
 *
 *   RPC_URL=<Sepolia RPC> pnpm exec tsx src/validate-legacy.ts <inventory.json>
 *
 * For every distinct holder of an open position in the inventory it loads the portfolio through
 * the API's own readPortfolio and simulates (eth_call, no signature) every claim it offers.
 */
import { readFileSync } from "node:fs";
import type { Address } from "viem";
import manifest from "../../../deployments/11155111.json";
import { LiveService } from "./live";
import { readPortfolio } from "./portfolio";
import { Store } from "./store";

const rpc = process.env.RPC_URL;
const file = process.argv[2];
if (!rpc || !file) throw new Error("Usage: RPC_URL=... tsx src/validate-legacy.ts <inventory.json>");
for (const name of Object.keys(process.env))
  if (/^(WORLD_|CAPACITY_|HUMAN_ID_SALT)/.test(name)) throw new Error(`Unset ${name}: this check must run without World config.`);

const inventory = JSON.parse(readFileSync(file, "utf8"));
const store = new Store();
const live = new LiveService(manifest, rpc, store);
const open = inventory.engines.flatMap((e: any) =>
  e.positionsList
    .filter((p: any) => p.status === "pending_resolution" || p.status.startsWith("claimable"))
    .map((p: any) => ({ ...p, engine: e.engine })),
);
const holders = [...new Set(open.map((p: any) => p.holder.toLowerCase()))] as Address[];
const rows = [];
let claimOk = 0,
  claimTotal = 0,
  mismatches = 0;
try {
  for (const wallet of holders) {
    const expected = open.filter((p: any) => p.holder.toLowerCase() === wallet);
    const portfolio = await readPortfolio(live, wallet);
    const shown = portfolio.positions.filter((p: any) => p.status !== "claimed" && p.status !== "sold");
    const claims = shown.filter((p: any) => p.canClaim);
    let passed = 0;
    for (const p of claims) {
      claimTotal++;
      try {
        await live.client.call({ account: wallet, to: p.claim.to, data: p.claim.data });
        passed++;
        claimOk++;
      } catch {
        // counted as a failure below
      }
    }
    const expectedClaimable = expected.filter((p: any) => p.status.startsWith("claimable")).length;
    const match = shown.length === expected.length && claims.length === expectedClaimable;
    if (!match) mismatches++;
    rows.push({
      wallet,
      openInInventory: expected.length,
      openInPortfolio: shown.length,
      claimableInInventory: expectedClaimable,
      claimOffered: claims.length,
      claimSimulationsPassed: passed,
      failedSquads: portfolio.failedSquads,
      match,
    });
  }
} finally {
  store.close();
}
console.log(JSON.stringify({ holders: holders.length, claimTotal, claimOk, mismatches, rows }, null, 2));
if (mismatches || claimOk !== claimTotal) process.exit(1);
