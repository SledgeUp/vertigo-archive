# Execution evidence

Status: not run. No deployment or partner qualification is claimed.

Selected delivery route: custom SwapVM with LOPMM execution on Sepolia. First prove
Aqua premium-in/payout-out plumbing with a minimal custom AquaApp. This smoke test
is not SwapVM integration and does not establish the SwapVM scoring preference.

Record compiler, chain, exact upstream commits, RPC code checks, registry/router
binding, strategy bytes/hash, transfer amounts, real/virtual balances, receipts,
block numbers, gas, failure traces and mentor answers. Never record keys.

| Gate | Required evidence | Status |
| --- | --- | --- |
| Aqua smoke | Protected maker vault, test collateral, push premium, pull payout, balance assertions | Pending |
| SwapVM S1/S2 | Static preview plus custom instruction; atomic payment and position creation | Pending |
| Position representation S3 | Meaningful ownership/payout rights; no decorative receipt token | Pending |
| Sepolia S4 | Official registry verification, matching custom router, 3-leg gas | Pending |
| Mentor confirmation | Delayed claims and ledger versus outcome-token path qualify | Pending |

Candidate official registry from the supplied brief:
`0x1111113ccf1426a8e30e2bff5e005d929bf6a90a`. Reverify code before use.
The supplied brief states the current standard router is absent on Sepolia;
our modified v1.0.2 router must bind to the selected registry.

Uniswap v4 is research/fallback context only. Do not scaffold a second adapter
without a concrete blocker and a recorded team decision.
