# Third World staging identity: upstream simulator blocker

Verified 6 November 2026. No production World verification is claimed.

## App issues fixed

IDKit's “Verification declined / Failed to verify your credential proof” is its generic host-callback failure screen. It does not identify whether the proof was rejected upstream or by the application. Vertigo now preserves the safe backend error and closes the generic modal. User retry returned IDENTITY_ALREADY_BOUND: the proof reached the existing person/wallet uniqueness checks and was rejected as already linked. Those checks and the identity salt are unchanged.

IDKit 4.6.0 hides the staging simulator link inside its desktop-only QR panel below 1025px. A staging-only CSS rule now keeps the QR panel/link visible on narrow windows. Fresh RP requests remount the widget by nonce. Nine targeted error/World tests and the production web build pass.

## Upstream identity selection bug

The hosted simulator's public identity-page bundle uses `parseInt(i.id,10)` for the `identity_index` posted to /api/sidecar/proof/uniqueness. Its identity generator constructs id from an encoded commitment (hexadecimal 0x prefix), while the selectable test identity number is in meta.idNumber. Decimal parsing of such an id returns zero. This maps otherwise different selected test profiles to the same prover identity index, explaining repeated valid proofs that Vertigo recognizes as already bound.

Confirmed against official source commit ae8e4b807a97cb7a386408e4ba9d2aa2da206c17 and the deployed public scripts:

- https://github.com/worldcoin/simulator/blob/ae8e4b807a97cb7a386408e4ba9d2aa2da206c17/src/components/Modal/index.tsx
- https://github.com/worldcoin/simulator/blob/ae8e4b807a97cb7a386408e4ba9d2aa2da206c17/src/hooks/useIdentity.ts
- https://simulator.worldcoin.org/_next/static/chunks/pages/id/%5Bid%5D-d0aaa50dd860f567.js
- https://simulator.worldcoin.org/_next/static/chunks/pages/index-df86ec7ccd8b18ac.js

Suggested patch for the World team: simulator-v4-identity-index.patch. Send the selected identity.meta.idNumber instead and reject invalid indexes. After deploying the simulator fix, verify that two selected test profiles send distinct identity_index values and yield distinct nullifiers for the same app/action, without logging proof objects or connector URLs.

This is an upstream patch proposal, not a change deployed to the hosted simulator. No issue, message or PR was posted. Vertigo cannot fix an externally hosted browser bundle from its own frontend. A locally hosted simulator would also need the World team's proof-sidecar configuration; do not invent credentials or bypass verification.

## Resume the live ENS test

Obtain a fresh proof from a distinct corrected staging profile for an unbound wallet, verify through Vertigo's existing World endpoint, make one small voucher trade, and check gate.humanOf differs from the deployer and ENS owner. Then A can open Mumbai event 3 with the three eligible members and the ENS owner as proposer. Suggested close: two hours after setup. Sign/publish records before close; import during the subsequent ten minutes. Existing bindings, allowance counters, ENS routing and the three-elector requirement remain unchanged.
