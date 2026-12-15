import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { mkdtemp, mkdir, rm, writeFile, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { buildServiceWorker, fileToUrl, MAX_PRECACHE_BYTES } from "./build-sw.mjs";

describe("fileToUrl", () => {
  it("maps index.html files to directory URLs", () => {
    expect(fileToUrl("index.html")).toBe("/");
    expect(fileToUrl(path.join("projects", "index.html"))).toBe("/projects/");
    expect(fileToUrl(path.join("_next", "static", "chunks", "a.js"))).toBe("/_next/static/chunks/a.js");
    expect(fileToUrl("404.html")).toBe("/404.html");
  });
});

describe("buildServiceWorker", () => {
  let dir;
  beforeAll(async () => {
    dir = await mkdtemp(path.join(tmpdir(), "cs-sw-"));
    await mkdir(path.join(dir, "projects"), { recursive: true });
    await mkdir(path.join(dir, "_next/static/chunks"), { recursive: true });
    await writeFile(path.join(dir, "index.html"), "<html>home</html>");
    await writeFile(path.join(dir, "projects/index.html"), "<html>projects</html>");
    await writeFile(path.join(dir, "_next/static/chunks/app.js"), "console.log(1)");
    await writeFile(path.join(dir, "_next/static/chunks/app.js.map"), "{}");
    await writeFile(path.join(dir, "_headers"), "/*");
    await writeFile(path.join(dir, "sw.js"), "old");
    await writeFile(path.join(dir, "huge.wasm"), Buffer.alloc(MAX_PRECACHE_BYTES + 1));
  });
  afterAll(() => rm(dir, { recursive: true, force: true }));

  it("precaches build files, skipping maps, headers, the SW itself and huge files", async () => {
    const { urls, skipped } = await buildServiceWorker({ dir });
    expect(urls.sort()).toEqual(["/", "/_next/static/chunks/app.js", "/projects/"]);
    expect(skipped.join()).toMatch(/huge\.wasm/);
  });

  it("writes a SW whose version changes when content changes", async () => {
    const a = await buildServiceWorker({ dir });
    const written = await readFile(path.join(dir, "sw.js"), "utf8");
    expect(written).toContain(`const VERSION = "${a.version}"`);
    expect(written).toContain('"/projects/"');
    expect(written).not.toContain("__PRECACHE_MANIFEST__");

    const same = await buildServiceWorker({ dir, write: false });
    expect(same.version).toBe(a.version);

    await writeFile(path.join(dir, "index.html"), "<html>home v2</html>");
    const b = await buildServiceWorker({ dir, write: false });
    expect(b.version).not.toBe(a.version);
  });
});
