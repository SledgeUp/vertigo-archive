# Vertigo Engineer B Agent Brief

Updated 5 November 2026 IST. Assigned to you and your coding agent. You own app, backend, World identity, ENS and the user-facing squad experience. Your teammate is Engineer A and owns pricing, contracts, adapters, settlement and deployments.

Read Vertigo ETHGlobal Mumbai Team Build Plan.md first, especially sections 3–5 and 9–17, then source sections 22, 25–27 and the consumer-order part of section 23.

## Confirmed scope and changes

Full updated squads are required: a separate engine per squad, squad/member/event names, custom events and shared slips. After the trading loop, add majority-vote disputes, treasury approval/contribution splitting, round rollover and scoring.

Partner targets are ENS and World plus one execution partner. The initial tests may choose Uniswap instead of Aqua, in source order: custom SwapVM → Uniswap v4 → AquaApp → standalone engine. CRE supports objective settlement, normally without a prize selection.

Keep the stronger payout, collateral and identity protections when updating the interfaces. Do not continue with the old single-pool-only design, reserved event-slot assumption or optional ENS scope.

## Own these paths

- packages/web: Next.js app, wallet states, ENS names/rooms, event forms, shared slips, votes and treasury screens.
- packages/api: API, authentication, World verification/signing, database/log reader, WebSocket and keeper orchestration.
- packages/ens: official ENS calls/scripts/wrappers and permission/encoding fixtures.
- packages/bots: demo orchestration; import A's pricing and independent-book model.
- App/end-to-end tests, docs/app/DESIGN.md, docs/ENS.md, docs/DEBRIEF.md and the assembled README/submission pack.

A owns packages/interfaces after joint review, packages/protocol-client, pricing/core contracts, CRE, deployments and root lockfile. Request dependency additions rather than editing the lockfile concurrently. Never patch settlement math to match an animation.

## First shared agreement

At M0 agree the revised source-derived types with A. Every quote/position/event carries engine identity. The browser supplies selected legs/sides and budget; the backend converts to pStar using A's package. The contract takes the selected target probability, not the budget.

Preview must return actual effective probability, payment and fee, purchased shares, scenario payout/net results and a state reference. A concurrent trade needs a visible requote; a maximum-price check alone does not protect changed payouts.

API money follows the source as decimal strings in whole test-token units; probability is a decimal string between zero and one. Contract helpers convert exactly to raw integers/WAD without JavaScript floating-point money. Use shared conversion functions.

Event status follows the new source: 0 open, 1 closed, 2 resolved; outcome 0 No/1 Yes/2 Void is meaningful only when resolved. Stop using the old combined outcome enum.

Freeze voucher signing/domain, ENS record bytes, event state/logs, manifest and finalizer calls with A. Use A's transaction builder; no router bytecode inside components.

## Pricing and screen behavior

Do not implement a second pricing engine. Use packages/lopmm-core for budget-to-target search, previews and comparison.

**Q1 blocks final real quote behavior.** The supplied clamp changes a requested three-leg probability of 0.98 into 0.875, and a no-change request can still cost tokens. A is authorized to fix and test the rule and verify the allowed budget-search interval. Display the actual effective result, not the requested value if the two differ.

The source V3 position costs about 1.098612 before fees, pays about 0.693147 for partial/lost combinations and 1.791759 for the selected winning combination. Show all possible payouts and net after fee. Do not promise all-or-nothing tickets or infer payout as budget divided by probability.

Build with a fake provider first. Required states include wrong chain, empty engine, stale quote, unavailable target, wallet rejection, pending/failed transaction, confirmed but not indexed, identity cancellation/duplicate, insufficient reserve, unresolved/double claim, forbidden ENS edit and pending/failed vote. Fixture mode must be visible; no fake explorer receipts.

## World identity

The trust moment is granting finite subsidized trading capacity. Authenticate the wallet with a one-use challenge; bind World request context to it; verify the original proof on the server and validate environment/RP/action/signal before signing an allowance.

Pick one appropriate credential initially. Do not assume different credential families expose interchangeable person identifiers. Test the actual current simulator/device flow with booth guidance.

Section 20 settles separate squad allowances, a shared promotional counter and a distinct treasury budget. Keep a stable binding and used allowance; multiple wallets, repeated verification and reissued vouchers cannot reset it. Database constraints handle races; A's contracts enforce actual spend. Avoid raw proof/nullifier logging.

The source's small unverified tier is not one-person protection. If enabled, restrict it to a globally limited demo faucet allocation. Browsing can remain open. Server signing keys never enter NEXT_PUBLIC variables.

## ENS and full squad flow

Start ENS account/permission scripts alongside World and mocked UI; do not wait for A's whole engine.

Create a real squad subname under an available parent, member subnames resolving to wallets and event subnames with question/close/rule/source/outcome/evidence/engine/chain records. A creates the squad engine; you connect its actual address and chain to the room.

