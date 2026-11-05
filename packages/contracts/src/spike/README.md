# Aqua plumbing spike

These three contracts establish premium/payout fund movement independently of the
pricing model. They do not implement World checks, LOPMM, outcome voting, Void,
a production factory or a custom SwapVM instruction. The fixed premium/payout
and trusted operator are explicit test controls. Collateral is valueless and
permissionlessly mintable. No owner withdrawal or arbitrary strategy registration.

Future economic trades must use the protected engine's reviewed authorization,
allowance and immutable purchased-share model, not reuse the smoke app as-is.
