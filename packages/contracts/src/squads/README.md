# src/squads

`VertigoFactory.sol` creates every engine as an EIP-1167 clone of one `LopmmEngine`
implementation, with its own `VertigoPositions` clone, in one transaction:

1. clone positions and engine (CREATE2, salt = creator + nonce; `predictNext` returns both);
2. `positions.initialize(engine, name, "VPOS")`;
3. `engine.initialize(...)`: settings, initial events (each with a frozen resolver) and the
   shipped Aqua strategy;
4. `gate.registerEngine(engine, 20 cap, promotional)` (factory is a gate registrar);
5. `collateral.transferFrom(creator, engine, funding)`.

Any failure reverts everything. `createSquad` is open to anyone; the caller becomes the
engine owner, funds it privately and its pool does not consume the global promotional
allowance. `createPublicEngine` is owner-only and promotional. The factory has no power over
an engine after creation. `ensNode` is recorded and emitted in `SquadCreated` for B to link
ENS names; ENS finalization and voting are not implemented here.

Isolation is tested in `test/integration/SquadFactory.t.sol`: separate books, state version,
reserves, balances, positions, strategy hashes, gate counters and admin powers.

Gas: `createSquad` with three events measures about 0.97M in Foundry (Cancun schedule) and
4.11M on an anvil Sepolia fork (Amsterdam schedule, where new state is repriced).

Treasury, rounds and scoring are later work.
