# Compatibility and first implementation plan

Updated 5 November 2026. Engineer A owns these changes. Preserve Engineer B's web,
API and ENS work; fetch origin at the start and before integration. Do not reset,
force-push or overwrite concurrent work. Use `pnpm sync:check` during active work;
this is a session workflow, not an unattended background monitor.

## Order of work

1. Save the previous source research and read-only Sepolia evidence.
2. Pin Solidity sources as git submodules: SwapVM v1.0.2 at
   32c687c2b73101fc26549e48fa1ff8a4d73afbac; its Aqua 0.1.0 dependency at
   b51f3b6e3c02fa5208e1429f0f14706b025d9dd6; forge-std v1.11.0 resolved to an
   exact commit. Pin solidity-utils 6.9.7 as a source submodule and install OpenZeppelin contracts
   5.4.0 through the contracts workspace; use explicit Foundry remappings.
3. Pin @1inch/aqua-sdk 0.3.0, @1inch/swap-vm-sdk 0.4.0 and viem 2.48.4 in the
   protocol client. Commit one pnpm lockfile. Build/check ABI encoding against
   source; avoid newer default-branch layouts and copied opcode enums.
4. Match compiler 0.8.30/Cancun/viaIR and upstream optimizer settings. Add
   machine-readable dependency pins and a checker for actual installed versions,
   submodule commits, compiler settings and remappings. Make CI run it.
5. Implement the minimal Aqua smoke path with real pinned Aqua code: six-decimal
   test collateral, isolated maker vault, premium collection and one-time delayed
   payout. Keep the controlled smoke resolver explicitly test-only. Test balances,
   reserve limits, ownership, failed transfers and settlement replay.
6. Compile/use the actual SwapVM router. Prove SDK calldata compatibility against
   its five-argument ABI, quote/swap parity and the zero-output rejection with a
   real token pair. Do not pretend the smoke app is the LOPMM adapter.
7. Run frozen installation, workspace checks, Foundry tests and relevant failure
   cases. Re-fetch Engineer B updates, integrate without losing work, commit small
   reviewable changes and push the implementation to origin/main.

## Boundaries and gates

No broadcast or claim of deployed LOPMM. Public Aqua registry stays official;
local tests may instantiate the pinned upstream Aqua contract. Public deployment
requires the funded test environment and passing local/fork tests. Each squad's
production engine, pricing correction, allowance gate, full settlement and factory
remain subsequent milestones. Do not freeze a ledger-only SwapVM ABI: stock
v1.0.2 requires positive output and transfers a real output token. Native custom
instructions/Extruction and meaningful position representation are the next spike.

Frontend/backend runtime libraries remain B-owned and are installed when needed,
not speculative additions. Their workspace dependency versions will be validated
without forcing protocol dependencies into the browser or pricing package.

## Implementation update

Source pinning, the SDK ESM import patch, cross-language calldata fixtures, local
smoke/SwapVM tests and an official-registry Sepolia fork test are implemented.
Solidity utilities use the exact 6.9.7 GitHub commit to avoid bringing an unrelated
Hardhat toolchain/peer conflicts into Foundry. See docs/STATUS.md and docs/SPIKE.md
for final check results. Public deployment and LOPMM execution remain subsequent gates.
