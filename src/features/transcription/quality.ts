/**
 * Detects Whisper's failure modes so a window can be re-decoded (temperature fallback,
 * as in OpenAI's reference implementation), and bounds decoding cost.
 */
import type { CaptionLanguage } from "./types";

/** Temperatures tried in order: greedy first, then increasingly random sampling. */
export const FALLBACK_TEMPERATURES = [0, 0.2, 0.4, 0.6] as const;

/**
 * Max tokens to generate for a window. Measured on real speech (FLEURS Hindi,
 * MUCS Hinglish): Hindi peaks at ~16 tokens/s, English ~4; caps leave ~25% headroom.
 */
export function tokenCap(durationSec: number, lang: CaptionLanguage): number {
  const perSec = lang === "en" ? 8 : 20;
  return Math.min(440, Math.ceil(durationSec * perSec) + 16);
}

/** UTF-8 bytes ÷ gzip bytes. High values mean repetitive text (a decoding loop). */
export async function compressionRatio(text: string): Promise<number> {
  const bytes = new TextEncoder().encode(text);
  if (bytes.length === 0) return 0;
  const stream = new Blob([bytes]).stream().pipeThrough(new CompressionStream("gzip"));
  const gz = await new Response(stream).arrayBuffer();
  // gzip adds ~18 bytes of header/footer; remove it so short texts aren't under-rated.
  return bytes.length / Math.max(1, gz.byteLength - 18);
}

/** A "word" absurdly long, or a short unit repeated many times in a row (दादादादा…). */
export function hasCharLoop(text: string): boolean {
  if (text.split(/\s+/).some((w) => Array.from(w).length > 40)) return true;
  return /(.{1,6}?)\1{7,}/u.test(text.replace(/\s+/g, ""));
}

// Calibrated: correct Hindi text reaches ~2.56 (Devanagari is 3 bytes/char), loops measured 10–34.
export const COMPRESSION_RATIO_LIMIT = 3.0;

export interface WindowCheck {
  retry: boolean;
  reason?: "loop" | "repetitive" | "token-cap";
}

export async function checkWindow(text: string, tokens: number, cap: number): Promise<WindowCheck> {
  if (hasCharLoop(text)) return { retry: true, reason: "loop" };
  if (tokens >= cap - 2) return { retry: true, reason: "token-cap" };
  // Compression ratio is only meaningful for longer texts.
  if (text.length > 60 && (await compressionRatio(text)) > COMPRESSION_RATIO_LIMIT) {
    return { retry: true, reason: "repetitive" };
  }
  return { retry: false };
}
