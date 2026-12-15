// Copies the ONNX Runtime WebAssembly build into public/ort so the app serves it itself
// (no third-party CDN; cached by the service worker for offline use).
// The plain SIMD+threads build (13.6 MiB) is used: the WebGPU/asyncify build is 25.6 MiB,
// over Cloudflare Pages' 25 MiB per-file limit.
import { copyFile, mkdir, stat } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const src = path.join(root, "node_modules/onnxruntime-web/dist");
const dst = path.join(root, "public/ort");
await mkdir(dst, { recursive: true });
for (const f of ["ort-wasm-simd-threaded.mjs", "ort-wasm-simd-threaded.wasm"]) {
  await copyFile(path.join(src, f), path.join(dst, f));
  const { size } = await stat(path.join(dst, f));
  if (size > 25 * 1024 * 1024) throw new Error(`${f} is ${size} bytes: over the 25 MiB static-host limit`);
  console.log(`ort: public/ort/${f} (${(size / 1048576).toFixed(1)} MiB)`);
}
