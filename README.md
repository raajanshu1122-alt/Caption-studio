# Caption Studio

A mobile-first auto-caption studio for Hindi, English and Hinglish videos. It is a Progressive Web App for Android Chrome. Everything runs in the browser: no paid APIs, no backend, and your videos stay on the device.

> **Status: Milestone 3 of 9.**
> * **Milestone 1:** the app installs on Android and works offline.
> * **Milestone 2:** you can pick a video from the gallery. It is checked, copied into the app's private storage, and saved as a project you can play, rename, delete, and relink if the video goes missing.
> * **Milestone 3:** captions are generated **on the phone** with Whisper, for Hindi (Devanagari), Hinglish (Roman) or English, with a timestamp for every word. Tap a word to jump to it in the video. The transcript is saved with the project. The model is a one-time download of about 249 MB, then works offline.
>   * Accuracy is limited. English is good, but Hindi and Hinglish need manual fixes. See measured results in [`docs/TRANSCRIPTION.md`](docs/TRANSCRIPTION.md).
>
> Word editing, templates and export arrive in later milestones. The app says so in its UI instead of showing fake buttons. See [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md).

| Home | Captions setup | Captions (Hinglish) | Projects | Device |
|---|---|---|---|---|
| <img src="docs/screenshots/home.png" width="160"> | <img src="docs/screenshots/captions-setup.png" width="160"> | <img src="docs/screenshots/captions.png" width="160"> | <img src="docs/screenshots/projects.png" width="160"> | <img src="docs/screenshots/device.png" width="160"> |

## Requirements

* Node.js 20.9+ (tested with 22)
* For e2e tests: Chromium via Playwright (`npx playwright install chromium` if it is not already installed)

## Commands

```bash
npm install
npm run dev          # dev server at http://localhost:3000 (service worker NOT registered in dev)
npm run build        # static export to out/, then generates out/sw.js (precache manifest)
npm start            # serves out/ at http://127.0.0.1:3000 with production headers
npm run start:lan    # same, listening on 0.0.0.0 so a phone on your Wi-Fi can reach it

npm run lint
npm run typecheck
npm test             # unit tests (Vitest)
npm run test:e2e     # Playwright on Pixel 7 emulation (needs a prior `npm run build`)
npm run verify       # all of the above, in order
npm run icons        # regenerate PWA icons from scripts/icon.svg
```

## Testing the PWA

### Automated tests (`npm run verify`)

The e2e suite runs against the **production build**, in Chromium emulating a Pixel 7:

* **Manifest.** Linked from the page, correct content type, Chrome's parsed copy meets the install criteria, and every icon exists with the declared pixel size.
* **Service worker.** It precaches every route, the home page hard-reloads while offline, the installed `start_url` opens offline, other routes and client-side navigation work offline, and unknown URLs show the cached 404 page.
* **Updates.** A changed `sw.js` shows "A new version is ready". The page reloads only after the user taps Reload, and old caches are deleted.
* **Mobile layout.** Dark theme, no horizontal overflow at 412 px, nav targets at least 44 px, nothing hidden behind the bottom nav, and no console errors.
* **Install button.** It calls the native prompt when Chrome offers one, and shows manual instructions when it does not.
* **Video import** (real files in `tests/fixtures/`):
  * the picker is `accept="video/*"` with no `capture`, so Android shows videos, not images or the camera
  * WebM and H.264 MP4 import, are stored in OPFS, survive a reload, and actually play
  * an image is rejected with a clear message
  * import works offline
  * rename and delete work, and delete also removes the stored file
  * a missing video is detected and can be relinked
* **Transcription** (`tests/e2e/transcription.spec.ts`):
  * a failed model download shows a real error, and no transcript is saved
  * a silent video is reported as "no speech" without downloading the model
  * with the real model (set `CS_MODEL_DIR`, see [`docs/TRANSCRIPTION.md`](docs/TRANSCRIPTION.md)), on real Hindi speech from FLEURS:
    * both sentences are found, with words in order at the right times
    * Devanagari and Hinglish (Roman) output are correct
    * tapping a word seeks the video
    * the transcript survives a reload

### On a real Android phone (required for the actual install prompt)

Headless browsers cannot show Chrome's install UI, so check this by hand once per milestone.

**Option A: deploy (recommended).** Push to GitHub and connect the repo to **Cloudflare Pages** (free). Use build command `npm run build` and output directory `out`. `public/_headers` is applied automatically, and it also enables cross-origin isolation, which later milestones need for multi-threaded AI. Open the `https://…pages.dev` URL in Chrome on the phone.

**Option B: local network with USB port forwarding.** Service workers need HTTPS or `localhost`, so a plain `http://192.168.x.x` URL will **not** be installable. Instead:

1. Run `npm run build && npm start` on your computer.
2. Enable USB debugging on the phone and connect it by USB.
3. In desktop Chrome, open `chrome://inspect/#devices` → **Port forwarding** → map `3000` to `localhost:3000`.
4. On the phone, open `http://localhost:3000` in Chrome.

**What to check**

1. The Install card shows an **Install app** button (or Chrome shows its own install banner). Tap it: the app appears in the launcher with the purple icon.
2. Open it from the launcher. It runs full screen with a dark status bar and no URL bar.
3. Turn on airplane mode, force-close the app, and reopen it. It loads, and an "Offline" badge appears.
4. Open the **Device** tab and note the reported tier, H.264 support and memory. Please share these. They drive later decisions (export resolution, speech model).
5. On desktop Chrome, `chrome://inspect` → inspect the phone tab → **Application** panel shows the Manifest with no errors, and the service worker as *activated and running*.

## Project structure

```
docs/            ARCHITECTURE.md (design + milestones), TRANSCRIPTION.md (engine + measured accuracy), screenshots
public/          icons/ (generated), _headers (static-host headers)
scripts/         build-sw.mjs + sw.template.js (service worker), generate-icons.mjs, serve.mjs,
                 copy-ort.mjs (self-hosts the ONNX Runtime WASM files in public/ort at build time)
src/app/         routes: / , /projects/, /editor/?id=…, /templates/, /settings/, manifest.ts
src/components/  layout/ (bottom nav, header), pwa/ (SW manager, install, offline badge), home/
src/lib/         device/capabilities.ts (capability probes + device tiering), pwa/install-store.ts
src/features/    per-milestone product modules; projects/ = Dexie DB, OPFS video storage, import, relink
                 transcription/ = audio extraction, resampler, windows, Whisper worker, quality guard,
                 Hinglish transliteration, word timing (see docs/TRANSCRIPTION.md)
src/components/projects/       picker + import sheet, project list, editor screen
src/components/transcription/  captions panel (language, progress, transcript)
tests/e2e/       Playwright specs; tests/fixtures/ = small real test videos
```

## Notes

* This project uses **Next.js 16**. `AGENTS.md` (generated by Next) points to the version-matched docs in `node_modules/next/dist/docs/`.
* Static export means no server features: no Server Actions, no API routes, and no `cacheComponents`. That is by design, so the app can be hosted for free.
