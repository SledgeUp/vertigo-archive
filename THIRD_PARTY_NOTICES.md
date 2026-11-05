# Upstream components and modifications

Powered by SwapVM — © Degensoft Ltd 2025

The original licenses and notices remain with each pinned dependency. This file
does not relicense those components or declare all of Vertigo MIT.

| Component | Pin | License/notice location |
| --- | --- | --- |
| Aqua | 0.1.0 / b51f3b6e3c02fa5208e1429f0f14706b025d9dd6 | packages/contracts/lib/aqua/LICENSES/Aqua-Source-1.1.txt |
| SwapVM | v1.0.2 / 32c687c2b73101fc26549e48fa1ff8a4d73afbac | packages/contracts/lib/swap-vm/LICENSES/SwapVM-1.1.txt |
| solidity-utils | 6.9.7 / dependency-pins.json | packages/contracts/lib/solidity-utils/LICENSE |
| forge-std | v1.11.0 / dependency-pins.json | packages/contracts/lib/forge-std/LICENSE-APACHE and LICENSE-MIT |
| OpenZeppelin contracts | 5.4.0 | installed package LICENSE |
| Aqua SDK | 0.3.0 | installed package LICENSE |
| SwapVM SDK | 0.4.0 | installed package LICENSE |
| viem | 2.48.4 | installed package LICENSE |

Modification dated 2026-11-05: patches/@1inch__swap-vm-sdk@0.4.0.patch changes the
ESM byte-utils/constants import to include `.js`. It fixes Node ESM resolution;
no pricing, opcode table, signing or ABI behavior is intentionally changed.
Reproduce via frozen pnpm install and the client + Solidity compatibility tests.
The upstream SDK license remains applicable to the modified SDK.

The new Aqua smoke integration and SwapVM-dependent compatibility tests carry the
corresponding upstream SPDX identifiers. New test collateral uses MIT as stated
in its own header. Build/dependency commands are in README.md and the package docs.
Paper/research and AI assistance attribution remain in README.md.
