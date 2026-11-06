import { randomBytes, createHash } from "node:crypto";
import { getAddress, verifyMessage } from "viem";
import { VertigoError, type Address } from "@vertigo/interfaces";
import type { DocumentStore } from "./store";
export const tokenHash = (v: string) =>
  createHash("sha256").update(v).digest("hex");
export interface Session {
  id: string;
  wallet: Address;
  expiresAt: number;
}
export class Auth {
  constructor(
    readonly store: DocumentStore,
    readonly domain: string,
    readonly now = () => Math.floor(Date.now() / 1000),
  ) {}
  async challenge(wallet: string) {
    let address: Address;
    try {
      address = getAddress(wallet);
    } catch {
      throw new VertigoError("INVALID_WALLET", "Enter a valid wallet address.");
    }
    const id = randomBytes(24).toString("hex"),
      expiresAt = this.now() + 300;
    const message = `Vertigo wallet authentication
Origin: ${this.domain}
Wallet: ${address}
Chain: 11155111
Nonce: ${id}
Expires: ${expiresAt}
This signature does not authorize a token transfer.`;
    await this.store.set("challenge", id, { wallet: address, message, expiresAt });
    return { id, message, expiresAt };
  }
  async verify(id: string, signature: `0x${string}`) {
    const c = await this.store.get<{
      wallet: Address;
      message: string;
      expiresAt: number;
    }>("challenge", id);
    if (!c || c.expiresAt <= this.now())
      throw new VertigoError(
        "INVALID_CHALLENGE",
        "Challenge expired or already used.",
        401,
      );
    let valid = false;
    try {
      valid = await verifyMessage({
        address: c.wallet,
        message: c.message,
        signature,
      });
    } catch {}
    if (!valid)
      throw new VertigoError(
        "INVALID_SIGNATURE",
        "Wallet signature is invalid.",
        401,
      );
    if (!(await this.store.delete("challenge", id)))
      throw new VertigoError(
        "INVALID_CHALLENGE",
        "Challenge already used.",
        401,
      );
    const token = randomBytes(32).toString("hex"),
      session: Session = {
        id: tokenHash(token),
        wallet: c.wallet,
        expiresAt: this.now() + 3600,
      };
    await this.store.set("session", session.id, session);
    return { token, session };
  }
  async session(token: string | undefined) {
    const s = token
      ? await this.store.get<Session>("session", tokenHash(token))
      : undefined;
    if (!s || s.expiresAt <= this.now())
      throw new VertigoError(
        "UNAUTHENTICATED",
        "Connect and authenticate your wallet.",
        401,
      );
    return s;
  }
}
