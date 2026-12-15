/// <reference lib="webworker" />
/**
 * Runs Whisper (Transformers.js + ONNX Runtime WASM) off the main thread.
 * Audio arrives already 16 kHz mono; this worker plans ≤30 s windows at quiet points,
 * decodes each with a token cap and temperature fallback, and streams words back.
 */
import { env, pipeline, type AutomaticSpeechRecognitionPipeline } from "@huggingface/transformers";
import { frameRms, nextWindow, normalizeLoudness, resumePoint, SAMPLE_RATE } from "./segmenter";
import { checkWindow, FALLBACK_TEMPERATURES, tokenCap } from "./quality";
import { chunksToWords } from "./words";
import { DTYPE, whisperLanguage } from "./models";
import type { FromWorker, ToWorker } from "./protocol";
import type { RawChunk } from "./types";

declare const self: DedicatedWorkerGlobalScope;

env.allowLocalModels = false;
env.useBrowserCache = true;
// Self-hosted runtime (copied to public/ort by scripts/copy-ort.mjs): no third-party CDN, works offline.
const onnx = env.backends.onnx as { wasm?: { wasmPaths?: unknown; numThreads?: number } };
if (onnx.wasm) {
  onnx.wasm.wasmPaths = { mjs: "/ort/ort-wasm-simd-threaded.mjs", wasm: "/ort/ort-wasm-simd-threaded.wasm" };
  onnx.wasm.numThreads = self.crossOriginIsolated ? Math.max(1, Math.min(4, (navigator.hardwareConcurrency || 2) - 1)) : 1;
}

const post = (m: FromWorker, transfer: Transferable[] = []) => self.postMessage(m, transfer);

let loaded: { repo: string; asr: AutomaticSpeechRecognitionPipeline } | null = null;

async function getPipeline(repo: string) {
  if (loaded?.repo === repo) return loaded.asr;
  const t0 = performance.now();
  const asr = (await pipeline("automatic-speech-recognition", repo, {
    device: "wasm",
    dtype: DTYPE,
    progress_callback: (p: { status: string; file?: string; loaded?: number; total?: number }) => {
      if (p.status === "progress" && p.file) post({ type: "model-progress", file: p.file, loaded: p.loaded ?? 0, total: p.total ?? 0 });
    },
  })) as AutomaticSpeechRecognitionPipeline;
  loaded = { repo, asr };
  post({ type: "model-ready", ms: Math.round(performance.now() - t0) });
  return asr;
}

self.onmessage = async (e: MessageEvent<ToWorker>) => {
  const msg = e.data;
  if (msg.type !== "transcribe") return;
  try {
    const t0 = performance.now();
    const asr = await getPipeline(msg.modelRepo);
    const samples = msg.audio;
    const rms = frameRms(samples);
    let skipped = 0;
    let index = 0;
    let pos = 0;
    while (pos < samples.length) {
      const w = nextWindow(samples, rms, pos);
      // Progress total = windows done + an estimate for what is left (it can grow if we seek).
      const total = index + Math.max(1, Math.ceil((samples.length - w.start) / SAMPLE_RATE / 27));
      if (w.silent) {
        skipped++;
        post({ type: "window-done", index, total, words: [], attempts: 0 });
        index++;
        pos = w.end;
        continue;
      }
      post({ type: "window-start", index, total });
      const { audio } = normalizeLoudness(samples.subarray(w.start, w.end));
      const dur = audio.length / SAMPLE_RATE;
      const cap = tokenCap(dur, msg.language);
      let chunks: RawChunk[] = [];
      let attempts = 0;
      for (const temperature of FALLBACK_TEMPERATURES) {
        attempts++;
        const opts: Record<string, unknown> = {
          return_timestamps: "word",
          task: "transcribe",
          language: whisperLanguage(msg.language),
          max_new_tokens: cap,
        };
        if (temperature > 0) Object.assign(opts, { do_sample: true, temperature });
        const out = (await asr(audio, opts)) as { text: string; chunks?: RawChunk[] };
        chunks = out.chunks ?? [];
        const tokens = asr.tokenizer.encode(out.text, { add_special_tokens: false }).length;
        if (!(await checkWindow(out.text, tokens, cap)).retry) break;
      }
      const words = chunksToWords(chunks, w.start / SAMPLE_RATE, dur);
      const resume = resumePoint(rms, w, words.length ? words[words.length - 1].end : null);
      post({ type: "window-done", index, total, words, attempts });
      index++;
      pos = resume ?? w.end;
    }
    post({ type: "done", ms: Math.round(performance.now() - t0), skippedSilent: skipped });
  } catch (err) {
    const error = err instanceof Error ? { name: err.name, message: err.message } : { name: "Error", message: String(err) };
    post({ type: "error", error });
  }
};
