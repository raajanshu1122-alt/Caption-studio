import { expect, test, type Page } from "@playwright/test";
import path from "node:path";

const FIX = path.resolve("tests/fixtures");
const WEBM = path.join(FIX, "portrait-3s.webm"); // VP9 + Opus, 360x640, 3 s
const MP4 = path.join(FIX, "landscape-h264.mp4"); // H.264 + AAC, 640x360, 2 s
const PNG = path.join(FIX, "not-a-video.png");

async function importFrom(page: Page, file: string) {
  await page.getByTestId("video-input").first().setInputFiles(file);
}

async function expectPlayableVideo(page: Page, seconds: number) {
  const video = page.getByTestId("editor-video");
  await expect(video).toBeVisible();
  await expect.poll(() => video.evaluate((v: HTMLVideoElement) => v.readyState), { timeout: 10_000 }).toBeGreaterThanOrEqual(1);
  const duration = await video.evaluate((v: HTMLVideoElement) => v.duration);
  expect(duration).toBeCloseTo(seconds, 0);
  // It really plays: currentTime advances.
  await video.evaluate((v: HTMLVideoElement) => v.play());
  await expect.poll(() => video.evaluate((v: HTMLVideoElement) => v.currentTime), { timeout: 10_000 }).toBeGreaterThan(0.2);
  await video.evaluate((v: HTMLVideoElement) => v.pause());
}

test.describe("video import", () => {
  test("the picker asks Android for videos, not images or the camera", async ({ page }) => {
    await page.goto("/");
    const input = page.getByTestId("video-input").first();
    await expect(input).toHaveAttribute("type", "file");
    await expect(input).toHaveAttribute("accept", "video/*");
    expect(await input.getAttribute("capture")).toBeNull();
    expect(await input.getAttribute("multiple")).toBeNull();

    // Tapping the button opens the system file chooser.
    const chooser = page.waitForEvent("filechooser");
    await page.getByRole("button", { name: "New project" }).click();
    const fc = await chooser;
    expect(fc.isMultiple()).toBe(false);
  });

  test("imports a video from the gallery, stores it, and plays it in the editor", async ({ page }) => {
    await page.goto("/");
    const chooser = page.waitForEvent("filechooser");
    await page.getByRole("button", { name: "New project" }).click();
    await (await chooser).setFiles(WEBM);

    await expect(page).toHaveURL(/\/editor\/\?id=/, { timeout: 15_000 });
    await expect(page.getByTestId("editor-title")).toHaveText("portrait-3s");
    await expectPlayableVideo(page, 3);
    await expect(page.getByTestId("video-info")).toContainText("360×640");
    await expect(page.getByTestId("video-info")).toContainText("0:03");

    // The bytes went to OPFS (not just an in-memory object URL).
    const stored = await page.evaluate(async () => {
      const dir = await (await navigator.storage.getDirectory()).getDirectoryHandle("videos");
      const sizes: number[] = [];
      // @ts-expect-error -- async iterator on FileSystemDirectoryHandle
      for await (const [, h] of dir.entries()) sizes.push((await h.getFile()).size);
      return sizes;
    });
    expect(stored).toEqual([98219]);

    // Survives a full reload (persisted, not in-memory).
    await page.reload();
    await expectPlayableVideo(page, 3);

    // Listed in the library and on Home, with a thumbnail.
    await page.getByRole("link", { name: "Back to projects" }).click();
    const card = page.getByTestId("project-card");
    await expect(card).toHaveCount(1);
    await expect(card).toContainText("portrait-3s");
    await expect(card.locator("img")).toHaveJSProperty("complete", true);
    expect(await card.locator("img").evaluate((i: HTMLImageElement) => i.naturalWidth)).toBeGreaterThan(0);
    await page.getByRole("link", { name: "Home" }).click();
    await expect(page.getByTestId("project-card")).toHaveCount(1);
  });

  test("rejects an image with a clear message and saves nothing", async ({ page }) => {
    await page.goto("/projects/");
    await importFrom(page, PNG);
    await expect(page.getByTestId("import-error")).toContainText("is not a video");
    await page.getByRole("button", { name: "Close" }).click();
    await expect(page.getByTestId("projects-empty")).toBeVisible();
  });

  test("H.264 MP4 imports when the browser can decode it, otherwise fails with a real reason", async ({ page }) => {
    await page.goto("/projects/");
    const canH264 = await page.evaluate(() =>
      document.createElement("video").canPlayType('video/mp4; codecs="avc1.42E01E, mp4a.40.2"'),
    );
    await importFrom(page, MP4);
    if (canH264) {
      // Real Chrome on Android plays H.264, the format phone cameras record.
      await expect(page).toHaveURL(/\/editor\/\?id=/, { timeout: 15_000 });
      await expectPlayableVideo(page, 2);
    } else {
      // Playwright's open-source Chromium has no H.264 decoder: the app must say so honestly.
      await expect(page.getByTestId("import-error")).toContainText("can't open this video");
      await page.getByRole("button", { name: "Close" }).click();
      await expect(page.getByTestId("projects-empty")).toBeVisible();
    }
  });

  test("works offline", async ({ page, context }) => {
    await page.goto("/");
    await page.evaluate(() => navigator.serviceWorker.ready);
    await context.setOffline(true);
    try {
      await page.goto("/projects/");
      await importFrom(page, WEBM);
      await expect(page).toHaveURL(/\/editor\/\?id=/, { timeout: 15_000 });
      await expectPlayableVideo(page, 3);
    } finally {
      await context.setOffline(false);
    }
  });
});

