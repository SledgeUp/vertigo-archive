# @vertigo/admin

Owner: A. God-mode admin portal for the live Sepolia deployment. Separate from B's
`packages/web` and `packages/api`; it talks to the contracts directly with ABIs from
`@vertigo/protocol-client/abi` and addresses from `deployments/11155111.json`.

```sh
pnpm --filter @vertigo/admin dev     # http://127.0.0.1:3100
pnpm --filter @vertigo/admin build
```

`packages/admin/.env.local` (git-ignored) holds `NEXT_PUBLIC_WALLETCONNECT_PROJECT_ID` and an
optional `NEXT_PUBLIC_SEPOLIA_RPC`. Both are public client settings; never put keys here.

Wallets: any EIP-6963 browser wallet (MetaMask etc.) or WalletConnect
(`@walletconnect/ethereum-provider` 2.26.0); the app switches the wallet to Sepolia.

| Tab | What it does |
| --- | --- |
| Dashboard | Every engine from the factory: funds, reserves, positions, members, events with live Yes price |
| Events & parlays | Define mock events (one per line) with frozen criteria, publish their text to the registry; build 1–3 leg parlay presets |
| Resolve | One click Yes / No / Void: the owner's `closeAndResolve` ends trading now and posts the final result; a resolver uses `resolve` after close |
| Squads & invites | Create a funded squad (test-token mint, approve, `createSquad`); add/remove members; signed invite links (no gas) and revocation |
| Treasury | Mint test collateral, fund engines, withdraw only the excess above reserves |
| System | Pause/unpause the gate, rotate the voucher signer, register engines, view and run beacon/UUPS upgrades |

`/join?e=&n=&x=&m=&s=` is the invite page: it shows the squad, checks the signer is an admin,
connects MetaMask/WalletConnect and calls `VertigoRegistry.join` (one Sepolia transaction).

Every action is an onchain transaction from the connected wallet; contracts enforce who may
do what (engine owner, event resolver, registry/beacon/proxy owner). Results are final once
posted.
