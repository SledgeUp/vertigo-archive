# Deployment scripts

`DeployAquaSmoke.s.sol` prepares collateral/app/vault on chain 11155111 and verifies
the official registry's code hash. It reads DEPLOYER_PRIVATE_KEY at runtime only.
This script has not been broadcast. It does not deploy a fresh registry or final
LOPMM router. Add receipt/manifest output before using a public deployment as
integration evidence; never record the key or an authenticated RPC URL.

`DeployEngine.s.sol` deploys the public engine stack on chain 11155111 (or an anvil fork of
it): a stock v1.0.2 router bound to the verified official registry, test collateral,
`CapacityGate` (40 promotional cap), the `LopmmEngine`/`VertigoPositions` implementations
and `VertigoFactory` (gate registrar, 20 personal cap), then creates the public engine as a
factory clone (8 events, 100-token liquidity, 30 bps fee) with the three objective demo events,
funded. The manifest adds `factory` and `engineImplementation`. It reads DEPLOYER_PRIVATE_KEY and
CAPACITY_SIGNER_ADDRESS (or CAPACITY_SIGNER_PRIVATE_KEY) at runtime and writes the git-ignored
`deployments/local-11155111.json`. The resolver is the deployer until voting/CRE land. Not yet
broadcast publicly.
