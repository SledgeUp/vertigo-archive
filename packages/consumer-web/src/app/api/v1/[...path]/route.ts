import {
  createConsumerApi,
  economics,
  overtimeVenue,
  postgres,
  type Database,
} from "@vertigo/consumer-api";
import {
  configuredOrigin,
  verifiedIdentity,
} from "../../../../lib/auth-server";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
let runtimeDatabase: Promise<Database> | undefined;
// Engineer A economics (sandbox credits): pools, competitions, ledger, resolution jobs.
const econ = economics({
  grantEpoch: Number(process.env.CONSUMER_GRANT_EPOCH ?? 1),
  venue: overtimeVenue({ apiKey: process.env.OVERTIME_API_KEY }),
});
async function databaseForRequest() {
  const dsn = process.env.CONSUMER_DATABASE_URL;
  if (!dsn) return undefined;
  if (!runtimeDatabase) {
    runtimeDatabase = (async () => {
      const pool = postgres(dsn);
      try {
        const { rows } = await pool.query<{ role: string }>(
          "SELECT current_user AS role",
        );
        if (rows[0]?.role !== "consumer_runtime")
          throw new Error("Unexpected database role.");
        return pool;
      } catch (error) {
        await pool.close();
        throw error;
      }
    })();
  }
  try {
    return await runtimeDatabase;
  } catch {
    runtimeDatabase = undefined;
    throw new Error("Consumer runtime database unavailable.");
  }
}
async function handler(request: Request) {
  let database: Database | undefined;
  try {
    if (
      !["sandbox", "testnet"].includes(
        process.env.CONSUMER_ENVIRONMENT ?? "sandbox",
      )
    )
      throw new Error("Unsupported consumer environment.");
    database = await databaseForRequest();
  } catch {
    return Response.json(
      {
        ok: false,
        error: {
          code: "UNAVAILABLE",
          message:
            "The consumer database or environment is not configured correctly.",
        },
      },
      { status: 503, headers: { "Cache-Control": "private, no-store" } },
    );
  }
  return createConsumerApi({
    db: database,
    practiceEnabled: process.env.CONSUMER_ENVIRONMENT === "sandbox",
    origin: configuredOrigin(),
    authenticate: verifiedIdentity,
    jobSecret: process.env.CONSUMER_JOB_SECRET,
    // Sandbox only until the funded-release gate; testnet/live use their own adapters.
    mountEconomics:
      process.env.CONSUMER_ENVIRONMENT === "sandbox" ? econ.mount : undefined,
    drainJobs:
      database && process.env.CONSUMER_ENVIRONMENT === "sandbox"
        ? () => econ.drain(database!)
        : undefined,
  }).fetch(request);
}
export { handler as GET, handler as POST, handler as PATCH };
