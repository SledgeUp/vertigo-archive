# Integration findings for Vertigo

Research snapshot: 5 November 2026. Published facts, pinned-source observations and
our design choices are distinguished below. Implementation has since pinned these
dependencies and passed local/fork plumbing checks; see ../SPIKE.md for current evidence.

## Mumbai qualification

The standard Aqua App track has $5,000 across $2,500/$1,500/$1,000 awards.
The separate $2,000 continuity track has its own eligibility. Build a custom
Aqua app with a sophisticated DeFi position; demonstrate positions with scripts
or UI, real onchain token transfers (forks allowed), official Aqua/SwapVM contracts
and steady commits. Modified SwapVM redeployments are allowed; SwapVM use scores
higher. The page does not decide whether our ledger-only delayed claim qualifies.

Source: [ETHGlobal 1inch](https://ethglobal.com/events/mumbai/prizes/1inch).

## Layers and boundaries

Aqua accounts for maker liquidity; SwapVM executes pricing programs. A custom
AquaApp can call Aqua directly without using SwapVM. A program is encoded into
an Order, whose bytes become a shipped strategy. Our LOPMM library remains
independent; the execution integration consumes its prices and updates. We still
own event creation, resolution, liabilities, identity caps and claim accounting.

Source: [SwapVM engine](https://business.1inch.com/portal/documentation/aqua/swapvm/swapvm-engine).

## Registry and protected maker

A vault can act as maker by approving Aqua and calling ship itself. ship allocates
virtual balances without moving ERC-20 tokens. pull debits the caller-app's row
and transfers maker → recipient; push transfers caller → maker and credits the
specified app's row. The actual spender for these transfers is Aqua. Custom-app
callback settlement needs a lock before checking the balance increase.

For Vertigo, isolate each engine's backing in a protected vault. Approvals/virtual
allocation alone do not lock claim reserves. The app used for shipping must match
the caller authorized to pull; an engine cannot pull a router's row directly.

Sources: [custom app/vault guide](https://business.1inch.com/portal/documentation/aqua/getting-started/build-an-aquaapp),
[Aqua 0.1.0](https://github.com/1inch/aqua/blob/b51f3b6e3c02fa5208e1429f0f14706b025d9dd6/src/Aqua.sol).

## Virtual balances are not solvency

Rows are keyed by maker/app/hash/token. Multiple strategies can reference the same
real assets. If those assets or allowances disappear, fills fail even when virtual
balances look sufficient. rawBalances does not validate active membership;
safeBalances validates its two token rows. Our maximum-payout reserve policy is
additional protection, not something Aqua provides. Reconcile after claims and
exclude unrelated strategies from protected collateral.

Source: [virtual balances](https://business.1inch.com/portal/documentation/aqua/liquidity-layer/virtual-balances).

## Immutable strategy identity

Ship exact strategy bytes, then use their keccak hash consistently. In Aqua-mode
SwapVM, these bytes are abi.encode(order). Economic state can evolve in engine
storage while the program/immutable parameters remain fixed; that does not permit
changing shipped bytes in place. dock revokes the supplied complete token set.
Do not dock/revoke backing while claims depend on the affected strategy.

Sources: [lifecycle](https://business.1inch.com/portal/documentation/aqua/liquidity-layer/strategy-lifecycle),
[Order model](https://business.1inch.com/portal/documentation/aqua/swapvm/program-order-and-strategy).

## Version lock and dependency drift

Use SwapVM tag v1.0.2, commit `32c687c2b73101fc26549e48fa1ff8a4d73afbac`.
Its package.json/yarn.lock reference Aqua 0.1.0 at
`b51f3b6e3c02fa5208e1429f0f14706b025d9dd6`, solidity-utils 6.9.7,
OpenZeppelin 5.4.0 and forge-std v1.11.0. These upstream requirements are now installed through pinned submodules plus
OpenZeppelin from npm; see dependency-pins.json.

Aqua default HEAD inspected at `86abe30fa39f757a98fd0f917524035626ebf6f8`
has moved to contracts/ and different dependency versions. Do not combine a clone
of its default branch with v1.0.2's expected src/ imports.

Sources: [pinned package](https://github.com/1inch/swap-vm/blob/32c687c2b73101fc26549e48fa1ff8a4d73afbac/package.json),
[pinned lock](https://github.com/1inch/swap-vm/blob/32c687c2b73101fc26549e48fa1ff8a4d73afbac/yarn.lock),
[Aqua HEAD manifest](https://github.com/1inch/aqua/blob/86abe30fa39f757a98fd0f917524035626ebf6f8/package.json).

## Router surface and execution ordering

The pinned router takes five quote/swap arguments: Order, tokenIn, tokenOut,
amount and packed taker traits/data. The constructor takes Aqua, WETH, owner,
name and version. It stores immutable AQUA. The VM program runs before final
input/output settlement; taker traits choose which transfer goes first.
The taker is msg.sender, which may be an adapter rather than the wallet.
quote skips settlement; a quote is not proof of balance, approval or payment.
Aqua-mode order hashes use encoded Order bytes; signature-mode hashes use EIP-712.

Our integration must authenticate the real wallet and bind engine, selection,
target, state version, total-payment limit and expiry. A state update during the
program must roll back if later settlement fails. Direct engine entry points need
the same gates. Do not double-collect the premium in both engine and router.

Source: [pinned SwapVM](https://github.com/1inch/swap-vm/blob/32c687c2b73101fc26549e48fa1ff8a4d73afbac/src/SwapVM.sol).

## Critical: output token requirement

TakerTraitsLib.validate requires amountOut > 0. Exact-in must preserve the given
input amount; threshold is minimum output. Exact-out must preserve the given
output amount; threshold is maximum input. Deadline zero disables expiry.

A premium-only call returning zero token output cannot use this stock path.
Creating a ledger record inside one opcode does not remove that requirement or
the router's later ERC-20 output transfer. Options to investigate: meaningful
payout-share tokens, or an explicitly modified execution/validation path preserving
all protections. No decorative receipt token and no claim that a custom opcode
alone solves token settlement. A modified route also needs mentor confirmation.

Source: [pinned TakerTraits](https://github.com/1inch/swap-vm/blob/32c687c2b73101fc26549e48fa1ff8a4d73afbac/src/libs/TakerTraits.sol#L172).

## Custom opcode implementation

The program format uses an opcode byte, argument-length byte and argument bytes.
Per-instruction static arguments are at most 255 bytes; larger per-trade payloads
can use the separate taker argument slice. Use explicit length/field validation.
In v1.0.2, VM stores an internal function-pointer array and dispatches via that
array. The newer custom-opcode guide describes dispatch/_runOpcode from HEAD;
those are not this revision's implementation surface.

Extend the selected Aqua opcode family, preserve old indices and append new ones.
Our checked table has 34 dynamic slots (0–33), including reserved no-ops; it is
recorded in OPCODES.v1.0.2.json. Use the actual custom table for program building;
the published standard Aqua builder cannot magically know our added instruction.
Only write state during swap; static quote must return the same amounts against
the same state. Avoid loops that revisit stateful instructions. Compiler target:
0.8.30, Cancun, optimizer and viaIR. Measure deployed size before selecting the
inlined instruction set; don't lift the EVM size limit to hide an oversized router.

Sources: [VM at tag](https://github.com/1inch/swap-vm/blob/32c687c2b73101fc26549e48fa1ff8a4d73afbac/src/libs/VM.sol),
[Aqua opcode table](https://github.com/1inch/swap-vm/blob/32c687c2b73101fc26549e48fa1ff8a4d73afbac/src/opcodes/AquaOpcodes.sol),
[custom-opcode guide](https://business.1inch.com/portal/documentation/aqua/swapvm/write-your-own-opcode).

## Extruction is also SwapVM

The existing Extruction instruction calls an external pricing/state target: view
interface during quote and mutable interface during swap. It returns updated
registers, next PC and consumed taker-data length. This is regular external calling,
not delegatecall; caller identity and authorization need explicit design. Amounts
must match across modes. Use immutable target logic for our design.

This could keep the large LOPMM engine outside the router. It does not bypass
stock token settlement or establish that our intended position representation is
valid. We will compare it inside the SwapVM spike, not add another execution partner.

Sources: [Extruction guide](https://business.1inch.com/portal/documentation/aqua/swapvm/aqua-router-opcodes/extruction),
[pinned instruction](https://github.com/1inch/swap-vm/blob/32c687c2b73101fc26549e48fa1ff8a4d73afbac/src/instructions/Extruction.sol).

## Fees and access: do not copy assumptions

Fee.sol uses 1e9 as 100%, not conventional 10,000-bps units. Its flat input fee
wraps the remaining program and treats exact-in/out differently. The pinned guard
is amountIn == 0 OR amountOut == 0; the prose claiming both must be zero is wrong.
Some protocol-fee collection is best effort and emits ProtocolFeeSkipped on
failure; do not use that mechanism as guaranteed app fee payment.

Credential gating is a program instruction, not a hardcoded KycNFT check in every
swap. Launch dApp/Pathfinder policy can impose additional restrictions. The
strategy template itself says its tx.origin credential instruction may be omitted
for a permissionless pool. World membership is not the Aqua resolver credential.
Our custom user flow needs its own authorized human allowance checks; don't assume
that public routing/distribution follows from an onchain custom strategy.

Sources: [Fee at tag](https://github.com/1inch/swap-vm/blob/32c687c2b73101fc26549e48fa1ff8a4d73afbac/src/instructions/Fee.sol),
[access docs](https://business.1inch.com/portal/documentation/aqua/liquidity-layer/access-resolvers-and-pathfinder),
[strategy template](https://business.1inch.com/portal/documentation/aqua/getting-started/strategy-template).

## SDK/client and event handoff

Registry SDK: @1inch/aqua-sdk 0.3.0. Program/router SDK: @1inch/swap-vm-sdk 0.4.0.
Registry metadata confirms viem dependency ^2.48.4 and SwapVM viem peer ^2.21.0;
select one exact compatible viem release when installing. The published SDK needed an ESM import extension patch. Cross-language fixture
tests now confirm emitted calldata against the pinned Solidity ABI; this does
not establish the future LOPMM trade representation. Frontend imports our protocol-client.

Index registry Shipped/Docked/Pulled/Pushed separately from router Swapped and
ProtocolFeeSkipped. Shipped Pushed logs describe allocation; they are not proof
of a real deposit. Add Vertigo position/engine/version logs, retain deployment
block/hash and process logs idempotently. Never infer a claimed prediction payout
from Swapped alone.

Sources: [SDK guide](https://business.1inch.com/portal/documentation/aqua/reference/sdk-overview),
[event reference](https://business.1inch.com/portal/documentation/aqua/reference/events-and-interfaces).

## Sepolia read-only evidence

At Sepolia block 12,070,394 (0xb82dfa), a public RPC returned code for the current
registry and no code for the current production router address. The older router
has code and AQUA() returns the older registry. The two registry addresses have
the same observed code hash. Exact addresses, lengths, hashes and return values
are in evidence-sepolia-2026-11-05.json. These observations independently recheck
the supplied brief; they do not prove source matching, audit status or permanence.

The production address page lists 13 chains, not a supported Sepolia route. Use
its canonical identity together with our chain evidence. Deploy our custom router
bound to the current official registry; never substitute a fresh registry.

Sources: [official addresses](https://business.1inch.com/portal/documentation/aqua/reference/contract-addresses),
[RPC evidence](evidence-sepolia-2026-11-05.json).

## Licensing boundary

Pinned sources identify Aqua as LicenseRef-Degensoft-Aqua-Source-1.1 and SwapVM
as LicenseRef-Degensoft-SwapVM-1.1. These are distinct licenses; do not call the
custom SwapVM extension MIT by default. Keep upstream dependencies separate,
preserve notices, read the pinned license before publishing modified code and
mark dated changes/build steps. Licensing review remains separate from prize
permission to redeploy. Our research notes are not a legal determination.

Sources: [SwapVM license](https://github.com/1inch/swap-vm/blob/32c687c2b73101fc26549e48fa1ff8a4d73afbac/LICENSES/SwapVM-1.1.txt),
[Aqua source notice](https://github.com/1inch/aqua/blob/b51f3b6e3c02fa5208e1429f0f14706b025d9dd6/src/Aqua.sol).
