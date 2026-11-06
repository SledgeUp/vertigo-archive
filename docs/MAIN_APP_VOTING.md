# Main-app squad voting

The Squad tab now contains the complete voting flow. The admin portal is optional.
The existing Sepolia contracts, ENS namespace, World Sandbox configuration and
capacity signer are reused. No contract upgrade is required for this integration.

## Set up a voting event

1. Connect the squad admin wallet and sign in. Select the squad in **Squad**.
2. In **Create a squad** or **Manage squad**, select **Squad voting** as the
   event resolution method. Write clear criteria and allow enough time before
   close. The criteria and resolver are frozen when the event is defined.
3. Add at least three members with distinct onchain identity bindings. Each
   member first verifies with World and completes a voucher-backed purchase.
   World verification alone does not create the contract's wallet binding.
4. Select the event in **Squad voting**, enter the designated proposer wallet,
   and click **Open and freeze electorate** before the event closes. The admin
   signs the transaction. The panel shows the exact frozen voters and majority.
   Adding or removing members later does not change that event's electorate.

An existing wallet-resolved event cannot be changed to squad voting. A vote
cannot be opened after close. Missing the opening step does not automatically
create a Void result; an unopened event needs operator attention.

## Publish and import an ENS proposal

For an ENS-bound squad, use the existing **Propose an outcome through ENS** panel:

1. Select the same event and connect its designated proposer wallet.
2. Choose Yes or No and an evidence URI. Sign the typed outcome, then publish
   both records. The signature binds the chain, resolver, engine, event, name,
   frozen criteria, close time, exact payload and deadline.
3. Read both records back and check the preview. Publication is allowed before
   close; import is allowed only from close through close + 600 seconds.
4. After close, review the live preview and click **Submit to vote**. Anyone
   signed in can import a valid proposal. This starts the challenge period;
   it does not resolve the event immediately.

If the proposer is not the ENS owner, the owner can use **Delegate and revoke
ENS access** to grant `org.vertigo.outcome` and `org.vertigo.outcome.signature`
separately. Both grants cover the selected key on **all names served by the
shared resolver**. They are not isolated to the event. The proposer signature
prevents a writer from forging another proposer's outcome; overwrites can still
block import. No grant is automatic. Keep the name registered and routing intact
until finalization plus one hour. The Mumbai demo uses the ENS owner as proposer,
so it does not need additional delegation.

For an unnamed squad, or when ENS publication is unavailable, the designated
proposer can use **Direct proposal fallback** with Yes/No and evidence during
the same ten-minute window.

## Challenge, vote and finalize

1. The panel refreshes every ten seconds while the Squad tab is active. Its
   displayed deadlines follow chain time. Refresh manually after another wallet
   acts if needed.
2. A frozen elector reviews the stored proposal and evidence, checks the review
   box, enters a reason, then clicks **Challenge proposal** within two minutes
   of proposal/import.
3. A challenge opens a five-minute vote. Each frozen elector signs one immutable
   vote: Yes, No or Void. Review is bound to the current proposal. Wallets outside
   the frozen list and wallets that have already voted cannot vote.
4. A strict majority of the **entire frozen electorate** makes the result ready
   immediately. With three electors, two matching votes suffice. Any signed-in
   wallet can click **Finalize**; it need not be an elector or admin.
5. An unchallenged proposal can be finalized after its two-minute challenge
   period. A missed proposal becomes Void after its ten-minute deadline. A
   challenged vote without a majority becomes Void after its five-minute deadline.
   A transaction is still needed to finalize each timeout.

The engine owner retains its existing administrative override. If it resolves
an event outside the vote, the panel disables voting and shows that condition.
This hackathon setup is not fully decentralized governance.

## Claim and recover interrupted actions

After finalization, open **Positions**, refresh holdings, and claim an eligible
position. Every selected event must be resolved. The NFT holder receives the
stored payout; Void follows the engine's existing payout averaging rules.
**Close zero-payout position** settles a losing NFT and releases its reserved
collateral without transferring tokens.

Every voting action is prepared for the authenticated wallet, simulated against
the deployed contract, and checked against its exact successful receipt. The
app saves the hash immediately after submission. If receipt verification is
interrupted, use **Verify confirmed voting transaction (do not resend)**. A
reverted transaction is cleared after verification so a fresh action can be
prepared. No transaction is sent automatically by the API.

## Validation and public demo status

Automated tests cover roles, unique identity counting, frozen eligibility,
deadlines, stale proposal review, duplicate votes, simulation failure and exact
receipt matching. The production web/API checks pass.

The repeatable local-fork rehearsal uses the real deployed engine, registry,
vote resolver, ENS resolver and Universal Resolver. It exercises the HTTP API,
signed ENS publication/import, a challenged majority vote, exact payout claims,
zero settlement and all timeout branches. It uses impersonated local wallets,
a fork-only signer and in-memory identity fixtures. It does not verify a new
World proof or send a public transaction.

Run from the repository root, with `RPC_URL` in the existing `.env`:

```sh
ANVIL_BIN=/path/to/anvil pnpm exec tsx --env-file=.env packages/api/scripts/check-voting-fork.mts
```

The rehearsal pins Sepolia block 12077552, when Mumbai slots 6/7 were still
unused; it aligns the local clock and changes venues through the local admin.
It does not alter current live events. Override `VOTING_FORK_BLOCK` only with
a compatible snapshot.

Evidence is saved in `docs/ens/main-app-voting-fork.json` only after every check
passes. Public wallet verification of the complete cycle remains separate.

**Mumbai event 3:** its question requires importing before close, while the
contract forbids that. Preserve it and do not submit a false Yes. The user chose
a replacement event about publishing the signed records before close. Wait for
its ID, criteria and closing time before the public ENS demonstration; buy a
position on that actual event before close if demonstrating its final claim.
