import type { CaptionLanguage } from "./types";

export interface ModelInfo {
  key: string;
  repo: string;
  label: string;
  downloadMB: number;
  languages: CaptionLanguage[];
}

/**
 * Only models that passed our real-speech benchmark (docs/TRANSCRIPTION.md) for a
 * language are offered for it: tiny/base produced English or Urdu-script output for
 * Hindi speech, so they are English-only here.
 */
export const MODELS: ModelInfo[] = [
  {
    key: "small",
    repo: "onnx-community/whisper-small_timestamped",
    label: "Accurate",
    downloadMB: 249,
    languages: ["hi", "hinglish", "en"],
  },
  {
    key: "base",
    repo: "onnx-community/whisper-base_timestamped",
    label: "Fast",
    downloadMB: 77,
    languages: ["en"],
  },
];

export const DTYPE = { encoder_model: "q8", decoder_model_merged: "q8" } as const;

export function modelsFor(lang: CaptionLanguage): ModelInfo[] {
  return MODELS.filter((m) => m.languages.includes(lang));
}

export function modelByKey(key: string): ModelInfo {
  const m = MODELS.find((x) => x.key === key);
  if (!m) throw new Error(`Unknown model ${key}`);
  return m;
}

/** Whisper's language name for each caption language. Hinglish is decoded as Hindi, then romanized. */
export function whisperLanguage(lang: CaptionLanguage): "hindi" | "english" {
  return lang === "en" ? "english" : "hindi";
}
