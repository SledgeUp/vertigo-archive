import {
  createPublicClient,
  http,
  isAddress,
  parseAbi,
  formatEther,
} from "viem";
import { sepolia } from "viem/chains";
import { normalize } from "viem/ens";
const owner = process.argv[2];
const name = normalize(process.argv[3] ?? "vertigo-mumbai-2026.eth");
if (!owner || !isAddress(owner))
  throw new Error("Supply the public owner wallet address.");
const labels = name.split(".");
if (labels.length !== 2 || labels[1] !== "eth")
  throw new Error("Supply a parent .eth name.");
// Official ENS deployment table, checked 5 November 2026. This is the registrar, not a resolver.
const registrar = "0xf633e7fc17e2bbe0d0965d18ec1821dcb754a3d3";
const client = createPublicClient({
  chain: sepolia,
  transport: http(process.env.RPC_URL?.split(",")[0]?.trim(), { timeout: 15000 }),
});
if ((await client.getChainId()) !== sepolia.id)
  throw new Error("RPC is not Sepolia.");
if (!(await client.getCode({ address: registrar })))
  throw new Error("ENS registrar is missing on this chain.");
const [available, balance] = await Promise.all([
  client.readContract({
    address: registrar,
    abi: parseAbi(["function isAvailable(string label) view returns (bool)"]),
    functionName: "isAvailable",
    args: [labels[0]!],
  }),
  client.getBalance({ address: owner }),
]);
console.log(
  JSON.stringify(
    {
      chainId: sepolia.id,
      name,
      owner,
      available,
      sepoliaETH: formatEther(balance),
      registrar,
      registrationApp: "https://sepolia.app.ens.domains",
      broadcast: false,
    },
    null,
    2,
  ),
);
