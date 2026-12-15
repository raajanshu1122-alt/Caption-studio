# Caption Studio: technical architecture

Status: **Milestones 1 (PWA shell), 2 (video import and projects) and 3 (on-device transcription) implemented.** Everything below "Planned" is design, not code.
Last updated: 2026-12-15.

## 1. Goals and constraints

| Constraint | Consequence for the design |
|---|---|
| Android Chrome is the primary target | Touch-first UI, bottom navigation, 44px+ touch targets, vertical (9:16) editing by default, careful memory use. |
| Zero cost | No backend is required. Everything (AI inference, rendering, storage) runs in the browser. The app is a static site that can be hosted for free. |
| Real product, no fake UI | A feature is shown only when it works. Unfinished features say which milestone they arrive in; they never pretend. |
| Installable PWA | Web App Manifest, a service worker that precaches the app shell, and offline start. |
| Low-memory devices | Detect capabilities before heavy work, choose model size and export resolution by device tier, stream frames rather than loading whole videos into memory. |

## 2. High-level architecture

```
┌──────────────────────────── Browser (Android Chrome) ───────────────────────────┐
│                                                                                 │
│  UI (Next.js App Router, React, Tailwind)  ── static export, client components  │
│     │                                                                           │
│     ├── features/projects      Project library, import, relink missing video    │
│     ├── features/transcription ─┐                                               │
│     │                           └─► Web Worker: Transformers.js + ONNX Runtime  │
│     │                                (Whisper, WebGPU → WASM fallback)           │
│     ├── features/captions      Transcript model + word editor + timing tools    │
│     ├── features/templates     41 template configs (data) + style resolver      │
│     ├── features/animation     20+ animation functions f(progress) → transform   │
│     ├── features/render        Caption renderer (Canvas 2D), pure f(time)       │
│     └── features/export        SRT/VTT writers; MP4 pipeline in a Web Worker    │
│                                  (demux → VideoDecoder → draw → VideoEncoder → mux) │
│                                                                                 │
│  Storage: IndexedDB (Dexie) for metadata · OPFS for video bytes                 │
│  Service worker: app-shell precache, offline start, update prompt               │
│  Cache Storage: AI model files (managed by Transformers.js)                     │
└─────────────────────────────────────────────────────────────────────────────────┘
          │ optional, off by default, user-configured URL
          ▼
   Optional cloud module: self-hosted WhisperX endpoint (see §8)
```

### Why a static export of Next.js

* `output: 'export'` produces plain HTML/JS/CSS in `out/`. It can be hosted free on Cloudflare Pages, Netlify, GitHub Pages, or any static server.
* All heavy work happens on the client, so a server would add cost and no benefit.
* Side effects: no Server Actions, no route handlers that take a request, no `next/image` optimisation, and `cacheComponents`/`partialPrefetching` disabled (Next 16 does not support them with static export).
* Dynamic routes such as `/editor/[id]` are not possible without `generateStaticParams`, so the editor uses a static route with a query string (`/editor/?id=…`), read on the client.

### Recommended host: Cloudflare Pages (free)

Later milestones use multi-threaded WebAssembly (ONNX Runtime, optionally FFmpeg.wasm). That needs `SharedArrayBuffer`, which needs **cross-origin isolation** (`Cross-Origin-Opener-Policy: same-origin` and `Cross-Origin-Embedder-Policy: credentialless`). Cloudflare Pages and Netlify apply custom headers from `public/_headers`. GitHub Pages cannot set headers, so there the app runs single-threaded (slower, but it still works). The app detects `crossOriginIsolated` at runtime and adapts.

## 3. Technology choices

| Area | Choice | Reason |
|---|---|---|
| Framework | Next.js 16 (App Router, static export), React 19, TypeScript | Required stack. |
| Styling | Tailwind CSS v4 | Required stack. Dark theme defined with CSS variables in `globals.css`. |
| PWA | `app/manifest.ts` + a service worker **generated at build time** (`scripts/build-sw.mjs`) | No plugin dependency (most Next PWA plugins lag behind Next majors). The generator lists every file in `out/` with a content hash, so the shell works offline and updates atomically. |
| Metadata storage | IndexedDB via Dexie.js (Milestone 2) | Required stack. Typed and transactional, with schema migrations. |
| Video bytes | Origin Private File System (OPFS), with a Blob-in-IndexedDB fallback | Chrome on Android has no `showOpenFilePicker`, so a persistent file handle is not possible. Copying the file into OPFS is the only reliable way to reopen a project. Before copying, check `navigator.storage.estimate()`. If space is short, keep a reference only (name, size, lastModified, hash of the first MiB) and offer a "relink video" flow. |
| Speech-to-text | Transformers.js v3 (ONNX Runtime Web) running Whisper ONNX models in a Web Worker | Free and local. Gives word-level timestamps (`return_timestamps: 'word'`, cross-attention DTW). Uses WebGPU where available, otherwise WASM. |
| Caption rendering | Custom Canvas 2D renderer, a pure function of time | The same code draws the live preview and the export frames, so the export matches the preview. |
| Encoding | WebCodecs (`VideoEncoder` H.264) + an MP4 muxer, with audio packets copied as-is | Hardware encoding on most Android phones. Copying audio keeps A/V sync exact and avoids loss from re-encoding. Library candidates: Mediabunny (demux + mux), or mp4box.js + mp4-muxer. The choice is made in Milestone 7 after testing on a device. |
| Export fallback | FFmpeg.wasm (lazy-loaded, about 30 MB) | Only when WebCodecs H.264 encode is unsupported. Clearly labelled slow. |
| Testing | Vitest (unit), Playwright + Chromium with Pixel emulation (e2e, PWA checks) | Runs headless in CI. |

