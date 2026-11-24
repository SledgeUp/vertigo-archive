"use client";
import { createBrowserClient } from "@supabase/ssr";
export const authConfigured = !!(
  process.env.NEXT_PUBLIC_SUPABASE_URL &&
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY
);
export function browserAuth() {
  if (!authConfigured) throw new Error("Sign-in is not configured yet.");
  return createBrowserClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
    {
      cookieOptions: {
        name: "vertigo-consumer-auth",
        sameSite: "lax",
        path: "/",
      },
    },
  );
}
