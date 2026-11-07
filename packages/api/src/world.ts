import { signRequest } from "@worldcoin/idkit-core/signing";
import { hashSignal } from "@worldcoin/idkit-core";
import { createHmac, randomBytes } from "node:crypto";
import { privateKeyToAccount } from "viem/accounts";
import { keccak256, stringToHex, isAddress, type Hex } from "viem";
import {
  VertigoError,
  capacityTypes,
  type Address,
  type CapacityVoucher,
} from "@vertigo/interfaces";
import type { DocumentStore } from "./store";
import type { Session } from "./auth";
export interface WorldConfig {
  appId: string;
  rpId: string;
  signingKey: string;
  action: string;
  environment: "staging" | "sandbox" | "production";
  humanSalt: string;
  verificationRequired?: boolean;
  readBoundHuman?: (wallet: Address) => Promise<Hex>;
  capacityKey?: Hex;
  gate?: Address;
  engine?: Address;
}
interface Pending {
  session: string;
  wallet: Address;
  expiresAt: number;
  signal: string;
}
export class WorldService {
  constructor(
    readonly store: DocumentStore,
    readonly config: WorldConfig,
    readonly fetcher: typeof fetch = fetch,
    readonly now = () => Math.floor(Date.now() / 1000),
  ) {}
  async status(session: Session) {
    const binding = await this.store.get<{
      humanId: Address;
      environment?: string;
      rpId?: string;
      action?: string;
      verifiedAt?: number;
    }>("wallet", session.wallet.toLowerCase());
    const matches =
      !!binding &&
      binding.environment === this.config.environment &&
      (!binding.rpId || binding.rpId === this.config.rpId) &&
      (!binding.action || binding.action === this.config.action);
    return {
      verified: matches,
      environment: matches ? (binding.environment ?? null) : null,
      verifiedAt: matches ? (binding.verifiedAt ?? null) : null,
    };
  }
  async request(session: Session) {
    const c = this.config;
    if (
      !c.appId.startsWith("app_") ||
      !c.rpId.startsWith("rp_") ||
      !c.signingKey ||
      c.humanSalt.length < 32
    )
      throw new VertigoError(
        "WORLD_NOT_CONFIGURED",
        "Configure the World portal app, RP key and private identity salt.",
        503,
      );
    const r = signRequest({
        signingKeyHex: c.signingKey,
        action: c.action,
        ttl: 300,
      }),
      signal = session.wallet.toLowerCase();
    await this.store.set("rp", r.nonce, {
      session: session.id,
      wallet: session.wallet,
      expiresAt: r.expiresAt,
      signal,
    } satisfies Pending);
    return {
      appId: c.appId,
      action: c.action,
      environment: c.environment,
      signal,
      rp_context: {
        rp_id: c.rpId,
        nonce: r.nonce,
        created_at: r.createdAt,
        expires_at: r.expiresAt,
        signature: r.sig,
      },
    };
  }
  async verify(session: Session, payload: unknown) {
    const c = this.config,
      p = payload as Record<string, unknown>;
    if (
      !p ||
      typeof p !== "object" ||
      p.protocol_version !== "4.0" ||
      p.environment !== c.environment ||
      p.action !== c.action ||
      typeof p.nonce !== "string"
    )
      throw new VertigoError(
        "INVALID_PROOF",
        "Unexpected proof protocol, action or environment.",
      );
    const pending = await this.store.get<Pending>("rp", p.nonce);
    if (
      !pending ||
      pending.session !== session.id ||
      pending.wallet !== session.wallet ||
      pending.expiresAt <= this.now()
    )
      throw new VertigoError(
        "INVALID_PROOF",
        "Proof request expired or belongs to another session.",
      );
    const rs = p.responses;
    if (!Array.isArray(rs) || rs.length !== 1)
      throw new VertigoError(
        "INVALID_PROOF",
        "Exactly one Proof of Human response is required.",
      );
    const response = rs[0] as Record<string, unknown>;
    if (
      response.identifier !== "proof_of_human" ||
      response.issuer_schema_id !== 1 ||
      typeof response.signal_hash !== "string" ||
      !/^0x[0-9a-fA-F]{1,64}$/.test(response.signal_hash) ||
      BigInt(response.signal_hash) !== BigInt(hashSignal(pending.signal)) ||
      typeof response.nullifier !== "string" ||
      !/^0x[0-9a-fA-F]{1,64}$/.test(response.nullifier)
    )
      throw new VertigoError(
        "INVALID_PROOF",
        "Credential or wallet signal does not match.",
      );
    let upstream: Response;
    try {
      upstream = await this.fetcher(
        `https://developer.world.org/api/v4/verify/${encodeURIComponent(c.rpId)}`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(payload),
          signal: AbortSignal.timeout(15000),
        },
      );
    } catch {
      throw new VertigoError(
        "UPSTREAM_UNAVAILABLE",
        "World verification is unavailable; try again.",
        503,
      );
    }
    if (!upstream.ok)
      throw new VertigoError("INVALID_PROOF", "World rejected the proof.");
    const verified = (await upstream.json()) as Record<string, unknown>;
    if (verified.success !== true || verified.environment !== c.environment)
      throw new VertigoError(
        "INVALID_PROOF",
        "World did not validate the expected environment.",
      );
    const humanId = ("0x" +
      createHmac("sha256", c.humanSalt)
        .update(
          c.rpId + ":" + c.action + ":" + BigInt(response.nullifier).toString(),
        )
        .digest("hex")) as Address;
    await this.store.transaction(async () => {
      const bound = await this.store.get<{ wallet: Address }>("human", humanId);
      if (bound && bound.wallet.toLowerCase() !== session.wallet.toLowerCase())
        throw new VertigoError(
          "IDENTITY_ALREADY_BOUND",
          "This person is already bound to another wallet.",
          409,
        );
      const walletBound = await this.store.get<{ humanId: Address }>(
        "wallet",
        session.wallet.toLowerCase(),
      );
      if (walletBound && walletBound.humanId !== humanId)
        throw new VertigoError(
          "IDENTITY_ALREADY_BOUND",
          "This wallet is already bound to another verified person.",
          409,
        );
      // Single-key atomic steps, so concurrent function instances cannot double-bind.
      if (!(await this.store.delete("rp", p.nonce as string)))
        throw new VertigoError(
          "INVALID_PROOF",
          "Proof request already consumed.",
        );
      if (
        !(await this.store.setIfAbsent("human", humanId, {
          wallet: session.wallet,
        }))
      ) {
        const current = await this.store.get<{ wallet: Address }>(
          "human",
          humanId,
        );
        if (
          current &&
          current.wallet.toLowerCase() !== session.wallet.toLowerCase()
        )
          throw new VertigoError(
            "IDENTITY_ALREADY_BOUND",
            "This person is already bound to another wallet.",
            409,
          );
      }
      await this.store.set("wallet", session.wallet.toLowerCase(), {
        humanId,
        environment: c.environment,
        rpId: c.rpId,
        action: c.action,
        verifiedAt: this.now(),
      });
    });
    if (!c.capacityKey || !c.gate || !c.engine)
      return {
        verified: true,
        wallet: session.wallet,
        environment: c.environment,
        voucher: null,
        signature: null,
        warning:
          "Identity verified. Live capacity signing requires Engineer A’s deployed gate and engine.",
      };
    return this.issueCapacity(session, c.engine);
  }
  // Server-only identity lookup; keep the same proof freshness rules for quotes and vouchers.
  async verifiedBinding(session: Session) {
    const c = this.config;
    const binding = await this.store.get<{
      humanId: Address;
      environment?: string;
      rpId?: string;
      action?: string;
      verifiedAt?: number;
    }>("wallet", session.wallet.toLowerCase());
    if (
      !binding ||
      binding.environment !== c.environment ||
      binding.rpId !== c.rpId ||
      binding.action !== c.action ||
      !binding.verifiedAt ||
      this.now() - binding.verifiedAt > 3600
    )
      throw new VertigoError(
        "FRESH_WORLD_PROOF_REQUIRED",
        "Verify with World ID again to authorize live trading.",
        403,
      );
    return binding;
  }
  async capacityBinding(session: Session) {
    if (this.config.verificationRequired !== false)
      return this.verifiedBinding(session);
    if (!this.config.readBoundHuman || this.config.humanSalt.length < 32)
      throw new VertigoError(
        "INVALID_CONFIG",
        "Capacity identity lookup is not configured.",
        503,
      );
    // Preserve the deployed binding. A failed read must never create a replacement identity.
    const bound = await this.config.readBoundHuman(session.wallet);
    const humanId =
      BigInt(bound) !== 0n
        ? bound
        : (("0x" +
            createHmac("sha256", this.config.humanSalt)
              .update("unverified-wallet:" + session.wallet.toLowerCase())
              .digest("hex")) as Hex);
    // This authorizes capacity only; never persist a fabricated World verification.
    return { humanId };
  }
  async issueCapacity(session: Session, engine: Address) {
    const c = this.config;
    const binding = await this.capacityBinding(session);
    if (!c.capacityKey || !c.gate || !isAddress(c.gate) || !isAddress(engine))
      throw new VertigoError(
        "INVALID_CONFIG",
        "Capacity signer and gate are required.",
        503,
      );
    const humanId = binding.humanId;
    const epoch = String(Math.floor(this.now() / 86400)),
      nonce = String(
        BigInt(
          "0x" +
            createHmac("sha256", c.humanSalt)
              .update(session.id + ":" + randomBytes(32).toString("hex"))
              .digest("hex"),
        ),
      );
    const voucher: CapacityVoucher = {
      poolId: keccak256(stringToHex(engine.toLowerCase())),
      humanId,
      wallet: session.wallet,
      tier: 1,
      epoch,
      maxSpend: "20000000",
      expiresAt: String(this.now() + 600),
      nonce,
    };
    const account = privateKeyToAccount(c.capacityKey);
    const signature = await account.signTypedData({
      domain: {
        name: "VertigoCapacity",
        version: "1",
        chainId: 11155111,
        verifyingContract: c.gate,
      },
      types: capacityTypes,
      primaryType: "CapacityVoucher",
      message: {
        ...voucher,
        epoch: BigInt(voucher.epoch),
        maxSpend: BigInt(voucher.maxSpend),
        expiresAt: BigInt(voucher.expiresAt),
        nonce: BigInt(voucher.nonce),
      },
    });
    return {
      verified: (await this.status(session)).verified,
      wallet: session.wallet,
      environment: c.environment,
      voucher,
      signature,
      signer: account.address,
    };
  }
}