### Remotion compatibility

Composition is modelled the way Remotion models it: a pure function `(frame, fps, props) → drawing`. The renderer does not depend on React or the DOM, so a Remotion `<Composition>` wrapper (for an optional server-side render farm) can call the same code later. Remotion itself is **not** a dependency. Its license requires a paid company license for some organisations, which conflicts with the zero-cost goal.

## 4. Data model (Milestone 2+)

```ts
interface Project {
  id: string;                 // uuid
  name: string;
  createdAt: number; updatedAt: number;
  video: VideoRef;
  transcript?: Transcript;
  templateId: TemplateId;
  style: StyleOverrides;      // user overrides on top of the template
  animation: AnimationConfig;
  output: { aspect: '9:16' | '16:9' | '1:1'; height: 720 | 1080; fit: 'cover' | 'contain' | 'blur' };
  schemaVersion: number;
}

interface VideoRef {
  storage: 'opfs' | 'idb-blob' | 'reference-only';
  opfsPath?: string;
  fileName: string; size: number; lastModified: number; mimeType: string;
  fingerprint: string;        // SHA-256 of first 1 MiB + size, used to verify a relinked file
  durationSec: number; width: number; height: number; rotation: 0 | 90 | 180 | 270;
}

interface Transcript {
  language: 'hi' | 'en' | 'hinglish';
  script: 'devanagari' | 'latin' | 'mixed';
  model: string;              // e.g. "onnx-community/whisper-base"
  segments: Segment[];
}
interface Segment { id: string; words: Word[] }
interface Word {
  id: string; text: string;
  start: number; end: number; // seconds, invariant: start < end, non-overlapping within a segment
  confidence?: number;
  edited?: boolean;
}
```

Dexie tables: `projects` (metadata and transcript), `thumbnails` (small JPEG blobs), `settings`. Video bytes live in OPFS under `videos/<projectId>`.

## 5. Transcription (Milestone 3, implemented)

Details and measured accuracy are in [`TRANSCRIPTION.md`](TRANSCRIPTION.md). In short:

1. **Audio.** mediabunny demuxes and WebCodecs decodes the audio a chunk at a time on the main thread. A streaming windowed-sinc resampler produces 16 kHz mono. If WebCodecs cannot decode the codec, it falls back to `decodeAudioData`.
2. **Worker.** `whisper.worker.ts` runs Transformers.js with `onnx-community/whisper-*_timestamped` (q8) on ONNX Runtime WASM, multi-threaded when cross-origin isolated. Self-hosted runtime files live in `/ort/` and are copied by `scripts/copy-ort.mjs`. Models are cached in Cache Storage after the first download.
   * Audio is cut into ≤ 29 s windows at quiet points. Each window is decoded with `return_timestamps: "word"`.
   * Each window has a hallucination guard: character loops, a token cap and the gzip ratio trigger a temperature fallback.
3. **Models.**
   * `whisper-small` (≈ 249 MB) is the only model that handles Hindi, so it is used for Hindi and Hinglish.
   * `whisper-base` (≈ 77 MB) is offered as a fast option for English only.
   * tiny and base output Urdu script or English on Hindi speech, as measured.
4. **Languages.**
   * Hindi: Devanagari.
   * Hinglish: decoded as Hindi, then transliterated to casual Roman.
   * Forcing `english` or auto-detect on Hinglish *translates* the speech, so neither is used.
   * Every word keeps its Devanagari source, so the script can be switched without transcribing again.
