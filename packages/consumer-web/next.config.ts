import type { NextConfig } from "next";
const config: NextConfig = {
  transpilePackages: ["@vertigo/consumer-contracts", "@vertigo/consumer-api"],
  serverExternalPackages: ["pg"],
};
export default config;
