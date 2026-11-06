# 1inch Aqua / SwapVM engineering reference

Research date: 5 November 2026. Owner: Engineer A.

- **[Live integration for judges: call path, addresses, transactions](LIVE_INTEGRATION.md)**
- [Integration notes and source corrections](INTEGRATION.md)
- [Next spike and acceptance criteria](SPIKE_PLAN.md)
- [Implemented compatibility results](COMPATIBILITY_RESULTS.json)
- [All 67 official documentation links and content hashes](SOURCE_INDEX.md)
- [Machine-readable source revisions and SDK metadata](SOURCES.json)
- [Opcode table from SwapVM v1.0.2](OPCODES.v1.0.2.json)
- [Read-only Sepolia evidence](evidence-sepolia-2026-11-05.json)

Scope: Aqua, SwapVM, registry lifecycle, maker vaults, program/traits encoding,
custom instructions/Extruction, fees/access, SDKs, events, addresses and Mumbai
qualification. The full official Aqua markdown collection is cached locally under
`.cache/1inch-docs/2026-11-05/` (ignored). These notes summarize findings; they do not
redistribute upstream contract code or full documentation.

Source priority: inspected version-specific code for implementation behavior;
per-chain RPC reads for deployment availability; address docs for official identity;
ETHGlobal prize page for published qualification; mentor answers for ambiguous
position semantics. A source clone is not a deployment proof. A successful RPC
read is not a contract audit. No public trade/deploy transaction was sent. The subsequent implementation passes
local and official-registry fork checks, as recorded in ../SPIKE.md.
