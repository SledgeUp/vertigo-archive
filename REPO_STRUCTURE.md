# Repository structure

Separate frontend, backend and contracts codebases share explicit library packages
inside one repository. Each TypeScript package has its own package.json,
tsconfig.json and src entry point; contracts has its own Foundry configuration.

```text
vertigo/
├── README.md
├── CODEBASE_PLAN.md              # Implementation roadmap and acceptance gates
├── REPO_STRUCTURE.md             # This map
├── package.json                 # Workspace commands; A owns root + lockfile
├── pnpm-workspace.yaml
├── pnpm-lock.yaml
├── tsconfig.base.json
├── .env.example                 # Names only; secrets stay local/server-side
├── .github/workflows/ci.yml
├── packages/
│   ├── web/                     # FRONTEND — B
│   │   └── src/
│   │       ├── app/             # Implemented Next.js routes/layouts
│   │       ├── features/        # Discovery, slips, positions, squads
│   │       ├── components/      # Shared visual components
│   │       └── lib/             # Wallet/public config and API access
│   ├── api/                     # BACKEND — B
│   │   └── src/
│   │       ├── routes/          # HTTP/WebSocket transport
│   │       ├── auth/            # Wallet challenges + World verification
│   │       ├── services/        # Quotes, vouchers and squad workflows
│   │       ├── db/              # Schema, migrations and repositories
│   │       ├── indexer/         # Durable logs, backfill and reorg recovery
│   │       └── jobs/            # Limited keeper orchestration
│   ├── api-host/                # Serverless host for api (Vercel); web proxies /api here
│   ├── contracts/               # SMART CONTRACTS — A
│   │   ├── foundry.toml
│   │   ├── src/
│   │   │   ├── lopmm/           # Pure Solidity math
│   │   │   ├── engine/          # Trading, positions and liabilities
│   │   │   ├── vault/           # Protected collateral/Aqua maker
│   │   │   ├── adapters/        # Custom SwapVM + minimal smoke app
│   │   │   ├── registry/        # Event criteria and final outcomes
│   │   │   ├── identity/        # Shared allowance gate
│   │   │   ├── settlement/      # ENS, voting and checked CRE receiver
│   │   │   ├── squads/          # Factory and later treasury/lifecycle
│   │   │   └── interfaces/
│   │   ├── test/{unit,integration,invariant}/
│   │   ├── script/
│   │   └── lib/                 # Future pinned upstream submodules
│   ├── interfaces/              # A, reviewed with B
│   │   ├── src/                 # Shared types/units/event encodings
│   │   ├── abi/                 # Future generated contract ABI
│   │   ├── fixtures/            # Explicit mock data/signing fixtures
│   │   └── manifests/           # Future manifest schema/validation
│   ├── protocol-client/src/     # A; reads + transaction builders
│   ├── lopmm-core/src/          # A; pure TS math, no chain/app imports
│   ├── cre/src/                 # A; objective-resolution workflows
│   ├── ens/src/                 # B; names/records/permissions scripts
│   └── bots/src/                # B orchestration + A pricing/reference
├── deployments/                 # A; actual chain manifests, none yet
├── scripts/
│   ├── check-structure.mjs
│   └── deploy/                  # A; future orchestration
├── docs/
│   ├── PLAN.md                  # Navigation/precedence
│   ├── STATUS.md
│   ├── SPIKE.md
│   ├── ENS.md
│   ├── DEBRIEF.md
│   ├── protocol/DESIGN.md        # A
│   └── app/DESIGN.md             # B
└── [original planning documents retained at root]
```

## Dependency direction

```text
web ────────→ protocol-client ──→ interfaces
api ────────→ protocol-client
api/bots ───→ lopmm-core
api/ens/cre/bots ──────────────→ interfaces
contracts ──→ pinned Solidity dependencies (when installed)
```

No frontend-to-backend source imports, backend-to-frontend imports, or execution
SDK imports inside lopmm-core. Network access, signed transactions and browser
state live outside pricing. Interface changes are versioned and reviewed together.

Folders marked by README files are reserved boundaries, not completed modules.
Next.js routes now live in packages/web/src/app and the Hono runtime in packages/api/src/server.ts. The existing auth.ts/store.ts modules coexist with the reserved service folders. Math/CRE/bot entries remain scaffolds; protocol-client contains both the HTTP client and Aqua helper; contracts now contain the Aqua/SwapVM smoke spike; the production LOPMM engine is pending. Run pnpm dev for the local fixture application.
