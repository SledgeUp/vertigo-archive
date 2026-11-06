import type { NextConfig } from "next";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../..", import.meta.url));
const config: NextConfig = {
  transpilePackages: [
    "@vertigo/api",
    "@vertigo/interfaces",
    "@vertigo/protocol-client",
    "@vertigo/ens",
    "@vertigo/lopmm-core",
  ],
  outputFileTracingRoot: root,
  turbopack: { root },
  // Workspace TypeScript sources import siblings as "./x.js" (NodeNext style); webpack resolves
  // those to the .ts files.
  webpack: (webpackConfig) => {
    webpackConfig.resolve.extensionAlias = { ".js": [".ts", ".tsx", ".js"] };
    return webpackConfig;
  },
};
export default config;
