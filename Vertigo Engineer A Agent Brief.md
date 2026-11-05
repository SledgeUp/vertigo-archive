# Vertigo Engineer A Agent Brief

Updated 5 November 2026 IST. Assigned to the user's teammate and their coding agent. You own pricing, contracts, execution, settlement and deployments. The user is Engineer B and owns app/backend/World/ENS interaction work.

Read Vertigo ETHGlobal Mumbai Team Build Plan.md first, especially sections 4–10 and 12–16. Then read the complete source Parlay Pool ETHGlobal Mumbai Build Plan.md sections 21–27. Those sections now exist. The source's executable example is useful, but its probability clamp has a reproduced defect; do not port every claim as proven.

## Confirmed scope and priorities

- Product name: Vertigo; valueless test tokens only.
- Full updated squads: separate funded engine per squad, squad/member/event ENS names, custom events and shared slips.
- Build voting, treasury approval/splitting, rollover and scoring after the trading loop.
- Test execution in order: custom Aqua SwapVM, Uniswap v4, custom AquaApp, standalone engine. The user authorized Uniswap to replace Aqua after these tests.
- Keep ENS and World as core partner targets, plus the successful execution partner. CRE supports objective outcomes and normally is not a fourth submission.
- Retain changed-payout protection, funded liabilities and persistent human allowance checks while revising the source interfaces.

Do not retain our old “one shared engine for all squads,” “ENS optional,” “fixed seventh event slot,” or “AquaApp before Uniswap” assumptions.

## Ownership and separation

Own packages/lopmm-core, packages/contracts, packages/protocol-client, packages/cre, deployments and deployment scripts. Coordinate packages/interfaces with B and own its edits after review. Own root workspace files and the lockfile as single writer.

B owns packages/api, packages/web, packages/ens and bot/keeper orchestration. B's ENS scripts/optional wrappers must consume the agreed outcome format; your contracts enforce finalization, voting and treasury behavior. B can continue against fixtures without live contracts.

Your pricing implementation must not depend on Aqua or Uniswap. A different adapter must not require a different economic model or screen rewrite.

## First shared agreement

Use source section 24 as a starting point and publish one reviewed shared package. Confirm:
- Engine address/ID on every request, event, position and signed allowance.
- Selected event mask, side pattern and pStar as economic trade inputs.
- Exact preview response, effective target, total fee-inclusive cost and full scenario payouts.
- Expected state version or equivalent protection against changed payouts, plus deadline/max payment.
- Voucher type/domain, chain/verifier/engine/wallet/person/period binding, nonce rules and accounting scope.
- Event state 0 open, 1 closed, 2 resolved; outcome 0 No/1 Yes/2 Void valid only when resolved.
- Purchased delta scale/order, uint128 range and rounding rules.
- ENS record encoding, pinned resolver, proposal/finalizer methods, factory-created engine discovery.
- Manifest and contract logs needed by B's database.

Provide ready transaction-building functions so B never writes router instructions. Include a public test-key signature fixture and no secrets.

## Mathematical work

Port the source's own-block calculation: process subsets by size then mask, derive targets from the same distribution, account for updated lower blocks, subtract the old own block, and shift the purchased differences so their minimum is zero. Charge only each own-block update. Unpaid repricing is not additional purchased shares.

Use source V1–V3 with full precision. The review reproduced:
- V1 total premium 1.0704414117014134.
- V2 premiums 0.5108256237659901 and 1.5786662537673464; repeat zero; worst loss 0.906240396020654.
- V3 premium ln(3), about 1.0986122886681098.

A position can pay on partial matches. Send actual payouts/net results to B; do not expose conventional all-or-nothing odds.

**Resolve Q1 before freezing pricing.** Source clamp-and-renormalize turns a fresh three-leg pStar of 0.98 into effective 0.875, with minimum target entry about 0.017857. Requesting the resulting current probability still charges about 0.326112. It therefore does not establish the stated probability floor or no-change rule.

Derive/test a corrected feasible-target/normalization policy and document its tested user behavior. It must preserve a valid no-change target, expose the actual effective probability, normalize exactly and handle unreachable targets. Prove or test non-decreasing cost over the supported search interval before B uses binary search.

Use stable WAD math, a separate high-precision reference, 10,000 valid random parity trades, noncontiguous masks, mixed sides, repeated/extreme targets and token-rounding cases. Input payment rounds up and payout down to the smallest 6-decimal token unit. Review constant-offset growth before adopting the absolute Q/b limit.

## Money and identity protection