test.describe("project library", () => {
  test("rename and delete", async ({ page }) => {
    await page.goto("/projects/");
    await importFrom(page, WEBM);
    await expect(page).toHaveURL(/\/editor\//, { timeout: 15_000 });
    await page.getByRole("link", { name: "Back to projects" }).click();

    await page.getByRole("button", { name: "Options for portrait-3s" }).click();
    await page.getByRole("button", { name: "Rename" }).click();
    await page.getByLabel("Project name").fill("Diwali reel");
    await page.getByRole("button", { name: "Save" }).click();
    await expect(page.getByTestId("project-card")).toContainText("Diwali reel");

    await page.reload();
    await expect(page.getByTestId("project-card")).toContainText("Diwali reel");

    await page.getByRole("button", { name: "Options for Diwali reel" }).click();
    await page.getByRole("button", { name: "Delete" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Delete" }).click();
    await expect(page.getByTestId("projects-empty")).toBeVisible();

    const left = await page.evaluate(async () => {
      const dir = await (await navigator.storage.getDirectory()).getDirectoryHandle("videos");
      let n = 0;
      // @ts-expect-error -- async iterator on FileSystemDirectoryHandle
      for await (const name of dir.keys()) if (name) n++;
      return n;
    });
    expect(left).toBe(0);
  });

  test("a missing video is detected and can be relinked", async ({ page }) => {
    await page.goto("/projects/");
    await importFrom(page, WEBM);
    await expect(page).toHaveURL(/\/editor\//, { timeout: 15_000 });
    const url = page.url();

    // Simulate Chrome clearing the stored copy.
    await page.evaluate(async () => {
      const dir = await (await navigator.storage.getDirectory()).getDirectoryHandle("videos");
      // @ts-expect-error -- async iterator on FileSystemDirectoryHandle
      for await (const name of dir.keys()) await dir.removeEntry(name);
    });

    await page.goto("/projects/");
    await expect(page.getByTestId("project-card")).toContainText("Video missing");
    await page.goto(url);
    await expect(page.getByTestId("video-missing")).toBeVisible();
    await expect(page.getByTestId("editor-video")).toHaveCount(0);

    // Same file → no warning, video plays again.
    await page.getByTestId("video-input").setInputFiles(WEBM);
    await expectPlayableVideo(page, 3);
    await expect(page.getByTestId("video-missing")).toHaveCount(0);
  });
});

test("project screens fit a phone screen", async ({ page }) => {
  await page.goto("/projects/");
  await importFrom(page, WEBM);
  await expect(page).toHaveURL(/\/editor\//, { timeout: 15_000 });
  for (const url of [page.url(), "/projects/", "/"]) {
    await page.goto(url);
    await page.waitForLoadState("networkidle");
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow, url).toBeLessThanOrEqual(0);
  }
});
