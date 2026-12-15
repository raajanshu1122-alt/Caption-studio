import { expect, test, type Page } from "@playwright/test";
import fs from "node:fs";
import https from "node:https";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";

/**
 * On-device transcription, end to end, in Chromium (the engine of Chrome on Android).
 *
 * The real Whisper model (~249 MB) is not committed. To run the full tests, point
 * CS_MODEL_DIR at a folder laid out like the Hugging Face hub
 * (<dir>/onnx-community/whisper-small_timestamped/onnx/*.onnx, config.json, ...).
 * Requests to huggingface.co are then answered from that folder, so the test is
 * byte-for-byte what a phone downloads, minus the network.
 * Without CS_MODEL_DIR those tests are skipped (and say so); the failure-path
 * tests always run.
 *
 * Fixture: tests/fixtures/hindi-speech.mp4: two real Hindi sentences from
 * Google FLEURS (CC BY 4.0) with 1.5 s of silence between them:
 *   0.00–10.62 s  "अपनी सरकार के अलावा आप अन्य देशों की सरकारों की सलाह ले सकते हैं …"
 *   12.12–17.22 s "टेलीविजन रिपोर्टों में प्लांट से निकलने वाला सफेद धुआं दिखाया गया है"
 */
const FIX = path.resolve("tests/fixtures");
const HINDI = path.join(FIX, "hindi-speech.mp4");
const MODEL_DIR = process.env.CS_MODEL_DIR;
const SECOND_SENTENCE_START = 12.12;
const DURATION = 17.22;

/**
 * A local HTTPS server that answers like huggingface.co from CS_MODEL_DIR. Requests are
 * redirected to it with route.continue, so the app's real fetch/caching code runs unchanged.
 * (Playwright's route.fulfill cannot carry 200+ MB bodies.)
 */
const MODEL_PORT = 4443;
let modelServer: https.Server | null = null;
let servedBytes = 0;

function startModelServer(): Promise<void> {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "cs-cert-"));
  execFileSync("openssl", [
    "req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "1", "-subj", "/CN=huggingface.co",
    "-keyout", path.join(dir, "key.pem"), "-out", path.join(dir, "cert.pem"),
  ], { stdio: "ignore" });
  modelServer = https.createServer(
    { key: fs.readFileSync(path.join(dir, "key.pem")), cert: fs.readFileSync(path.join(dir, "cert.pem")) },
    (req, res) => {
      res.setHeader("access-control-allow-origin", "*");
      // /<org>/<repo>/resolve/<rev>/<file>
      const m = new URL(req.url ?? "/", "https://huggingface.co").pathname.match(/^\/([^/]+)\/([^/]+)\/resolve\/[^/]+\/(.+)$/);
      const file = m && path.join(MODEL_DIR!, m[1], m[2], decodeURIComponent(m[3]));
      if (!file || !fs.existsSync(file)) {
        res.writeHead(404).end("not found");
        return;
      }
      const size = fs.statSync(file).size;
      console.log(`[model server] ${req.method} ${m![3]} ${(size / 1048576).toFixed(1)} MB`);
      servedBytes += size;
      res.writeHead(200, { "content-length": size, "content-type": "application/octet-stream" });
      if (req.method === "HEAD") res.end();
      else fs.createReadStream(file).pipe(res);
    },
  );
  return new Promise((resolve) => modelServer!.listen(MODEL_PORT, "127.0.0.1", resolve));
}

test.use({ ignoreHTTPSErrors: true }); // the local model server uses a throwaway self-signed certificate

/** Sends the app's huggingface.co requests to the local model server (the browser streams the body itself). */
async function useLocalModels(page: Page) {
  await page.route("https://huggingface.co/**", (route) => {
    const url = new URL(route.request().url());
    return route.continue({ url: `https://127.0.0.1:${MODEL_PORT}${url.pathname}` });
  });
}

