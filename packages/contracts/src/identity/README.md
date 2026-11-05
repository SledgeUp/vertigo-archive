# src/identity

`CapacityGate.sol`: one shared gate for every engine. The backend verifies World
proofs and signs an EIP-712 `CapacityVoucher` (domain `VertigoCapacity` / `1`, the
real chain ID and the gate address; field order as in `packages/interfaces`). The gate
keeps the authoritative counters onchain:

- per pool, per human, per UTC day: `min(voucher.maxSpend, pool personal cap)`
  (demo: 20 test tokens fee-inclusive);
- per human, per UTC day across all promotional (application-funded) pools: the
  global promotional cap (demo: 40). Privately funded pools do not consume it.

`poolId = keccak256(lowercase 0x-prefixed engine address string)`, matching the
issuer. One wallet per human and one human per wallet; a reused nonce with different
contents is rejected; vouchers never reset consumed spend; claims never restore it.
Only engines registered by the gate owner may consume. Tier 1 = verified Proof of Human.

The engine calls `check` during SwapVM quotes and `consume` during swaps, inside the
same atomic trade, so no direct path can trade without a voucher. The voucher signer
is a trusted backend key that the owner can rotate; pause blocks all new trades.
