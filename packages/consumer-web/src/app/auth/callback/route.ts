import { NextResponse } from "next/server";
import { configuredOrigin, serverAuth } from "../../../lib/auth-server";
export const runtime = "nodejs";
export async function GET(request: Request) {
  const code = new URL(request.url).searchParams.get("code"),
    origin = configuredOrigin();
  let success = false;
  try {
    const auth = await serverAuth();
    if (auth && code) {
      const result = await auth.auth.exchangeCodeForSession(code);
      success = !result.error;
    }
  } catch {
    /* Do not expose provider failure details or authorization codes. */
  }
  // Invite token stays in browser session storage, never in an external redirect URL.
  const response = NextResponse.redirect(
    new URL(success ? "/" : "/?authError=1", origin),
  );
  response.headers.set("Cache-Control", "private, no-store");
  response.headers.set("Referrer-Policy", "no-referrer");
  return response;
}
