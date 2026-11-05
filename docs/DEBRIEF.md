# World integration debrief

Status: no real credential success yet; portal configuration is required.

Implemented: official @worldcoin/idkit and idkit-core 4.6.0; wallet-bound server RP signature; v4 Proof of Human request; original proof forwarded to official verifier; expected environment/action/signal/credential checks; persistent numeric-nullifier-derived identity binding; nonce consumption; optional signed capacity voucher.

Tests use an explicitly stubbed verifier. The local sample identity never calls World. Neither is evidence of a real World credential.

During real setup, record: time to first success; credential chosen and why; production/staging environment; actual success plus cancelled/unavailable/duplicate-wallet path; friction; missing docs; one most useful improvement. Do not store proof payloads or raw nullifiers in the public evidence.

Trust: backend issues allowance signatures. A's deployed gate must independently enforce spending and global/squad policy. Backend binding is not onchain World proof verification.