5. **Storage.** The transcript (segments → words with start/end seconds) is saved on the `Project` record in Dexie.
6. **Honesty rules.** A download failure, out-of-memory, worker crash, cancel or no speech each shows a specific error and saves nothing. E2E tests cover the failure paths, and real Hindi speech when the model is available locally.
7. **WebGPU is deferred.** The WebGPU build of ONNX Runtime has a 25.6 MiB wasm, which is over the 25 MiB per-file limit of free static hosts. `next.config.ts` aliases `onnxruntime-web/webgpu` to the WASM build.

**Known limitation:** accuracy on Hindi and especially Hinglish is far below English. Word editing (Milestone 4) is essential, and the optional cloud module exists for this reason.

## 6. Caption, template and animation engines (Milestones 5–6)

* **Layout.** Words are grouped into "pages" (on-screen lines) by a max-characters / max-words / max-duration rule set per template. Text is measured with `ctx.measureText` on a font that has already loaded (`document.fonts.load`).
* **Template = data.** A template is a `TemplateConfig` (font, size, case, colours, stroke, shadow, background box, highlight mode, line rules, position, default animation). Visual behaviour comes from a small set of composable render primitives: `fill`, `stroke`, `shadow`, `box`, `wordHighlightBox`, `karaokeFill`, `underlineMarker`, `glow`, `emojiAccent`, `activeWordScale`, `dimInactive`. The 41 templates are distinct combinations of these. Unit tests compare render output hashes so that no two templates draw the same thing.
* **Animation = function.** `(progress 0..1, unit: 'line' | 'word' | 'letter') → { opacity, scale, tx, ty, rotate, blur, clip }`, with easing. It is keyed to word timestamps: the active word's progress = `(t − word.start) / word.duration`.
* **Fonts.** Self-hosted, open-licence fonts with Devanagari coverage (Noto Sans Devanagari, Poppins, Hind, Mukta, Baloo 2, …), precached so captions render offline.

## 7. Export pipeline (Milestone 7)

1. **Capability gate.** `VideoEncoder.isConfigSupported` for `avc1` at 720p and 1080p, `deviceMemory`, and `hardwareConcurrency` decide the allowed resolutions. 1080p is offered only when it is supported and `navigator.deviceMemory` is 4 GB or more (or not reported). This logic already exists in `assessDevice()` in `src/lib/device/capabilities.ts`.
2. **Pipeline in a worker.** Demux → `VideoDecoder` → draw the frame onto an `OffscreenCanvas` (cover / contain / blurred background for the target aspect) → draw captions at the frame's timestamp → `VideoEncoder` → MP4 muxer. Audio packets are copied with their original timestamps.
3. **Memory safety.** Close every `VideoFrame` right away. Apply backpressure on `encodeQueueSize` and `decodeQueueSize`. Never hold more than a few frames. Write output chunks to OPFS rather than RAM where possible.
4. **Progress and errors.** Report frames done out of total, with ETA. Explain failures specifically: codec unsupported, out of storage, encoder error.
5. **Subtitles.** SRT and VTT are generated from the transcript. These are pure functions with unit tests.

## 8. Optional cloud module (Milestone 9, off by default)

* Interface: `TranscriptionProvider { transcribe(audio, opts, onProgress): Promise<Transcript> }`, with implementations `LocalWhisperProvider` (default) and `RemoteWhisperXProvider`.
* The remote provider calls a **user-supplied** endpoint, for example a WhisperX container the user runs on their own GPU or on a free-tier notebook. No endpoint ships with the app, and no data leaves the device unless the user configures one.
* Free cloud tiers have quotas, cold starts, and usage limits. The app does not promise unlimited processing and shows the provider's error if a limit is hit.

## 9. PWA design (Milestone 1, implemented)

| Piece | File |
|---|---|
| Manifest (name, icons incl. maskable, `display: standalone`, portrait, dark colours, `id`, shortcuts) | `src/app/manifest.ts` → `/manifest.webmanifest` |
| Icons (192, 512, maskable 512, Apple 180, favicon) generated from one SVG | `scripts/generate-icons.mjs` → `public/icons/` |
| Service worker generated after `next build` | `scripts/build-sw.mjs` → `out/sw.js` |
| Registration plus "update ready" prompt | `src/components/pwa/ServiceWorkerManager.tsx` |
| Install button (`beforeinstallprompt`), with a manual-install hint when no prompt is available | `src/components/pwa/InstallCard.tsx` |
| Online/offline indicator | `src/components/pwa/NetworkBadge.tsx` |
| Hosting headers (sw.js never cached, `/_next/static` immutable, COOP/COEP) | `public/_headers` |

**Service worker strategy**

