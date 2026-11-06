# src/settlement

`SquadVoteResolver.sol` (UUPS proxy): subjective squad resolution per team plan section 20,
acting as an event's `resolver` (the engine accepts `resolve` only from that address).

1. `openVote(engine, eventId, proposer)` — a registry admin of the engine, before the event
   closes. Freezes the electorate: registry members whose wallet the `CapacityGate` has bound to a
   World-verified human (one per human), at least three. Later joiners never count.
2. `propose(outcome Yes/No, evidence)` — the designated proposer, within 10 minutes after close.
   Alternatively `proposeFromEns(engine, eventId)` (anyone, same window) imports the proposer's
   EIP-712-signed outcome from the `event<id>.<squad>` ENS records after Universal Resolver routing
   and strict payload checks (`EnsOutcomeCodec`); see `docs/ENS_OUTCOME_SIGNATURE.md`.
3. `challenge(reason)` — any elector, once, within 2 minutes of the proposal.
4. `vote(Yes/No/Void)` — each elector once, within 5 minutes of the challenge.
5. `finalize()` — anyone: no proposal → Void; unchallenged → the proposal; challenged → the option
   with strictly more than half of the whole electorate (early finalize allowed), else Void at the
   deadline. Calls `engine.resolve` and keeps the record (`voteOf`).

No function lets anyone choose or change an outcome. Trust caveats: the UUPS owner can upgrade
the code, and an engine owner's god-mode `closeAndResolve` can still settle an event before the
vote finalizes; both belong to the deployer during the hackathon. Majority voting is a friend-group
trust choice, not a production oracle.

Tests: `test/integration/SquadVoting.t.sol`, `SquadVotingEns.t.sol`, `SquadVotingEnsFork.t.sol`.
Deploy: `script/DeployVoting.s.sol`; v2 upgrade: `script/UpgradeVotingEns.s.sol`. Client:
`readVote`, `canVote`, `voteTransactions`, ENS helpers in `@vertigo/protocol-client/engine`; admin
portal Votes tab. The CRE receiver is not implemented.
