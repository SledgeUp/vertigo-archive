# Solidity pricing milestone

Parent: origin/main (merge 20f1f06). Work branch: codex/engine-a-solidity-pricing.

1. Port the bounded WAD log/exp, largest-remainder allocation and mask ordering.
   Match TypeScript's 36-decimal intermediates and signed floor division exactly;
   do not substitute a different logarithm with different rounding without parity.
2. Implement a pure selected-book pricing library: at most seven ordered subset
   blocks, no token custody, external calls or identity/settlement authority.
3. Port feasible targets, no-change tolerance, cost/fee rounding, canonicalization,
   scenario payouts and Void averaging. Budget search stays offchain and discrete.
4. Generate 10,000 seeded TS input/result hashes and compare exact Solidity results
   in bounded Foundry batches. Fixtures are reproducible generated artifacts,
   not a large committed dataset. Keep meaningful failure diagnostics and vectors.
5. Measure deployed size and one/two/three-leg pricing gas. Keep the router thin:
   passing numerical parity is not custom SwapVM execution or a protected engine.
6. Run the combined workspace checks, fetch/rebase origin/main, push this branch.
   Keep Team B's fixture/live distinction and shared app boundaries intact.
