import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "standalone",
  /**
   * The data layer is a live REST API polled from the browser, so there is
   * little to prerender. `cacheComponents` would only block the shell on
   * request-time values such as the current pathname and footer year.
   */
  cacheComponents: false,
  experimental: {
    agentUpgrade: "security",
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  async redirects() {
    return [
      {
        source: "/:path*",
        has: [{ type: "host", value: "www.retailtraders.in" }],
        destination: "https://retailtraders.in/:path*",
        permanent: true,
      },
      { source: "/verify/upstox", destination: "/upstox-verified-pnl", permanent: true },
      { source: "/verify/angel-one", destination: "/angel-one-verified-pnl", permanent: true },
      { source: "/verify/dhan", destination: "/dhan-verified-pnl", permanent: true },
      {
        source: "/compare/sensibull-verified-pnl-alternative",
        destination: "/sensibull-verified-pnl-alternative",
        permanent: true,
      },
    ];
  },
};

export default nextConfig;