Test admin create/revoke, creator descriptive edits, resolver-only outcome/evidence, wrong-role failure and expired name behavior before UI depends on them. Time restrictions and outcome locking may need extra contract logic; ENS role grants do not supply them automatically. Key permissions can cover every name in a resolver instance, so isolate unrelated squads/events appropriately.

Ask the booth about current contracts, nontransferable names, permission isolation, namespace cost and expiry/grace behavior. Record actual supported calls in docs/ENS.md.

Write the frozen outcome bytes and call A's proposal method. Contract time starts the window; changed records require a new window. Final claims use the permanent registry outcome. Do not delete the only settlement evidence by expiring a name before it is copied/finalized.

Sepolia is the chosen public engine/ENS/finalizer chain; no trusted cross-chain outcome relay. Section 20 defines voting and timeout rules. UI vote counts alone cannot settle money.

Shared slips let each member review and join a proposal with their own stake. Later treasury trading uses A's onchain approvals and exact beneficiary allocations under section 20; distinguish subsidy funding, treasury spending and individual positions.

## API and live data

Follow source section 25 routes: /api/markets, /api/quote, /api/idkit/rp-signature, /api/idkit/verify, /api/positions/:address, /api/events, /api/squads/:id, admin /api/demo/replay and WS /ws. Add engine identity, quote version, expiry and payout protection consistently.

Custom-event/admin endpoints require authorization; they must not be public spenders of a funded server wallet. Quote breakdown displays actual pricing-block contributions, not invented percentages.

Use a persistent database and one active log worker. Start from each deployment block, save block hashes/cursor with durable rows, replay idempotently and recover from reorganizations. WebSocket reconnect uses a cursor or fresh snapshot; polling is the fallback. Show indexed block and pending confirmation honestly.

Keep controlled sources clearly labeled DEMO. The source lists seven seeds despite specifying eight; Section 20 now supplies all eight events. Do not display unrelated seed probabilities as though the zero-state engine used them.

## Later automation and scoring

After trading and named squads work, build vote/treasury screens, simple squad messages, bot replay, keeper rollover and log-score views. A exposes limited lifecycle methods; the keeper uses a separate limited test key and cannot reset open liabilities.

New rounds use new engines. Old positions remain visible and claimable. Define scoring formula and which probability/time counts before publishing ranks. Comparison uses the same external targets/truth and declares seed, fees and liquidity; never label synthetic data as the historical paper replay.

## Milestones and handoff

B0 mocks → B1 World → B2 ENS scripts → B3 trade screens → B4 indexed live data → B5 full squad foundation → B6 votes/treasury → B7 comparison → B8 automation/release.

Use source milestones M0–M8. At M4 integrate a real trade with A. At M5b integrate actual names, permissions, per-squad engine and claim. Most implementation stays independent; final merge is not the first integration.

Handoff: branch/commit, interface version, package versions, setup/test steps, database recovery, manifest and hosted URLs, required environment names, World debrief, actual ENS/permission/claim receipts, recording and limitations. No secrets or personal proof payloads.

Ask before inventing unresolved money/vote/expiry policies or dropping core ENS scope. Routine layout/service choices are yours. Preparing evidence does not authorize external messages or social posts.


## Adopted policies from the latest user decisions

Main-plan section 20 is now the shared policy reference. Partial-match payouts are accepted. Public trading, ENS and finalization use Sepolia. Mainnet is read-only for objective data; no trusted cross-chain outcome relay.

Demo events: ETH up, BTC up, ETH outperforming BTC, Ethereum base fee up, block transaction count up, three-minute squad pitch, five-minute end-to-end demo attempt, and three-person attendance. Freeze sources, future block, evidence and time windows before trading.

For subjective events, freeze at least three verified members; select a named resolver before opening. Proposal deadline is ten minutes after observation, challenge window two minutes, disputed vote five minutes. Strict majority of all snapshotted members chooses Yes/No/Void; no majority or missing proposal ends in Void. No admin override. Keep proposals and final outcomes onchain independent of name expiry.

Void is a new resolved outcome value 2. Payout is the average of the stored position payouts over Yes/No completions of Void legs, with known legs fixed; it is not a premium refund. Round once at token boundary and update interfaces/fixtures together. No disputed-event activation before these cases pass.

Use 20 test tokens per-person per independently funded squad/24-hour period and a separate global 40-token application promotional allocation; no unverified subsidized trading. Shared onchain counters prevent resets across engines.

Later treasury: contribution ownership freezes before the round; strict member-majority approval of an exact order; five-minute approval expiry; total budget 10% of initial funding, per-order maximum 5%; no withdrawal until all liabilities are settled; distribute final funds by fixed contributions. Section 20 also specifies loss cooling-off and dust handling.

Keep the first release focused on the named squad, pricing, funded trade and claim. Full treasury/voting/automation scope remains staged, not deleted. No further human policy selection is needed for these delegated defaults; only actual access/partner facts and the tested math correction remain open.
