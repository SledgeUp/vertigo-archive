import { it, expect } from "vitest";
import { ApiError } from "@vertigo/protocol-client";
import { worldVerificationFailure } from "./world-errors";
it("explains duplicate simulator identities without pretending another wallet is another identity", () => {
  expect(
    worldVerificationFailure(
      new ApiError("IDENTITY_ALREADY_BOUND", "already bound", 409),
    ),
  ).toContain("different simulator identity");
  expect(
    worldVerificationFailure(
      new ApiError("IDENTITY_ALREADY_BOUND", "already bound", 409),
    ),
  ).toContain("[IDENTITY_ALREADY_BOUND]");
});
it("preserves the public backend proof rejection reason", () => {
  expect(
    worldVerificationFailure(
      new ApiError("INVALID_PROOF", "World rejected the proof.", 400),
    ),
  ).toBe("World rejected the proof. [INVALID_PROOF]");
});
it("does not expose arbitrary error objects or unrecognized server messages", () => {
  expect(worldVerificationFailure(new Error("private proof"))).not.toContain(
    "private proof",
  );
  expect(
    worldVerificationFailure(new ApiError("OTHER", "sensitive payload", 500)),
  ).not.toContain("sensitive payload");
});