async function importHindi(page: Page) {
  await page.goto("/");
  await page.getByTestId("video-input").first().setInputFiles(HINDI);
  await expect(page).toHaveURL(/\/editor\/\?id=/, { timeout: 15_000 });
  await expect(page.getByTestId("generate-captions")).toBeVisible();
}

/** Waits for the transcript, failing immediately (with the app's message) if the app reports an error. */
async function waitForTranscript(page: Page) {
  const outcome = page.getByTestId("transcript").or(page.getByTestId("transcribe-error"));
  await expect(outcome).toBeVisible({ timeout: 14 * 60_000 });
  const error = page.getByTestId("transcribe-error");
  if (await error.isVisible()) throw new Error(`The app reported: ${await error.textContent()}`);
}

type W = { text: string; start: number; end: number };
const readWords = (page: Page) =>
  page.getByTestId("word").evaluateAll((els) =>
    els.map((e) => ({ text: e.textContent ?? "", start: Number(e.getAttribute("data-start")), end: Number(e.getAttribute("data-end")) })),
  ) as Promise<W[]>;

function expectSaneTimings(words: W[]) {
  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    expect(w.end, `"${w.text}" ends after it starts`).toBeGreaterThan(w.start);
    expect(w.start).toBeGreaterThanOrEqual(0);
    expect(w.end).toBeLessThanOrEqual(DURATION + 0.3);
    if (i > 0) expect(w.start, `"${w.text}" is in order`).toBeGreaterThanOrEqual(words[i - 1].start);
  }
  // Both sentences are found, at the right times: nothing in the silence gap is required,
  // but words of the second sentence must not be placed in the first one, or vice versa.
  const first = words.filter((w) => w.end <= SECOND_SENTENCE_START - 0.3);
  const second = words.filter((w) => w.start >= SECOND_SENTENCE_START - 0.6);
  expect(first.length, "words in sentence 1").toBeGreaterThanOrEqual(8);
  expect(second.length, "words in sentence 2").toBeGreaterThanOrEqual(5);
}

test.describe("captions: failure paths are reported, never faked", () => {
  test("model download failure shows a real error and no transcript", async ({ page }) => {
    test.setTimeout(120_000);
    await page.route("https://huggingface.co/**", (r) => r.abort("internetdisconnected"));
    await importHindi(page);
    await expect(page.getByTestId("model-status")).toContainText("249 MB");
    await page.getByRole("button", { name: "हिन्दी" }).click();
    await page.getByTestId("generate-captions").click();
    await expect(page.getByTestId("transcribe-error")).toContainText("Couldn't download the speech model", { timeout: 60_000 });
    await expect(page.getByTestId("transcript")).toHaveCount(0);
    await expect(page.getByTestId("generate-captions")).toHaveText("Try again");
  });

  test("a silent video is reported as having no speech", async ({ page }) => {
    await page.route("https://huggingface.co/**", (r) => r.abort("internetdisconnected"));
    await page.goto("/");
    // silent-2s.mp4 has an AAC track of digital silence: the engine must stop before loading any model.
    await page.getByTestId("video-input").first().setInputFiles(path.join(FIX, "silent-2s.mp4"));
    await expect(page).toHaveURL(/\/editor\/\?id=/, { timeout: 15_000 });
    await page.getByTestId("generate-captions").click();
    await expect(page.getByTestId("transcribe-error")).toBeVisible({ timeout: 60_000 });
    await expect(page.getByTestId("transcribe-error")).toContainText("silent");
    await expect(page.getByTestId("transcript")).toHaveCount(0);
  });
});

