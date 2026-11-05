# Status

Updated 5 November 2026. Shared production interface: `0.0.0-draft`.

## Implemented and checked

- Root implementation/compatibility plans and independent frontend/backend/contracts boundaries.
- Exact Aqua 0.1.0, SwapVM v1.0.2, solidity-utils 6.9.7 and forge-std v1.11.0 GitHub
  submodules; OpenZeppelin 5.4.0, SDKs 0.3.0/0.4.0, viem 2.48.4 and one lockfile.
- solc 0.8.30/Cancun/viaIR/optimizer 700 and the pinned upstream Yul optimizer sequence.
- Version/remapping/source-dirty checks, SDK ESM import patch and upstream fetch/report command.
- Aqua test collateral, protected one-strategy vault, fixed-premium/maximum-payout
  smoke app and once-only claims. Test operator is a trusted synthetic resolver.
- Actual stock SwapVM quote/swap token movement, failure rollback and SDK-to-Solidity
  Order/TakerTraits/calldata fixture parity. The standard token-pair client is implemented.
- Sepolia-only smoke deployment script exists but has not been broadcast.

## Validation

Frozen pnpm install and `pnpm check` pass on Node 22.13.1, pnpm 10.33.2, Foundry
1.9.0 and solc 0.8.30. Local suite: 16 Foundry tests and three client tests pass.
The one explicitly network-dependent fork test skips unless SEPOLIA_RPC is supplied;
it has separately passed against the official registry at Sepolia block 12,070,394.
A separate clean recursive clone also passed frozen installation and the full
workspace check on Node 22.13.1, including application of the committed SDK patch.
No public deployment/trade/claim has been sent. Source/SDK evidence and the exact
commands are in [SPIKE.md](SPIKE.md).

## Pending gates

- Q1: corrected target feasibility/no-change policy and monotonic budget search;
  independent high-precision reference, V1–V3 and 10,000 valid parity trades.
- Meaningful position representation and custom LOPMM SwapVM execution; stock v1.0.2
  rejects zero output. The passing XYC test is plumbing, not a parlay strategy.
- Production engine/allowance gate/factory, frozen ABI/signing, ENS/CRE resolution,
  subjective voting/Void and full application integration. Smoke tests do not satisfy
  these gates. Treasury and automation remain later scope.
- Mentor qualification answers, account access and organizer facts remain external.

Next: choose/test the meaningful SwapVM position execution path while developing
adapter-independent pricing; B can use explicit fixtures and build app/ENS/World work.
No whole milestone M0–M8 is marked complete solely by these plumbing tests.

## GitHub coordination

`pnpm sync:check` fetches origin and reports incoming commits without touching local
work. Multiple checks during this session found origin/main still at scaffold
commit 429bf64, with no new B commit. Recheck before integration. This is an active
session practice, not an unattended monitoring service. A owns root/lockfile writes.
