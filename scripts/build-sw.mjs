// Post-build step: generates out/sw.js with a precache list of every file in the
// static export, plus a build version derived from the files' contents.
// Run automatically by `npm run build`.
import { createHash } from "node:crypto";
import { readdir, readFile, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const outDir = path.join(root, "out");

/** Files larger than this are not precached (e.g. future WASM blobs); they are cached at runtime. */
export const MAX_PRECACHE_BYTES = 5 * 1024 * 1024;
const EXCLUDE = [/^sw\.js$/, /^_headers$/, /^_redirects$/, /\.map$/, /(^|\/)\.DS_Store$/];

async function walk(dir) {
  const entries = await readdir(dir, { withFileTypes: true });
  const files = await Promise.all(
    entries.map((e) => {
      const full = path.join(dir, e.name);
      return e.isDirectory() ? walk(full) : [full];
    }),
  );
  return files.flat();
}

/** Maps a file inside out/ to the URL the browser requests. index.html → its directory URL. */
export function fileToUrl(rel) {
  const posix = rel.split(path.sep).join("/");
  if (posix === "index.html") return "/";
  if (posix.endsWith("/index.html")) return `/${posix.slice(0, -"index.html".length)}`;
  return `/${posix}`;
}

export async function buildServiceWorker({ dir = outDir, write = true } = {}) {
  const files = (await walk(dir)).sort();
  const hash = createHash("sha256");
  const urls = [];
  const skipped = [];
  let totalBytes = 0;

  for (const file of files) {
    const rel = path.relative(dir, file);
    if (EXCLUDE.some((re) => re.test(rel.split(path.sep).join("/")))) continue;
    const { size } = await stat(file);
    if (size > MAX_PRECACHE_BYTES) {
      skipped.push(`${rel} (${(size / 1048576).toFixed(1)} MB)`);
      continue;
    }
    const url = fileToUrl(rel);
    hash.update(url);
    hash.update(await readFile(file));
    urls.push(url);
    totalBytes += size;
  }

  const version = hash.digest("hex").slice(0, 12);
  const template = await readFile(path.join(root, "scripts/sw.template.js"), "utf8");
  const sw = template
    .replace("__BUILD_VERSION__", version)
    .replace("__PRECACHE_MANIFEST__", JSON.stringify(urls, null, 2));

  if (write) await writeFile(path.join(dir, "sw.js"), sw);
  return { version, urls, skipped, totalBytes, sw };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { version, urls, skipped, totalBytes } = await buildServiceWorker();
  console.log(
    `sw: version ${version}, precaching ${urls.length} files (${(totalBytes / 1024).toFixed(0)} KB)`,
  );
  if (skipped.length) console.log(`sw: not precached (too large): ${skipped.join(", ")}`);
}
