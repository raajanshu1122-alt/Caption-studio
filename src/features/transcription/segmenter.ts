/** Splits 16 kHz mono audio into ≤30 s windows for Whisper, cutting at quiet moments. */

export const SAMPLE_RATE = 16_000;
const FRAME = 320; // 20 ms

export interface AudioWindow {
  start: number; // sample index
  end: number; // exclusive
  silent: boolean;
}

export function frameRms(samples: Float32Array): Float32Array {
  const n = Math.ceil(samples.length / FRAME);
  const out = new Float32Array(n);
  for (let f = 0; f < n; f++) {
    let sum = 0;
    const a = f * FRAME;
    const b = Math.min(samples.length, a + FRAME);
    for (let i = a; i < b; i++) sum += samples[i] * samples[i];
    out[f] = Math.sqrt(sum / Math.max(1, b - a));
  }
  return out;
}

/** Below this RMS (≈ −46 dBFS) for a whole window we treat it as silence and skip it. */
export const SILENCE_RMS = 0.005;

/** True when no 20 ms frame of the whole track reaches the silence floor. */
export function isSilent(audio: Float32Array): boolean {
  for (const r of frameRms(audio)) if (r >= SILENCE_RMS) return false;
  return true;
}

export interface WindowOptions {
  maxSec?: number;
  minSec?: number;
  smoothFrames?: number;
}

/** The next window starting at sample `start`: at most maxSec, ending at the quietest ~300 ms after minSec. */
export function nextWindow(
  samples: Float32Array,
  rms: Float32Array,
  start: number,
  { maxSec = 29, minSec = 12, smoothFrames = 15 }: WindowOptions = {},
): AudioWindow {
  const maxF = Math.floor((maxSec * SAMPLE_RATE) / FRAME);
  const minF = Math.floor((minSec * SAMPLE_RATE) / FRAME);
  const totalF = rms.length;
  const startF = Math.floor(start / FRAME);
  let endF: number;
  if (totalF - startF <= maxF) {
    endF = totalF;
  } else {
    // Find the quietest ~300 ms stretch between min and max length, preferring later cuts.
    let best = startF + maxF;
    let bestE = Infinity;
    for (let f = startF + minF; f <= startF + maxF - smoothFrames; f++) {
      let e = 0;
      for (let k = 0; k < smoothFrames; k++) e += rms[f + k];
      e = e / smoothFrames - (f - startF) * 1e-7; // tiny bias toward later cuts
      if (e < bestE) {
        bestE = e;
        best = f + Math.floor(smoothFrames / 2);
      }
    }
    endF = best;
  }
  let peak = 0;
  for (let f = startF; f < endF; f++) peak = Math.max(peak, rms[f]);
  return { start: startF * FRAME, end: Math.min(samples.length, endF * FRAME), silent: peak < SILENCE_RMS };
}

export function planWindows(samples: Float32Array, opts: WindowOptions = {}): AudioWindow[] {
  const rms = frameRms(samples);
  const windows: AudioWindow[] = [];
  let start = 0;
  while (start < samples.length) {
    const w = nextWindow(samples, rms, start, opts);
    windows.push(w);
    start = w.end;
  }
  return windows;
}

const frameRange = (rms: Float32Array, fromSec: number, toSec: number) =>
  [Math.max(0, Math.floor((fromSec * SAMPLE_RATE) / FRAME)), Math.min(rms.length, Math.ceil((toSec * SAMPLE_RATE) / FRAME))] as const;

/** Seconds of audio louder than `threshold` RMS between two times (in seconds). */
export function loudSeconds(rms: Float32Array, fromSec: number, toSec: number, threshold: number): number {
  const [a, b] = frameRange(rms, fromSec, toSec);
  let n = 0;
  for (let f = a; f < b; f++) if (rms[f] > threshold) n++;
  return (n * FRAME) / SAMPLE_RATE;
}

/**
 * Whisper sometimes stops after the first sentence of a window (it emits end-of-text at a
 * pause) and silently drops the rest. Like OpenAI's long-form decoder, we then "seek":
 * the next window starts right after the last word that was transcribed.
 * Returns the sample to continue from, or null when the window was fully covered.
 */
export function resumePoint(
  rms: Float32Array,
  window: AudioWindow,
  lastWordEndSec: number | null,
  { minGapSec = 1.5, minLoudSec = 0.4 } = {},
): number | null {
  if (lastWordEndSec === null) return null;
  const startSec = window.start / SAMPLE_RATE;
  const endSec = window.end / SAMPLE_RATE;
  // Always make progress (≥ 1 s), and only when a real stretch of sound was left out.
  if (lastWordEndSec < startSec + 1 || endSec - lastWordEndSec < minGapSec) return null;
  // "Loud" is relative to this window's loudest sound, but deliberately low (3%, ≈ −30 dB):
  // a quiet speaker after a loud one is common (measured: a 15× level drop in our test clip).
  // Never below twice the silence floor.
  const [a, b] = frameRange(rms, startSec, endSec);
  let peak = 0;
  for (let f = a; f < b; f++) peak = Math.max(peak, rms[f]);
  const threshold = Math.max(2 * SILENCE_RMS, 0.03 * peak);
  if (loudSeconds(rms, lastWordEndSec + 0.1, endSec, threshold) < minLoudSec) return null;
  return Math.round((lastWordEndSec + 0.05) * SAMPLE_RATE);
}

/**
 * Whisper's log-mel features depend on absolute level, and quiet speech (a phone held far
 * away, or a quiet speaker after a loud one) is transcribed as nothing or as a loop.
 * Measured on our Hindi test clip: a sentence at −30 dBFS peak produced "देटा देटा …";
 * the same audio at 3.5× gain was transcribed correctly. So each window is scaled until
 * its loud frames (95th percentile 20 ms RMS) reach 0.1, with the gain capped at 20×
 * and never below 1×, so loud audio is never touched. Returns a new array.
 */
export function normalizeLoudness(window: Float32Array, { target = 0.1, maxGain = 20 } = {}): { audio: Float32Array; gain: number } {
  const rms = Array.from(frameRms(window)).sort((a, b) => a - b);
  const ref = rms.length ? rms[Math.min(rms.length - 1, Math.floor(rms.length * 0.95))] : 0;
  const gain = ref > 0 ? Math.min(maxGain, Math.max(1, target / ref)) : 1;
  const audio = new Float32Array(window.length);
  for (let i = 0; i < window.length; i++) audio[i] = Math.max(-1, Math.min(1, window[i] * gain));
  return { audio, gain };
}
