# Deployment scripts

`DeployAquaSmoke.s.sol` prepares collateral/app/vault on chain 11155111 and verifies
the official registry's code hash. It reads DEPLOYER_PRIVATE_KEY at runtime only.
This script has not been broadcast. It does not deploy a fresh registry or final
LOPMM router. Add receipt/manifest output before using a public deployment as
integration evidence; never record the key or an authenticated RPC URL.
