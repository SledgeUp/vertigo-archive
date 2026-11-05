# Vertigo Engineer A Agent Brief

Prepared and updated 4 November 2026 IST. Assigned to the user’s teammate and their coding agent. Role: protocol, pricing, execution, ENS finalization and deployment engineer. Confirmed prize targets: Aqua, ENS and World. This handoff is planning material. Begin implementation only after the human confirms the allowed event start and the eligibility decision described in the main plan.

## Mission and required context

Build the independently testable protocol half of **Vertigo**, a valueless-test-token prediction app. One shared low-order pricing engine quotes positions on one to three binary events. Positions hold purchased deltas in several sub-books and can pay on partial matches. The client must receive the full scenario payout table. Do not replace that mechanism with a conventional all-or-nothing ticket without a human decision.

Read `Vertigo ETHGlobal Mumbai Team Build Plan.md`, especially sections 2–10 and 12–20. The original Parlay Pool file is background; its implementation sections 21–27 are missing. Use the main plan and dated human decisions for interfaces. Pin the [LOPMM v3 paper](https://arxiv.org/html/2607.18299v3), rather than implementing its differently titled v1 by accident.

The user is Engineer B and owns the app, service, identity verifier/signer, indexer, SSE, and required ENS namespace. ENS squads are core. B must be able to work against your fixtures without waiting for live contracts. Chainlink CRE remains supporting objective-resolution infrastructure, with no Chainlink prize selection.

## Ownership

Own `packages/interfaces`, `packages/lopmm-core`, `packages/protocol-client`, `contracts/core`, `contracts/adapters`, protocol tests/scripts, `workflows/cre`, `deployments`, `docs/protocol`, and SPIKE.md. After shared bootstrap, own root workspace manifests and the lockfile as single writer.

Do not edit the other engineer’s application internals. Their required ENS package lives under `integrations/ens`; you implement the required pool-facing ENS proposal/challenge/finalizer behind the frozen interface boundary. Public interface changes require an explicit version, fixture update, and consumer acknowledgment. Internal implementation choices are yours.

## Frozen boundary to establish together

At the allowed kickoff, publish interface v0.1 with types, exact ABI tuple order, voucher domain/type, report payload, manifest validator, event/error schema and test fixtures. Section 9 of the main plan defines the proposed fields; neither agent should improvise a different shape.

Key conventions:

- Event IDs `0..7`; mask bit `i` selects event `i`; at most three bits.
- Selected IDs sorted ascending; lowest selected ID is the most significant pattern bit.
- Probabilities are integer WAD and sum exactly to `10^18`. Derive sub-marginals from a single normalized top-level target; reject invalid input rather than independently clamping cells.
- State and shares are WAD; settlement token is a dedicated 6-decimal mock, visibly identified as test collateral. Input rounds up, payout down.
- Strict quote state-version equality plus max total cost and deadline; cost-only slippage does not protect scenario payouts.
- JSON big integers are decimal strings. Contract errors and indexed logs have stable typed schemas.
- EIP-712 capacity voucher is bound to pool, chain, gate, wallet, human, epoch, cap, expiry and nonce. Reusing capacity never resets consumed spend.
- Use an adapter-independent transaction builder. B must not construct Aqua/SwapVM bytecode.
- Freeze `SquadConfigV1`, canonical `EnsOutcomeV1` ABI encoding, event text key, pinned resolver policy and finalizer methods with B at G0. Use fixtures until B’s actual namespace is ready.
- Seed seven events and reserve slot 7 for one constrained ENS squad-created event. Reject uncreated event slots and freeze criteria before trading.

## Implementation sequence

| Step | Work | Evidence to hand off |
| --- | --- | --- |
| A0 | Shared workspace/interfaces, then separate branches | Installable package and mock fixtures |
| A1 | About two hours for Aqua execution and ENS-finalizer read probes; short CRE probe and network decision | SPIKE.md, balances/traces, actual ENS payload read, partner blockers and network mode |
| A2 | Pure numerical engine plus independent high-precision reference; budget-to-target builder; replay baseline | Canonical vectors, full payouts, rounding proof/tests, snapshot schema |
| A3 | Pool/ledger, locked reserve, capacity gate, registry, direct adapter and views | Trade/cap/claim tests, nonzero-state parity, liability invariant |
| A4 | Qualified Aqua cash path, optional proven SwapVM upgrade, typed SDK | Actual token transfers, atomic position issuance, no stateful quote side effects |
| A5 | Required ENS proposal/challenge/finalizer; CRE receiver/workflow for objective events | Onchain proposal clock, criteria binding, changed-record/replay rejection and successful ENS-backed claim |
| A6 | Repeatable deploy/seed, manifests, gas/bytecode benchmark and hardening | Final ABI/client, funded environment, receipts and handoff bundle |

Write `docs/protocol/DESIGN.md` with storage, call/authorization graph, own-block accounting, rounding, numeric domain, reserve bookkeeping, adapter transfer ordering, and admin trust. Do this as granular design within this workstream.

## Critical feasibility rules

The [official Aqua deployment list](https://raw.githubusercontent.com/1inch/aqua/main/deployments.md) does not list Ethereum Sepolia or Base Sepolia. A deterministic address is not proof of bytecode on those chains. Prefer a supported local Aqua fork for the initial probe; deploy the public core and required ENS settlement on Sepolia, with the manifest clearly identifying its adapter and separate environments.

Test the proposed AquaApp premium/claim path with a locked maker vault and real registry balances. Ask the human to obtain a 1inch mentor ruling on qualification and the exact compatible network. A single-token premium/claim arrangement is a hypothesis to prove, not an upstream capability already established by this plan. Modified SwapVM redeployment is permitted by the prize page, but unique payout vectors do not automatically become fungible ERC-20 output.

Do not invent a generic receipt token to conceal this problem. If no qualifying path works, continue the core direct-adapter work and present the concrete blocker and options to the humans before changing the confirmed Aqua target. A failed Aqua probe does not authorize a long Uniswap rewrite; a replacement hook needs its own short proof and explicit decision. Do not demote ENS to a display-name feature or move its settlement to another chain.

The reserve must be actual protected collateral. Sum each open position’s maximum scenario payout, conservatively rounded, and require the locked vault to cover that liability plus the agreed buffer. Paper loss bounds, EOA allowance, and collateral shared with unrelated strategies are insufficient. Reconcile Aqua virtual balances with actual funds after payouts.

CRE simulation and a deployed workflow have different forwarders/metadata. Prove broadcast, label the simulation trust model, and do not present a dry run as an event resolution. Pin event criteria and closing times before trades. A claim reads the purchased deltas, never a new quote.

For ENS, B writes the canonical shared outcome payload to the frozen event text key. Your permissionless `proposeFromEns` reads that payload and starts the challenge clock from contract block time, not a caller-supplied timestamp. Pin the payload hash; a changed record needs a new full window. A challenge freezes finalization. After the window, read the same pinned resolver/payload and freeze the registry outcome permanently. Later ENS edits must not change payouts. Document resolver upgrade/admin trust and keep claims authoritative in the registry.

## Required validation

Golden pair fixture from the main plan, repeated nonzero-state trades, noncontiguous masks, mixed sides, target floor/domain limits, three-leg cold-storage gas, exact final token-unit settlement, all scenario payouts, identity/no-op, and TS/Solidity differential checks against an independent reference.

Test payment rollback, reserve exhaustion, reentrancy, authorization bypass, expired/wrong-domain vouchers, aggregate human cap, stale-version rejection, early/wrong/replayed reports, ENS encoding/criteria/clock/changed-record/challenge cases, unresolved/wrong-owner/double claims, and zero-payout reserve release. Preserve the purchased-own-block versus unpaid-repricing distinction.

## Checkpoints and handoff

G0 at roughly kickoff plus one hour: interface package. G1 at plus three hours: actual feasibility results. G2 at plus nine hours: numerical/contract modules. G3 around plus fourteen to sixteen hours: first shared real trade. Complete settlement by the deadline minus fourteen hours, freeze features by minus ten hours, reserve final hours for combination and submission. Current official deadline: **7 November 2026, 09:00 IST**, subject to the human’s Dashboard check.

Budget about 26–30 focused hours plus shared integration, including required ENS finalization. Cut the speculative SwapVM upgrade, live comparison work and extra polish before reducing core ENS. Any required partner/scope change needs a concrete human decision.

Handoff: commit SHA, owned paths, setup/test command, frozen versions, generated ABIs/client, fixture JSON including ENS encoding/finalizer cases, final manifest, gas results, actual deployment/trade/ENS-finalization/resolution/claim receipts, upstream references/licenses, known limitations, and remaining human questions. Include no secret keys. The other engineer must import your final package and manifest without rewriting their UI.

Escalate human questions about eligibility, economic product semantics, sponsor qualification, account access and event truth. Resolve routine implementation choices autonomously inside your ownership. Record blockers and take the approved fallback instead of inventing missing external behavior.
