# Feature modules

One folder per product module. Each is added in its milestone (see `docs/ARCHITECTURE.md` §11).
These folders are intentionally empty until their milestone, so nothing here pretends to work.

| Folder | Milestone | Responsibility |
|---|---|---|
| `projects/` | 2 | Dexie schema, OPFS video storage, import, library, relink missing video |
| `transcription/` | 3 | Whisper Web Worker (Transformers.js), audio extraction, provider interface |
| `captions/` | 4 | Transcript model, word edit/split/merge, timing tools, undo/redo |
| `templates/` | 5, 8 | `TemplateConfig` data + render primitives, 41 templates |
| `animation/` | 6 | Animation functions keyed to word timestamps |
| `render/` | 5 | Pure Canvas 2D caption renderer shared by preview and export |
| `export/` | 7 | SRT/VTT writers, WebCodecs MP4 pipeline, FFmpeg.wasm fallback |
