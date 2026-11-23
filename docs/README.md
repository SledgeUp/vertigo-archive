# Vertigo documentation

For new development, start with the **[consumer two-engineer plan](consumer/TEAM_BUILD_PLAN.md)**. For the deployed hackathon system, use **[How Vertigo works](HOW_VERTIGO_WORKS.md)**. Planned consumer behavior is not yet implemented.

## Consumer product planning

[Consumer product build plan](VERTIGO_CONSUMER_PRODUCT_BUILD_PLAN.md) — confirmed community marketplace direction: participant-funded custom pools, collaborative supported-venue parlays and prediction competitions; mechanics, funding, provider capabilities, integration removal, architecture, checkpoints and release gates. Detailed defaults require decision closure; currently deployed guides below describe the existing prototype.

| Consumer document | Purpose |
|---|---|
| [Team delivery plan](consumer/TEAM_BUILD_PLAN.md) | C0–C4, independent workstreams, reconciliation gates and legacy isolation |
| [Engineer A briefing](consumer/ENGINEER_A.md) | Native pool/contest economics, catalog, venue execution, ledger and settlement; 1inch/Uniswap isolation |
| [Engineer B / user briefing](consumer/ENGINEER_B.md) | App, identity, groups, collaborative drafts, consent/sharing/privacy; World/ENS isolation |
| [Shared contract](consumer/SHARED_CONTRACT.md) | IDs, units, API and ownership boundaries, execution/funding states, invariants and fixtures |
| [Decision log](consumer/DECISION_LOG.md) | Open D01–D08 and checkpoint/schema freeze records |
| [Engineer A prior discovery](consumer/engineer-a/README.md) | Reusable legacy inventory and archived pricing/backing experiments; not current economics |

## Existing implementation, operations and research

| Need | Read |
|---|---|
| Explain the product and mechanism | [How Vertigo works](HOW_VERTIGO_WORKS.md) |
| Read the formal results and proofs | [Research paper](VERTIGO_RESEARCH.md) |
| Read our Uniswap v4 developer feedback | [FEEDBACK.md](../FEEDBACK.md) |
| Show ENS at the booth | [ENS one-pager](../Vertigo%20ENS%20One%20Pager.md) |
| Run or deploy the application | [Deployment](DEPLOYMENT.md) and [root README](../README.md) |
| Check implemented changes and their validation | [Status history](STATUS.md), newest entries first |
| Inspect the exact signed ENS format | [ENS outcome signature schema](ENS_OUTCOME_SIGNATURE.md) |
| Operate event voting | [Main-app voting](MAIN_APP_VOTING.md) |
| Review early-sale rules and receipts | [Selling](SELL.md) |
| Inspect 1inch call traces and public evidence | [1inch live integration](1inch/LIVE_INTEGRATION.md) |
| Inspect Uniswap call traces and public evidence | [Uniswap live integration](uniswap/LIVE_INTEGRATION.md) |
| Reproduce pricing validation | [Pricing policy](protocol/PRICING.md), [Solidity arithmetic](protocol/SOLIDITY_PRICING.md), [validation report](protocol/PRICING_VALIDATION.json) |
| Check graded payouts, old positions and mixed-history behavior | [Reconciliation checks](qa/GRADED_RECONCILIATION.md), [position 15 audit](qa/POSITION_15_AND_UX.md) |
| Locate code and package boundaries | [Repository map](../REPO_STRUCTURE.md) |

## Evidence and provenance

Keep the JSON receipts and validation records in `docs/ens`, `docs/1inch`, `docs/uniswap` and `docs/protocol`. Deployment and upgrade receipts are in [deployments/11155111.json](../deployments/11155111.json). [AI usage](AI_USAGE.md), [reused components](REUSED_COMPONENTS.md) and [third-party notices](../THIRD_PARTY_NOTICES.md) remain part of the submission record.

The original Parlay Pool source plan is retained as marked historical provenance. Five superseded active planning/handoff files have been deleted; their historical versions remain in Git. Current engineering instructions are the consumer documents above. Earlier design/spike reports likewise describe their dated milestone; current code and the deployment manifest take precedence.

## Consolidated documents

Removed ten superseded files: the plan-navigation page, World debrief placeholder, event-4 handoff, unsigned ENS outcome handoff, Solidity milestone plan, 1inch spike plan, staging-simulator blocker, exploratory 1inch integration notes the older maths/ENS explainer, and the long ENS booth brief (replaced by the one-pager). Their useful mechanism explanations are incorporated in the main guide. Original versions remain in Git history; linked receipts and source indexes were retained.

## Consumer handoff cleanup — 16 November 2026

Removed CODEBASE_PLAN.md, COMPATIBILITY_PLAN.md, the old ETHGlobal two-person plan and both old engineer agent briefs. Their instructions conflicted with the consumer direction. Updated inbound navigation links; retained research, licenses, immutable schemas, receipts, QA/history and operations needed by the legacy system. The locally edited ENS one-pager and untracked booth/artifact work were preserved. No code, configuration, contract or namespace was removed.
