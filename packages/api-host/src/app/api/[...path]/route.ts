import { handle } from "hono/vercel";
import { createConfiguredApp } from "@vertigo/api/factory";

// The Hono API as one Node function. The web project rewrites /api/* to this deployment.
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const { app } = createConfiguredApp(process.env);
const handler = handle(app);

export const GET = handler;
export const POST = handler;
export const PUT = handler;
export const DELETE = handler;
export const OPTIONS = handler;
