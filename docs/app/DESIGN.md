# Application design

> Historical design reference. Some future-tense architecture and fixture descriptions below belong to the initial implementation stage. Use [How Vertigo works](../HOW_VERTIGO_WORKS.md) for the current deployed design; source types and ABIs define the actual interfaces.


A small Next.js client talks to a Hono Node service through same-origin /api rewrites. All interaction state stays on the client; signing keys and durable identity/session state stay in the service. No browser localStorage is used for secrets.

The current UI has Explore, Positions and Squad tabs. Selection allows one to three unique legs. An explicit preview shows every scenario payout and fee-inclusive net. A fixed reference fixture is not a live price and does not spend the entire budget. Sample identity and every demo mutation are clearly distinguished from World/onchain actions.

API uses exact decimal string amounts and the shared provider interface. SQLite persists per-namespace documents, single-use auth/RP nonces, wallet/person binding, fixture quotes/positions/results. Synchronous BEGIN IMMEDIATE transactions protect compound fixture writes. This is not a blockchain indexer.

Wallet login requires a fresh server challenge and actual EIP-191 signature. Sessions are opaque random tokens; only hashes are stored. Cookies are HTTP-only, SameSite Strict and Secure for HTTPS origins. POST origin checks and CORS allow only the configured web origin.

World v4 requires a single Proof of Human response with expected action/environment and SDK-hashed wallet signal. The server forwards the original payload to World's verifier, checks success/environment, consumes nonce, persists binding, then optionally signs the proposed capacity schema. UI requests no legacy proofs. Backend signature trust is explicit.

ENS tools use configured Sepolia contracts and normalize names. Writes are simulated and confirmed through the user's wallet. No backend ENS private key exists. Namespace registration, permissions and immutable event finalization are still integration work.

WebSocket emits public snapshot invalidations only. Five-second polling is the fallback. No position owner, proof, nullifier or voucher is broadcast. Real indexing must later use A's logs, canonical IDs, deployment block, confirmations and reorg rollback.

The visual system comes from the shared `@vertigo/design` package (also used by the admin portal): a graphite ground, silver hairline structure, one cobalt-to-ice accent and desaturated Yes/No/Void tones, set in IBM Plex Sans and Plex Mono with tabular figures for every amount. Explore centres on the operator globe (three.js, lazy-loaded and split from the initial bundle): squads sit at their cities, the selected squad's events orbit it, and slip legs are joined by arcs. Live mode pairs the globe and event grid with a sticky funds console (balance, legs, amount, quote, every-scenario payout table, buy); positions have their own tab. The globe pauses offscreen, stops auto-rotation under reduced motion and falls back to text without WebGL. At 1100px and below the console stacks under the markets; layouts are checked at 1440, 1024, 768 and 390px. Trading, claim, World, ENS and squad logic are unchanged by the redesign.

Test coverage focuses on exact units, quote concurrency, cross-engine isolation, result immutability, claims, signatures, proof-context rejection, nonce reuse, duplicate wallets, live-mode failure and v2 setter encoding.

Wallet selection uses EIP-6963 announcements, with legacy injected-provider fallback when no announcements are available. Connect opens a named picker instead of immediately requesting accounts from window.ethereum. The selected provider is retained for login signatures, ENS simulations and transactions. Authentication is marked connected only after server signature verification; account changes or provider disconnects clear the local identity and log out the session. ENS publishing also checks the selected provider's current account and Sepolia chain before requesting a transaction. No wallet icons supplied by extensions are executed or rendered as markup. Discovery reference: https://eips.ethereum.org/EIPS/eip-6963.

Four wallet discovery regression tests cover multiple providers despite a Trust default, duplicate and late announcements, cleanup, legacy arrays, invalid announcements and no-wallet browsers. Frontend type check and production build passed. Browser checks verified opening and dismissing the picker and its no-extension guidance; the preview browser has no wallet extensions, so actual extension signing still requires the user's browser.
