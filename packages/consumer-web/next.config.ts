import type { NextConfig } from "next";
const config: NextConfig = {
  transpilePackages: [
    "@vertigo/consumer-contracts",
    "@vertigo/consumer-api",
    "@vertigo/prediction-core",
  ],
  serverExternalPackages: ["pg"],
};
export default config;
