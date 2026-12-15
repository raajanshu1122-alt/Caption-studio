import { expect, test, type Page } from "@playwright/test";
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";

async function waitForSwControl(page: Page) {
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  // On first install the SW claims the page; wait until it controls it.
  await expect
    .poll(() => page.evaluate(() => navigator.serviceWorker.controller?.state ?? null), { timeout: 15_000 })
    .toBe("activated");
}

test.describe("manifest and installability", () => {
  test("manifest is linked and has everything Android needs", async ({ page, request }) => {
    await page.goto("/");
    const href = await page.locator('link[rel="manifest"]').getAttribute("href");
    expect(href).toBe("/manifest.webmanifest");

    const res = await request.get(href!);
    expect(res.ok()).toBe(true);
    expect(res.headers()["content-type"]).toContain("application/manifest+json");
    const m = await res.json();
    expect(m.name).toBe("Caption Studio");
    expect(m.short_name.length).toBeLessThanOrEqual(12);
    expect(m.display).toBe("standalone");
    expect(m.start_url).toMatch(/^\//);
    expect(m.id).toBe("/");

    const sizes = (purpose: string) =>
      m.icons.filter((i: { purpose: string }) => i.purpose === purpose).map((i: { sizes: string }) => i.sizes);
    expect(sizes("any")).toEqual(expect.arrayContaining(["192x192", "512x512"]));
    expect(sizes("maskable")).toEqual(expect.arrayContaining(["512x512"]));

    // Every icon must exist, be a PNG and have the declared pixel size.
    for (const icon of m.icons) {
      const r = await request.get(icon.src);
      expect(r.ok(), icon.src).toBe(true);
      const buf = await r.body();
      expect(buf.subarray(1, 4).toString()).toBe("PNG");
      const w = buf.readUInt32BE(16);
      const h = buf.readUInt32BE(20);
      expect(`${w}x${h}`, icon.src).toBe(icon.sizes);
    }
  });

  // NOTE: CDP's Page.getInstallabilityErrors returns [] even for a manifest with
  // no icons in current headless Chromium (verified with negative controls), so
  // it proves nothing. Instead we read the manifest *as Chrome parsed it* and
  // check Chrome's documented install criteria against it.
  test("Chrome loads the manifest and the documented install criteria are met", async ({ page }) => {
    await page.goto("/");
    await waitForSwControl(page);
    const cdp = await page.context().newCDPSession(page);
    const { url, errors, data } = await cdp.send("Page.getAppManifest");
    expect(url).toMatch(/\/manifest\.webmanifest$/);
    expect(errors).toEqual([]);
    const m = JSON.parse(data!);

    expect(m.name || m.short_name).toBeTruthy();
    expect(["standalone", "fullscreen", "minimal-ui"]).toContain(m.display);
    expect(m.start_url).toBeTruthy();
    expect(m.prefer_related_applications ?? false).toBe(false);
    const sizes = m.icons.map((i: { sizes: string }) => i.sizes);
    expect(sizes).toEqual(expect.arrayContaining(["192x192", "512x512"]));

    // Served from a secure context with an active SW that has a fetch handler.
    expect(await page.evaluate(() => window.isSecureContext)).toBe(true);
    const sw = await page.evaluate(async () => (await navigator.serviceWorker.getRegistration())?.active?.scriptURL);
    expect(sw).toMatch(/\/sw\.js$/);
    const swSource = await (await page.request.get("/sw.js")).text();
    expect(swSource).toContain('addEventListener("fetch"');
  });
});

test.describe("offline support", () => {
  test("service worker precaches the shell and the app works offline", async ({ page, context }) => {
    await page.goto("/");
    await waitForSwControl(page);

    const cached = await page.evaluate(async () => {
      const keys = await caches.keys();
      const shell = keys.find((k) => k.startsWith("cs-shell-"));
      if (!shell) return [];
      const reqs = await (await caches.open(shell)).keys();
      return reqs.map((r) => new URL(r.url).pathname);
    });
    for (const p of ["/", "/projects/", "/templates/", "/settings/", "/manifest.webmanifest", "/icons/icon-512.png"]) {
      expect(cached, p).toContain(p);
    }

    await context.setOffline(true);
    try {
      // Hard reload of the home page while offline.
      await page.reload();
      await expect(page.getByRole("heading", { name: /Captions that speak/ })).toBeVisible();
      await expect(page.getByTestId("offline-badge")).toBeVisible();

      // The installed start_url (with query string) opens offline.
      await page.goto("/?source=pwa");
      await expect(page.getByRole("heading", { name: /Captions that speak/ })).toBeVisible();

      // Full-page loads of other routes work offline.
      await page.goto("/settings/");
      await expect(page.getByRole("heading", { name: "Device", level: 1 })).toBeVisible();
      await expect(page.getByTestId("device-readiness")).toBeVisible();

      // Client-side navigation through the bottom nav works offline.
      await page.getByRole("link", { name: "Projects" }).click();
      await expect(page).toHaveURL(/\/projects\/$/);
      await expect(page.getByRole("heading", { name: "Projects", level: 1 })).toBeVisible();
      await page.getByRole("link", { name: "Templates" }).click();
      await expect(page.getByRole("heading", { name: "Templates", level: 1 })).toBeVisible();

      // Unknown URL offline: the cached 404 page, not the browser's dino page.
      await page.goto("/does-not-exist/");
      await expect(page.getByText("This page doesn't exist.")).toBeVisible();
    } finally {
      await context.setOffline(false);
    }
  });

  test("a new deployment shows an update prompt and reloads only when the user asks", async ({ page }) => {
    const swPath = path.resolve("out/sw.js");
    const original = await readFile(swPath, "utf8");

    await page.goto("/");
    await waitForSwControl(page);
    const oldVersion = original.match(/const VERSION = "(\w+)"/)![1];

    // The first install must not reload the page or show the prompt.
    await expect(page.getByText("A new version of Caption Studio is ready.")).toHaveCount(0);

    // Simulate a new deployment: a changed sw.js with a new version.
    await writeFile(swPath, original.replace(`const VERSION = "${oldVersion}"`, 'const VERSION = "e2eupdate000"'));
    try {
      await page.evaluate(async () => (await navigator.serviceWorker.getRegistration())!.update());
      const banner = page.getByText("A new version of Caption Studio is ready.");
      await expect(banner).toBeVisible({ timeout: 15_000 });

      const reloaded = page.waitForEvent("load");
      await page.getByRole("button", { name: "Reload" }).click();
      await reloaded;
      await expect
        .poll(() => page.evaluate(async () => (await caches.keys()).filter((k) => k.startsWith("cs-shell-"))))
        .toEqual(["cs-shell-e2eupdate000"]);
    } finally {
      await writeFile(swPath, original);
    }
  });
});
