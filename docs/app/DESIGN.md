# Application design

A small Next.js client talks to a Hono Node service through same-origin /api rewrites. All interaction state stays on the client; signing keys and durable identity/session state stay in the service. No browser localStorage is used for secrets.

The current UI has Explore, Positions and Squad tabs. Selection allows one to three unique legs. An explicit preview shows every scenario payout and fee-inclusive net. A fixed reference fixture is not a live price and does not spend the entire budget. Sample identity and every demo mutation are clearly distinguished from World/onchain actions.

API uses exact decimal string amounts and the shared provider interface. SQLite persists per-namespace documents, single-use auth/RP nonces, wallet/person binding, fixture quotes/positions/results. Synchronous BEGIN IMMEDIATE transactions protect compound fixture writes. This is not a blockchain indexer.

Wallet login requires a fresh server challenge and actual EIP-191 signature. Sessions are opaque random tokens; only hashes are stored. Cookies are HTTP-only, SameSite Strict and Secure for HTTPS origins. POST origin checks and CORS allow only the configured web origin.

World v4 requires a single Proof of Human response with expected action/environment and SDK-hashed wallet signal. The server forwards the original payload to World's verifier, checks success/environment, consumes nonce, persists binding, then optionally signs the proposed capacity schema. UI requests no legacy proofs. Backend signature trust is explicit.

ENS tools use configured Sepolia contracts and normalize names. Writes are simulated and confirmed through the user's wallet. No backend ENS private key exists. Namespace registration, permissions and immutable event finalization are still integration work.

WebSocket emits public snapshot invalidations only. Five-second polling is the fallback. No position owner, proof, nullifier or voucher is broadcast. Real indexing must later use A's logs, canonical IDs, deployment block, confirmations and reorg rollback.

The visual system uses dark ink panels, sage actions, violet chain events and amber squad events. Fixed constellation layout avoids a heavy graph library for eight nodes. Links are explicitly illustrative. Mobile stacks the slip below the list, retains all payout rows and respects reduced motion.

Test coverage focuses on exact units, quote concurrency, cross-engine isolation, result immutability, claims, signatures, proof-context rejection, nonce reuse, duplicate wallets, live-mode failure and v2 setter encoding.
