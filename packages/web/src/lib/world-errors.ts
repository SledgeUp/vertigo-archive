import { ApiError } from "@vertigo/protocol-client";
/** Only surface our API's safe, public error messages. Never echo proof/transport objects. */
export function worldVerificationFailure(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.code === "IDENTITY_ALREADY_BOUND")
      return "This test identity or wallet is already linked. Select a different simulator identity for an unbound wallet; switching wallets or using incognito does not create a new identity. [IDENTITY_ALREADY_BOUND]";
    if (
      [
        "INVALID_PROOF",
        "UPSTREAM_UNAVAILABLE",
        "WORLD_NOT_CONFIGURED",
        "FRESH_WORLD_PROOF_REQUIRED",
        "UNAUTHENTICATED",
        "BACKEND_UNAVAILABLE",
      ].includes(error.code)
    )
      return `${error.message} [${error.code}]`;
  }
  return "World verification could not be completed. Start a fresh verification request and try again. No capacity was granted.";
}
