# src/registry

`VertigoRegistry.sol` (UUPS proxy): squad membership, readable event criteria and parlay
presets for the apps.

- Admins of an engine: the registry owner (god mode) and the engine owner (squad admin).
- Invites: EIP-712 `Invite(address engine,uint256 nonce,uint64 expiresAt,uint32 maxUses)`
  signed by an admin (domain `VertigoRegistry` / `1`). `join(invite, signature)` adds
  `msg.sender`; expiry, revocation and use limits are enforced. Admins can also add/remove
  members directly.
- Event text: `setEventText(engine, id, criteria)` is open to anyone but must hash to the
  engine's frozen `criteriaHash`, so the text cannot be misrepresented.
- Parlays: admin-curated `{mask, side, title}` presets (1–3 legs); payouts still follow the
  engine's LOPMM scenario rows.

Membership is not yet the verified electorate for subjective voting; that resolver contract
is later work. Tests: `test/integration/AdminControls.t.sol`.
