# Next executable spike

Checklist retained from research. Pinning and local/fork Aqua plumbing now pass;
see ../SPIKE.md. No public broadcast or LOPMM execution is claimed.

## 1. Pin and compile

Install upstream Aqua at b51f3b6e3c02fa5208e1429f0f14706b025d9dd6 and SwapVM
at 32c687c2b73101fc26549e48fa1ff8a4d73afbac as submodules/dependencies. Match
Solidity utility/OpenZeppelin versions from upstream. Add exact remappings and
record revisions. Build with 0.8.30/Cancun/optimizer/viaIR. Dependencies were installed during the subsequent implementation pass. Check licenses before publishing extensions.

## 2. Minimal Aqua fund movement

Implement six-decimal Vertigo test collateral, a protected maker vault and a
minimal custom AquaApp. Register one collateral strategy from the vault; approve
the registry, not the app. Collect a premium with push and later pay a stored,
once-only authorized claim with pull. Assert actual/virtual balances, failed
payment rollback, unauthorized/repeated claims and insufficient inventory.

Run local unit/integration tests, then a read-only fork of the official Sepolia
registry. Use a funded test key for public deployment only after test gates pass.
Never write keys/secret RPC endpoints into evidence. Save receipts for any broadcast.
This smoke app tests Aqua plumbing; it is not the SwapVM scoring deliverable.

## 3. Settle meaningful positions through SwapVM

Prove the zero-output rejection with a negative test first. Compare a custom native
LOPMM instruction and Extruction-backed external engine with the same economic
model. Determine the meaningful token-out/position representation before freezing
ABI. If ledger-only execution requires router changes, show the precise changes
and preserve authorization, thresholds, quote parity and all-or-nothing settlement.
No zero-value/dummy token used merely to trigger Swapped.

Test static quote makes no state changes, quote/swap amounts agree, malformed
payloads revert, altered engine/version/owner fail, settlement failure rolls back
position/state/allowances and every transfer is accounted once. Enforce the real
user identity when msg.sender is an adapter. Test reentrancy across strategies,
not just the upstream per-order lock. Measure router runtime size and three-leg gas.

## 4. Mentor questions that remain judgments

1. Does an LMSR/LOPMM vault strategy with delayed outcome claims meet the intended
   sophisticated-position criterion?
2. Does a ledger-only position created in a modified SwapVM execution path count
   for the SwapVM preference, or should tokenOut be actual redeemable shares?
3. Is resolution-time pull outside an instant swap acceptable, and what app/row
   ownership pattern do you recommend for claims?
4. Confirm our own modified v1.0.2 router with the official Sepolia registry is an
   acceptable setup. Describe program credential policy separately from World.

Do not send external messages automatically; record answers in docs/SPIKE.md.

## Handoff to B

Provide reviewed types, immutable payout fixtures, signing encodings, generated
ABI, ready transaction builders, exact router registry binding, deployment blocks,
real receipts and known failures. B should not need to construct opcode bytes.
