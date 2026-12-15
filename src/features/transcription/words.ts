import type { RawChunk, Segment, Word } from "./types";

export type IdGen = () => string;
let counter = 0;
export const defaultIdGen: IdGen = () => `w${Date.now().toString(36)}${(counter++).toString(36)}`;

const MIN_WORD_SEC = 0.06;

/**
 * Converts the model's word chunks for one audio window into clean, absolute-time words:
 * merges sub-word pieces (" 1" + ".5"), drops empty pieces, fixes zero/negative durations,
 * keeps times monotonic and inside the window.
 */
/** See chunksToWords. */
const END_EPSILON_SEC = 0.04;

export function chunksToWords(chunks: RawChunk[], offsetSec: number, windowSec: number, id: IdGen = defaultIdGen): Word[] {
  const words: Word[] = [];
  for (const c of chunks) {
    const raw = c.text;
    // U+FFFD appears when Whisper stops in the middle of a multi-byte character: never show it.
    const text = raw.replace(/\uFFFD/g, "").trim();
    if (!text) continue;
    // Words that Whisper places at (or past) the very end of the window have no audio under
    // them: it is hallucinated text (often a replay of earlier words) squeezed into the end.
    if ((c.timestamp[0] ?? 0) >= windowSec - END_EPSILON_SEC) continue;
    let start = c.timestamp[0] ?? 0;
    let end = c.timestamp[1] ?? start + MIN_WORD_SEC;
    start = Math.min(Math.max(0, start), windowSec);
    end = Math.min(Math.max(start, end), windowSec);
    const prev = words[words.length - 1];
    const continues = prev && !/^\s/.test(raw) && !/^[ऀ-ॿ]/.test(text) === !/^[ऀ-ॿ]/.test(prev.text);
    if (prev && !/^\s/.test(raw) && continues) {
      prev.text += text;
      prev.end = Math.max(prev.end, offsetSec + end);
      continue;
    }
    words.push({ id: id(), text, start: offsetSec + start, end: offsetSec + end });
  }
  return fixTimings(words);
}

/** Enforces start < end, no overlaps, and a minimum visible duration where room allows. */
export function fixTimings(words: Word[]): Word[] {
  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    const prev = words[i - 1];
    if (prev && w.start < prev.end) w.start = prev.end;
    if (w.end < w.start + MIN_WORD_SEC) {
      const next = words[i + 1];
      const limit = next ? Math.max(next.start, w.start + MIN_WORD_SEC) : w.start + MIN_WORD_SEC;
      w.end = Math.min(w.start + MIN_WORD_SEC, limit);
    }
    w.start = round(w.start);
    w.end = round(w.end);
  }
  return words;
}

const round = (s: number) => Math.round(s * 1000) / 1000;
const norm = (t: string) => t.toLowerCase().replace(/[\p{P}]/gu, "");

/**
 * Whisper sometimes loops ("So, let's get started. So, let's get started. …").
 * Collapses any phrase of 1–8 words repeated 3+ times in a row down to one copy.
 */
export function removeRepetitions(words: Word[]): { words: Word[]; removed: number } {
  const out = [...words];
  let removed = 0;
  for (let n = 1; n <= 8; n++) {
    let i = 0;
    while (i + n * 3 <= out.length) {
      const phrase = out.slice(i, i + n).map((w) => norm(w.text)).join(" ");
      let reps = 1;
      while (
        i + n * (reps + 1) <= out.length &&
        out.slice(i + n * reps, i + n * (reps + 1)).map((w) => norm(w.text)).join(" ") === phrase
      ) {
        reps++;
      }
      if (reps >= 3 && phrase.trim()) {
        out.splice(i + n, n * (reps - 1));
        removed += n * (reps - 1);
      }
      i++;
    }
  }
  return { words: out, removed };
}

/** Groups words into caption segments: break at sentence ends, long pauses, or length limits. */
export function groupIntoSegments(words: Word[], id: IdGen = defaultIdGen, maxWords = 12, maxGapSec = 0.8): Segment[] {
  const segments: Segment[] = [];
  let cur: Word[] = [];
  const flush = () => {
    if (cur.length) segments.push({ id: id(), words: cur });
    cur = [];
  };
  for (const w of words) {
    const prev = cur[cur.length - 1];
    if (prev && (w.start - prev.end > maxGapSec || cur.length >= maxWords)) flush();
    cur.push(w);
    if (/[.?!।॥]$/.test(w.text)) flush();
  }
  flush();
  return segments;
}
