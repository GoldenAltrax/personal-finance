import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Self-contained server bundle for the Docker image.
  output: "standalone",
  poweredByHeader: false,
  // No next/image in this app; switch the optimiser off so /_next/image can't fetch anything.
  images: { unoptimized: true },
  experimental: {
    // CSV imports send the file's text to a server action (capped at 2 MB in lib/import).
    serverActions: { bodySizeLimit: "3mb" },
  },
  // better-sqlite3 and argon2 are native modules; keep them out of the bundle.
  serverExternalPackages: ["better-sqlite3", "@node-rs/argon2"],
  // Cache Components is off on purpose: every page renders per request so the
  // session is re-checked each time and the CSP nonce is fresh.
  async headers() {
    // Baseline for paths the proxy skips (static build assets); the proxy sets the full set.
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Robots-Tag", value: "noindex, nofollow, noarchive" },
          { key: "Referrer-Policy", value: "no-referrer" },
        ],
      },
    ];
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