* *Install:* precache every file of the build (HTML, RSC payloads, JS, CSS, fonts, icons) into `cs-shell-<buildHash>`.
* *Navigations:* served from the precache for this build (query string ignored, so `/?source=pwa` works). The app opens instantly even on a slow or flaky connection, and HTML always matches its JS chunks. Unknown routes go to the network, and when offline fall back to the cached 404 page.
* *Precached assets* (all of `/_next/static`, icons, manifest): cache first.
* *Other same-origin GETs:* stale-while-revalidate in a runtime cache. Files over 5 MB are never precached.
* *Cross-origin requests, Range requests, and non-GET requests* pass through untouched. AI models are cached by Transformers.js itself, and video is never fetched through the service worker.
* *Updates:* a new worker waits. The UI shows "Update ready", and the user decides when to reload, so an update never interrupts an export.

**Verification note.** Chrome's CDP call `Page.getInstallabilityErrors` returns `[]` even for a manifest with no icons in current headless Chromium (checked with negative controls). So the e2e suite checks the manifest *as Chrome parsed it* against Chrome's documented install criteria. Final confirmation of the install prompt must be done on a real Android phone (see README).

The service worker is registered only in production builds. In `next dev` it is not, which avoids stale-cache confusion while developing.

## 10. Folder structure

```
caption-studio/
├── docs/                    Architecture, testing, milestones
├── public/
│   ├── icons/               Generated PWA icons
│   └── _headers             Static-host headers (Cloudflare Pages / Netlify)
├── scripts/
│   ├── generate-icons.mjs   SVG → PNG icons (sharp)
│   ├── build-sw.mjs         Generates out/sw.js with a precache manifest
│   └── serve.mjs            Static server for testing the production build
├── src/
│   ├── app/                 Routes (App Router): /, /projects, /templates, /settings
│   ├── components/
│   │   ├── layout/          AppShell, BottomNav, header
│   │   ├── pwa/             SW manager, install card, network badge
│   │   └── home/            Home-screen sections
│   ├── lib/
│   │   ├── device/          Capability detection and device tiering
│   │   └── pwa/             Install-prompt store
│   └── features/            One folder per product module (projects, transcription,
│                            captions, templates, animation, render, export)
└── tests/e2e/               Playwright specs (Pixel 7 emulation)
```

## 11. Milestones

| # | Milestone | Done when |
|---|---|---|
| 1 | **PWA shell** (done) | Installable, works offline after the first visit, dark mobile home screen, device capability report, tests green. |
| 2 | **Projects and video import** (done) | Pick a video from the gallery, store it in OPFS, project library with reopen/rename/delete, missing-video relink, storage quota UI. |
| 3 | **Local transcription** (done) | Whisper in a worker, word timestamps, Hindi/English/Hinglish, progress, cancel, real error states, measured on real clips. |
| 4 | Transcript editor | Edit, split, and merge words; punctuation; timestamp nudging on a touch timeline; undo/redo. |
| 5 | Caption renderer and first 10 templates | Live canvas preview over video. Attention, Word by Word, Focus, Ripple, Marker, Green Pop, Simple, Podcast, Afterglow, Spotlight. |
| 6 | Animation engine | 20+ animations synchronised to word timestamps. Style panel (font, colours, outline, shadow, position). |
| 7 | Export | SRT/VTT; MP4 via WebCodecs at 720p/1080p in 9:16, 16:9 and 1:1, with progress, errors, and the FFmpeg.wasm fallback. |
| 8 | Template library to 41, plus performance | Remaining 31 templates, profiling on a low-end Android device. |
| 9 | Optional cloud transcription | Self-hosted WhisperX provider behind the provider interface. |

## 12. Milestone 2 implementation notes

* **Picker.** `<input type="file" accept="video/*">` with **no** `capture` attribute. On Android this opens the gallery / Photo Picker filtered to videos. `capture` would force the camera, and an `image/*` filter would show only photos. The e2e suite checks these attributes.
* **Import pipeline** (`src/features/projects/repo.ts`):
  1. Validate the type, size, and free storage.
  2. Run a real decode check, because some Android phones can't play HEVC.
  3. Ask for persistent storage.
  4. Stream the bytes to OPFS in chunks, then verify the stored size.
  5. Compute a SHA-256 fingerprint and capture a thumbnail.
  6. Save the project in one Dexie transaction.

  If a step fails, the stored video is deleted, so there are no half-saved projects.
* **Fallback.** If OPFS writes are unavailable, the video is stored as a Blob in IndexedDB (`videoBlobs` table).
* **Missing video.** A missing video is detected on open. The relink flow compares size and fingerprint, warns if the file differs, then re-stores it.
* **Bug found by e2e and fixed.** The decode probe read `videoWidth` after resetting the `<video>` element, so every video was rejected as "no picture". Dimensions are now captured before cleanup.
