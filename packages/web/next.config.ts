import type { NextConfig } from "next";

// The API is a separate service: packages/api locally (port 4000), the api-host project when
// deployed (API_ORIGIN). Proxying keeps the browser same-origin for cookies and origin checks.
const api = process.env.API_ORIGIN ?? "http://127.0.0.1:4000";
const config: NextConfig = {
  transpilePackages: ["@vertigo/design", "@vertigo/interfaces", "@vertigo/protocol-client"],
  async rewrites() {
    return {
      beforeFiles: [{ source: "/api/:path*", destination: `${api}/api/:path*` }],
      afterFiles: [],
      fallback: [],
    };
  },
};
export default config;
