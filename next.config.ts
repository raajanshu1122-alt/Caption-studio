import type { NextConfig } from "next";

/**
 * Caption Studio is a fully client-side app delivered as a static export
 * (`out/`) so it can be hosted for free on any static host.
 *
 * Note: Next 16's `cacheComponents` / `partialPrefetching` are NOT supported
 * with `output: "export"`, so they are intentionally left disabled.
 */
const nextConfig: NextConfig = {
  output: "export",
  // Emit /projects/index.html instead of /projects.html: works on every static
  // host and gives the service worker one canonical URL per route.
  trailingSlash: true,
  images: { unoptimized: true },
  reactStrictMode: true,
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
