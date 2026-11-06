import type { NextConfig } from "next";
const config: NextConfig = {
  transpilePackages: ["@vertigo/design", "@vertigo/protocol-client"],
};
export default config;
