"use client";

import { extractSpeechAudio } from "./audio-extract";
import { classifyEngineError, TranscriptionError } from "./errors";
import { modelByKey } from "./models";
import { transliterateWord } from "./transliterate";
import { groupIntoSegments, removeRepetitions } from "./words";
import { isSilent } from "./segmenter";
import type { FromWorker, ToWorker } from "./protocol";
import type { CaptionLanguage, Transcript, Word } from "./types";

export type TranscribeProgress =
  | { stage: "audio"; fraction: number }
  | { stage: "model"; loadedBytes: number; totalBytes: number }
  | { stage: "transcribing"; windowIndex: number; windowCount: number; partialWords: Word[] };

export interface TranscribeOptions {
  language: CaptionLanguage;
  modelKey: string;
  signal?: AbortSignal;
  onProgress?: (p: TranscribeProgress) => void;
}

/** Applies the language's display script; keeps the Devanagari original for switching back. */
export function applyScript(words: Word[], script: "devanagari" | "latin"): Word[] {
  return words.map((w) => {
    const source = w.source ?? (/[ऀ-ॿ]/.test(w.text) ? w.text : undefined);
    if (script === "latin" && source) return { ...w, source, text: transliterateWord(source) };
    if (script === "devanagari" && source) return { ...w, source, text: source };
    return w;
  });
}

/**
 * Full pipeline: audio extraction (main thread, streaming) → Whisper in a Web Worker →
 * repetition cleanup → script (Hinglish = romanized) → caption segments.
 * Throws TranscriptionError; never resolves with an empty "success".
 */
export async function transcribeVideo(file: Blob, opts: TranscribeOptions): Promise<Transcript> {
  const { language, signal, onProgress } = opts;
  const model = modelByKey(opts.modelKey);
  if (!model.languages.includes(language)) {
    throw new TranscriptionError("engine", `The ${model.label} model doesn't support this language.`);
  }

  const audio = await extractSpeechAudio(file, { signal, onProgress: (fraction) => onProgress?.({ stage: "audio", fraction }) });
  if (signal?.aborted) throw new TranscriptionError("cancelled", "Cancelled.");
  if (audio.length < 16_000 * 0.3) throw new TranscriptionError("no-speech", "The video is too short to transcribe.");
  // Don't download a 250 MB model to transcribe silence.
  if (isSilent(audio)) {
    throw new TranscriptionError("no-speech", "This video's sound is silent, so there is nothing to caption.");
  }

  const worker = new Worker(new URL("./whisper.worker.ts", import.meta.url), { type: "module" });
  const files = new Map<string, { loaded: number; total: number }>();
  const words: Word[] = [];

  try {
    await new Promise<void>((resolve, reject) => {
      const onAbort = () => reject(new TranscriptionError("cancelled", "Cancelled."));
      signal?.addEventListener("abort", onAbort, { once: true });
      worker.onerror = (ev) => reject(classifyEngineError(new Error(ev.message || "Worker crashed")));
      worker.onmessage = (ev: MessageEvent<FromWorker>) => {
        const m = ev.data;
        switch (m.type) {
          case "model-progress": {
            files.set(m.file, { loaded: m.loaded, total: m.total });
            let loaded = 0;
            let total = 0;
            files.forEach((f) => {
              loaded += f.loaded;
              total += f.total;
            });
            onProgress?.({ stage: "model", loadedBytes: loaded, totalBytes: total });
            break;
          }
          case "window-start":
            onProgress?.({ stage: "transcribing", windowIndex: m.index, windowCount: m.total, partialWords: [...words] });
            break;
          case "window-done":
            words.push(...m.words);
            onProgress?.({ stage: "transcribing", windowIndex: m.index + 1, windowCount: m.total, partialWords: [...words] });
            break;
          case "done":
            resolve();
            break;
          case "error":
            reject(classifyEngineError(Object.assign(new Error(m.error.message), { name: m.error.name })));
            break;
        }
      };
      const msg: ToWorker = { type: "transcribe", audio, language, modelRepo: model.repo };
      worker.postMessage(msg, [audio.buffer]);
    });
  } finally {
    worker.terminate(); // frees the model's memory; it reloads from the browser cache next time
  }

  const cleaned = removeRepetitions(words).words;
  if (cleaned.length === 0) {
    throw new TranscriptionError("no-speech", "No speech was found in this video. Is the sound muted or only music?");
  }
  const script = language === "hinglish" ? "latin" : language === "hi" ? "devanagari" : "latin";
  const scripted = applyScript(cleaned, script);
  return {
    language,
    script,
    model: model.repo,
    createdAt: Date.now(),
    segments: groupIntoSegments(scripted),
  };
}

/** True if this model's files are already in the browser cache (no download needed). */
export async function isModelCached(modelKey: string): Promise<boolean> {
  try {
    const repo = modelByKey(modelKey).repo;
    const cache = await caches.open("transformers-cache");
    const keys = await cache.keys();
    return keys.some((k) => k.url.includes(repo) && k.url.includes("decoder_model_merged"));
  } catch {
    return false;
  }
}
