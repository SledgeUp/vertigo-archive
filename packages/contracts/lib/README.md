# Pinned Solidity dependencies

Aqua 0.1.0, SwapVM v1.0.2, solidity-utils 6.9.7 and forge-std v1.11.0 are exact
GitHub submodule commits. Initialize with `git submodule update --init --recursive`.
Do not use `git submodule update --remote`: that would introduce unreviewed drift.
OpenZeppelin contracts 5.4.0 is pinned in this workspace's package.json/lockfile.
Use `pnpm check:compatibility` to validate revisions, installed packages and imports.
