import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  transpilePackages: ["@lift/core"],
  // One static shell per route serves every param value, so a tap on a new
  // date or exercise renders from memory without asking the server.
  cacheComponents: true,
  partialPrefetching: true,
  // How long the browser keeps a fetched shell (default 5 minutes). Shells
  // hold no data, and a new deploy reloads the app on its next request.
  experimental: {
    staleTimes: { static: 30 * 24 * 60 * 60 },
    // Dev only: no error overlay for pages that never opted into validation.
    instantInsights: { validationLevel: "manual-warning" },
  },
  async redirects() {
    return [
      { source: "/ai-plan", destination: "/calendar", permanent: false },
      { source: "/settings/ai", destination: "/settings", permanent: false },
    ]
  },
};

export default nextConfig;
