# src/squads

`VertigoFactory.sol` (behind a UUPS proxy) creates every engine as a `BeaconProxy` of the
upgradeable `LopmmEngine` implementation, with its own `VertigoPositions` beacon proxy, in one
transaction:

1. deploy positions and engine proxies (CREATE2, salt = creator + nonce; `predictNext`
   returns both);
2. `positions.initialize(engine, name, "VPOS")`;
3. `engine.initialize(...)`: settings, initial events (each with a frozen resolver) and the
   shipped Aqua strategy;
4. `gate.registerEngine(engine, 20 cap, promotional)` (factory is a gate registrar);
5. `collateral.transferFrom(creator, engine, funding)`.

Any failure reverts everything. `createSquad` is open to anyone; the caller becomes the
engine owner, funds it privately and its pool does not consume the global promotional
allowance. `createPublicEngine` is owner-only and promotional. The factory has no power over
an engine after creation; code upgrades go through the beacons (owner only). `ensNode` is recorded and emitted in `SquadCreated` for B to link
ENS names; ENS finalization and voting are not implemented here.

Isolation is tested in `test/integration/SquadFactory.t.sol`: separate books, state version,
reserves, balances, positions, strategy hashes, gate counters and admin powers.

Gas on an anvil Sepolia fork (Amsterdam schedule, where new state is repriced): `createSquad`
with three events used 5.40M with beacon proxies (4.11M with the earlier minimal clones).

Treasury, rounds and scoring are later work.