Track actual protected funds and reserve the maximum scenario payout of every open position. The sum is conservative but simple. Accept only when the protected balance after payment covers liabilities, agreed fees and buffer. Keep the paper estimate separately; the supplied clamp does not justify its probability-bound assumption.

Collateral must not sit in a freely spendable EOA or support unrelated Aqua strategies. Keep each squad's funds separate and reconcile actual/virtual Aqua balances after claims. Payment failure must revert the position and state update.

Only registered adapters can tradeFor, and they must prove wallet authorization. Source direct trade cannot bypass person caps, event closure or reserve checks. Claims use stored purchased shares and pay once.

Section 20 settles separate squad allowances, a shared promotional counter and a distinct treasury budget. Repeated vouchers never reset consumed allowance. Validate domain, wallet, engine, expiry, nonce and bound identity.

## Execution and network tests

Within the three-hour initial budget, answer source S1–S5 with code, traces, receipts, actual token balances and gas. Try custom SwapVM first, then a genuinely working v4 hook, then AquaApp. Do not invent a meaningless receipt token to make a route appear complete.

Use public Sepolia for ENS, engine and finalizer. Do not add a trusted cross-chain outcome relay. If an execution partner cannot support that public path, document the blocker; local partner evidence must be separately labeled. Record exact versions and addresses.

## Squad and settlement contracts

Deliver a factory with atomic one-time initialization and separate state/funds. Public and squad engines use the same tested implementation.

For ENS, snapshot the proposed payload and criteria using contract time, enforce the challenge window, restart when an outcome changes, and freeze the accepted registry result permanently. Preserve evidence if the name expires. B handles names and UI; you enforce the settlement rules.

Before disputed-event trading, implement section 20's fixed electorate, strict majority, deadlines and Void payout rule. Before treasury trading, implement its fixed contributions, approval, budget, withdrawal and cooling-off rules. Enforce these onchain. Do not invent refunds or let membership change after a dispute to manufacture a majority.

CRE objective resolution checks the actual configured forwarder/report identity. A dry simulation is not a resolved testnet event. State the mock-forwarder trust model and retain real broadcast receipts.

## Delivery order and handoff

A0 interfaces/fixtures → A1 execution tests → A2 math correction/vectors → A3 protected engine → A4 adapter/client → A5 settlement → A6 squad factory → A7 voting/treasury/lifecycle → A8 release.

Use source milestones M0–M8. Pair with B at M4 for a real trade and M5b for real squad/ENS settlement. Do not wait for UI to test contracts. Write docs/protocol/DESIGN.md and update docs/STATUS.md at each gate.

Handoff: commit, versions, ABI/client, fixtures, manifest, setup/test instructions, gas, upstream references, funded engine status, receipts and known failures. No keys. A clean recipient should integrate by importing your package/manifest.

Remaining questions are listed in main-plan section 4. Resolve routine internal code choices yourself. Record genuine access or partner blockers with evidence; do not silently drop ENS or mislabel local execution as public deployment.


## Adopted policies from the latest user decisions

Main-plan section 20 is now the shared policy reference. Partial-match payouts are accepted. Public trading, ENS and finalization use Sepolia. Mainnet is read-only for objective data; no trusted cross-chain outcome relay.

Demo events: ETH up, BTC up, ETH outperforming BTC, Ethereum base fee up, block transaction count up, three-minute squad pitch, five-minute end-to-end demo attempt, and three-person attendance. Freeze sources, future block, evidence and time windows before trading.

For subjective events, freeze at least three verified members; select a named resolver before opening. Proposal deadline is ten minutes after observation, challenge window two minutes, disputed vote five minutes. Strict majority of all snapshotted members chooses Yes/No/Void; no majority or missing proposal ends in Void. No admin override. Keep proposals and final outcomes onchain independent of name expiry.

Void is a new resolved outcome value 2. Payout is the average of the stored position payouts over Yes/No completions of Void legs, with known legs fixed; it is not a premium refund. Round once at token boundary and update interfaces/fixtures together. No disputed-event activation before these cases pass.

Use 20 test tokens per-person per independently funded squad/24-hour period and a separate global 40-token application promotional allocation; no unverified subsidized trading. Shared onchain counters prevent resets across engines.

Later treasury: contribution ownership freezes before the round; strict member-majority approval of an exact order; five-minute approval expiry; total budget 10% of initial funding, per-order maximum 5%; no withdrawal until all liabilities are settled; distribute final funds by fixed contributions. Section 20 also specifies loss cooling-off and dust handling.

Keep the first release focused on the named squad, pricing, funded trade and claim. Full treasury/voting/automation scope remains staged, not deleted. No further human policy selection is needed for these delegated defaults; only actual access/partner facts and the tested math correction remain open.
