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
    // Transformers.js imports the WebGPU build of ONNX Runtime, whose
    // asyncify .wasm is 25.6 MiB, over Cloudflare Pages' 25 MiB per-file limit.
    // We run Whisper on the plain WASM backend (self-hosted in /ort by
    // scripts/copy-ort.mjs), so bundle the WASM-only build instead.
    resolveAlias: {
      "onnxruntime-web/webgpu": "onnxruntime-web/wasm",
    },
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
