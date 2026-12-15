// Minimal static server for testing the production build (out/) locally or on a
// phone on the same Wi-Fi. Mirrors the headers in public/_headers.
//   node scripts/serve.mjs [--port 3000] [--host 0.0.0.0]
import { createServer } from "node:http";
import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../out");
const arg = (name, def) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > -1 ? process.argv[i + 1] : def;
};
const port = Number(arg("port", process.env.PORT ?? 3000));
const host = arg("host", "127.0.0.1");

const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json",
  ".webmanifest": "application/manifest+json",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
  ".txt": "text/plain; charset=utf-8",
  ".wasm": "application/wasm",
};

function headersFor(urlPath, file) {
  const h = {
    "Content-Type": TYPES[path.extname(file)] ?? "application/octet-stream",
    "Cross-Origin-Opener-Policy": "same-origin",
    "Cross-Origin-Embedder-Policy": "credentialless",
    "X-Content-Type-Options": "nosniff",
  };
  if (urlPath === "/sw.js" || urlPath === "/manifest.webmanifest") h["Cache-Control"] = "no-cache";
  else if (urlPath.startsWith("/_next/static/")) h["Cache-Control"] = "public, max-age=31536000, immutable";
  else h["Cache-Control"] = "no-cache";
  return h;
}

async function resolve(urlPath) {
  const safe = path.normalize(decodeURIComponent(urlPath)).replace(/^(\.\.[/\\])+/, "");
  let file = path.join(root, safe);
  if (!file.startsWith(root)) return null;
  try {
    const s = await stat(file);
    if (s.isDirectory()) {
      if (!urlPath.endsWith("/")) return { redirect: `${urlPath}/` };
      file = path.join(file, "index.html");
      await stat(file);
    }
    return { file };
  } catch {
    return null;
  }
}

createServer(async (req, res) => {
  const url = new URL(req.url ?? "/", "http://x");
  const hit = await resolve(url.pathname);
  if (hit?.redirect) {
    res.writeHead(308, { Location: hit.redirect + url.search }).end();
    return;
  }
  if (!hit) {
    res.writeHead(404, headersFor(url.pathname, "404.html"));
    createReadStream(path.join(root, "404.html")).on("error", () => res.end("Not found")).pipe(res);
    return;
  }
  res.writeHead(200, headersFor(url.pathname, hit.file));
  if (req.method === "HEAD") return res.end();
  createReadStream(hit.file).pipe(res);
}).listen(port, host, () => console.log(`serving out/ at http://${host}:${port}`));
