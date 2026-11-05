import { readRecords } from "./index";
const { RPC_URL, ENS_RESOLVER_ADDRESS, ENS_NAME } = process.env;
if (!RPC_URL || !ENS_RESOLVER_ADDRESS || !ENS_NAME)
  throw new Error(
    "Set RPC_URL, ENS_RESOLVER_ADDRESS and ENS_NAME in the root .env.",
  );
console.log(
  JSON.stringify(
    await readRecords(RPC_URL, ENS_RESOLVER_ADDRESS as `0x${string}`, ENS_NAME),
    null,
    2,
  ),
);