test.describe("captions: real Hindi speech with the real model", () => {
  test.skip(!MODEL_DIR, "Set CS_MODEL_DIR to a local copy of the Whisper model to run these.");
  test.setTimeout(15 * 60_000);
  test.beforeAll(startModelServer);
  test.afterAll(() => new Promise<void>((r) => (modelServer ? modelServer.close(() => r()) : r())));

  test("Hindi in Devanagari, with word timings, saved with the project", async ({ page }) => {
    page.on("console", (m) => m.type() === "error" && console.log("[browser]", m.text()));
    await useLocalModels(page);
    await importHindi(page);
    await page.getByRole("button", { name: "हिन्दी" }).click();
    const t0 = Date.now();
    await page.getByTestId("generate-captions").click();
    await expect(page.getByTestId("transcribe-progress")).toBeVisible();
    await waitForTranscript(page);
    const secs = (Date.now() - t0) / 1000;

    const words = await readWords(page);
    console.log(`Hindi: ${words.length} words in ${secs.toFixed(0)} s (${(servedBytes / 1048576).toFixed(0)} MB model)`);
    console.log(words.map((w) => `${w.text}[${w.start.toFixed(2)}-${w.end.toFixed(2)}]`).join(" "));
    expect(servedBytes, "the model came from the local server").toBeGreaterThan(200 * 1048576);
    expect(words.length).toBeGreaterThanOrEqual(14);
    const text = words.map((w) => w.text).join(" ");
    expect(text).toMatch(/[ऀ-ॿ]/);
    expect(text, "no Latin letters in Devanagari mode").not.toMatch(/[A-Za-z]{2,}/);
    // Spot-check content: words that the model must get from this audio.
    expect(text).toMatch(/सरकार|सर्कार/);
    expect(text).toMatch(/प्ला.?ट/);
    expectSaneTimings(words);

    // Tap a word: the video seeks to it.
    const target = page.getByTestId("word").nth(words.length - 3);
    await target.click();
    const t = await page.getByTestId("editor-video").evaluate((v: HTMLVideoElement) => v.currentTime);
    expect(t).toBeCloseTo(words[words.length - 3].start, 1);

    // Switch to Roman (Hinglish style) and back, then reload: the transcript is stored.
    await page.getByRole("button", { name: "Roman" }).click();
    await expect(page.getByTestId("word").first()).toHaveText(/^[\x20-\x7E]+$/);
    await page.reload();
    await expect(page.getByTestId("transcript")).toBeVisible();
    expect((await readWords(page)).length).toBe(words.length);
    await expect(page.getByRole("button", { name: "Roman" })).toHaveAttribute("aria-pressed", "true");
  });

  test("Hinglish mode writes everything in Roman script", async ({ page }) => {
    await useLocalModels(page);
    await importHindi(page);
    await page.getByRole("button", { name: "Hinglish" }).click();
    await page.getByTestId("generate-captions").click();
    await waitForTranscript(page);
    const words = await readWords(page);
    console.log("Hinglish:", words.map((w) => w.text).join(" "));
    for (const w of words) expect(w.text, w.text).not.toMatch(/[ऀ-ॿ]/);
    expect(words.map((w) => w.text.toLowerCase()).join(" ")).toMatch(/sarkar|sarkaar/);
    expectSaneTimings(words);
  });

  test("an extra Hinglish clip can be checked by hand", async ({ page }) => {
    // Optional: CS_HINGLISH_CLIP=/path/to/clip.mp4 prints what the app writes for it.
    const clip = process.env.CS_HINGLISH_CLIP;
    test.skip(!clip || !MODEL_DIR, "Set CS_HINGLISH_CLIP and CS_MODEL_DIR to run.");
    await useLocalModels(page);
    await page.goto("/");
    await page.getByTestId("video-input").first().setInputFiles(clip!);
    await expect(page).toHaveURL(/\/editor\/\?id=/, { timeout: 15_000 });
    await page.getByRole("button", { name: "Hinglish" }).click();
    await page.getByTestId("generate-captions").click();
    await waitForTranscript(page);
    const words = await readWords(page);
    console.log("Clip:", words.map((w) => `${w.text}[${w.start.toFixed(1)}]`).join(" "));
    expect(words.length).toBeGreaterThan(0);
  });
});
