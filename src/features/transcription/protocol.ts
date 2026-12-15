import type { CaptionLanguage, Word } from "./types";

export type ToWorker = {
  type: "transcribe";
  audio: Float32Array; // 16 kHz mono
  language: CaptionLanguage;
  modelRepo: string;
};

export type FromWorker =
  | { type: "model-progress"; file: string; loaded: number; total: number }
  | { type: "model-ready"; ms: number }
  | { type: "window-start"; index: number; total: number }
  | { type: "window-done"; index: number; total: number; words: Word[]; attempts: number }
  | { type: "done"; ms: number; skippedSilent: number }
  | { type: "error"; error: { name: string; message: string } };
