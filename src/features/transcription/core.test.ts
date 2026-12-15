import { describe, expect, it } from "vitest";
import { normalizeText, phoneticRoman, score } from "./metrics";
import { chunksToWords, groupIntoSegments, removeRepetitions } from "./words";
import { frameRms, isSilent, normalizeLoudness, planWindows, resumePoint, SAMPLE_RATE } from "./segmenter";
import type { Word } from "./types";

let n = 0;
const id = () => `id${n++}`;

describe("metrics", () => {
  it("normalizes punctuation, nukta and chandrabindu", () => {
    expect(normalizeText("हाँ, ज़िंदगी!  ")).toBe(normalizeText("हां जिंदगी"));
  });
  it("computes WER/CER", () => {
    expect(score("a b c d", "a x c d").wer).toBe(0.25);
    expect(score("a b", "a b").wer).toBe(0);
    expect(score("", "").wer).toBe(0);
  });
  it("compares Hinglish across scripts", () => {
    // Same speech written in Devanagari vs Roman should score as (near) identical.
    expect(score("मैं ठीक हूँ", "main theek hoon", "roman").wer).toBe(0);
    expect(phoneticRoman("इस वीडियो को")).toBe(phoneticRoman("is video ko"));
  });
});

describe("chunksToWords", () => {
  it("offsets times, merges sub-word pieces, and fixes zero durations", () => {
    const w = chunksToWords(
      [
        { text: " Hello", timestamp: [0.5, 0.9] },
        { text: " 1", timestamp: [1.0, 1.0] },
        { text: ".5", timestamp: [1.0, 1.3] },
        { text: " ", timestamp: [1.3, 1.3] },
        { text: " world.", timestamp: [1.3, null] },
      ],
      10,
      30,
      id,
    );
    expect(w.map((x) => x.text)).toEqual(["Hello", "1.5", "world."]);
    expect(w[0]).toMatchObject({ start: 10.5, end: 10.9 });
    expect(w[1]).toMatchObject({ start: 11, end: 11.3 });
    expect(w[2].end).toBeGreaterThan(w[2].start);
  });
  it("never produces overlapping or reversed words", () => {
    const w = chunksToWords(
      [
        { text: " a", timestamp: [2, 1] },
        { text: " b", timestamp: [0.5, 3] },
        { text: " c", timestamp: [40, 50] },
      ],
      0,
      30,
      id,
    );
    for (let i = 0; i < w.length; i++) {
      expect(w[i].end).toBeGreaterThan(w[i].start);
      if (i) expect(w[i].start).toBeGreaterThanOrEqual(w[i - 1].end);
      expect(w[i].end).toBeLessThanOrEqual(30.06);
    }
  });
});

const mk = (texts: string[]): Word[] => texts.map((t, i) => ({ id: id(), text: t, start: i, end: i + 0.5 }));

describe("removeRepetitions", () => {
  it("collapses hallucination loops", () => {
    const loop = "So, let's get started.".split(" ");
    const words = mk(["Hi", ...loop, ...loop, ...loop, ...loop, "bye"]);
    const r = removeRepetitions(words);
    expect(r.words.map((w) => w.text)).toEqual(["Hi", ...loop, "bye"]);
    expect(r.removed).toBe(loop.length * 3);
  });
  it("keeps natural doubles like 'bahut bahut'", () => {
    expect(removeRepetitions(mk(["bahut", "bahut", "accha"])).removed).toBe(0);
  });
});

describe("groupIntoSegments", () => {
  it("splits at sentence ends, long pauses and max length", () => {
    const words: Word[] = [
      { id: "1", text: "Hello", start: 0, end: 0.4 },
      { id: "2", text: "there.", start: 0.4, end: 0.8 },
      { id: "3", text: "After", start: 0.9, end: 1.2 },
      { id: "4", text: "pause", start: 3, end: 3.4 },
    ];
    expect(groupIntoSegments(words, id).map((s) => s.words.map((w) => w.text))).toEqual([
      ["Hello", "there."],
      ["After"],
      ["pause"],
    ]);
  });
});

describe("planWindows", () => {
  function tone(sec: number, amp = 0.3) {
    const a = new Float32Array(sec * SAMPLE_RATE);
    for (let i = 0; i < a.length; i++) a[i] = amp * Math.sin((2 * Math.PI * 220 * i) / SAMPLE_RATE);
    return a;
  }
  it("keeps short audio in one window", () => {
    const w = planWindows(tone(10));
    expect(w).toHaveLength(1);
    expect(w[0]).toMatchObject({ start: 0, end: 10 * SAMPLE_RATE, silent: false });
  });
  it("cuts long audio at the quiet gap, never exceeding 30 s", () => {
    // 25 s speech, 1 s silence, 25 s speech → cut inside the silence.
    const a = new Float32Array(51 * SAMPLE_RATE);
    a.set(tone(25), 0);
    a.set(tone(25), 26 * SAMPLE_RATE);
    const w = planWindows(a);
    expect(w.length).toBe(2);
    const cutSec = w[0].end / SAMPLE_RATE;
    expect(cutSec).toBeGreaterThanOrEqual(25);
    expect(cutSec).toBeLessThanOrEqual(26);
    for (const x of w) expect((x.end - x.start) / SAMPLE_RATE).toBeLessThanOrEqual(30);
    expect(w.at(-1)!.end).toBe(a.length);
  });
  it("marks silent windows so they are skipped (prevents hallucinated text)", () => {
    const a = new Float32Array(40 * SAMPLE_RATE); // all silence
    const w = planWindows(a);
    expect(w.every((x) => x.silent)).toBe(true);
  });
});

describe("chunksToWords drops broken characters", () => {
  it("removes U+FFFD and words made only of it", () => {
    const w = chunksToWords(
      [
        { text: " चत्री", timestamp: [0, 0.4] },
        { text: " �", timestamp: [0.4, 0.5] },
      ],
      0,
      30,
    );
    expect(w.map((x) => x.text)).toEqual(["चत्री"]);
  });
});

describe("resumePoint (seek past a dropped sentence)", () => {
  // 0–4 s tone, 4–6 s silence, 6–10 s tone.
  const audio = new Float32Array(10 * SAMPLE_RATE);
  for (let i = 0; i < audio.length; i++) {
    const t = i / SAMPLE_RATE;
    if (t < 4 || t >= 6) audio[i] = 0.2 * Math.sin(2 * Math.PI * 220 * t);
  }
  const rms = frameRms(audio);
  const win = { start: 0, end: audio.length, silent: false };

  it("resumes after the last word when loud audio was left out", () => {
    expect(resumePoint(rms, win, 4.0)).toBe(Math.round(4.05 * SAMPLE_RATE));
  });
  it("does not resume when the words reach the end", () => {
    expect(resumePoint(rms, win, 9.6)).toBeNull();
  });
  it("does not resume when only silence was left out", () => {
    const quietTail = { start: 0, end: 6 * SAMPLE_RATE, silent: false };
    expect(resumePoint(rms, quietTail, 4.0)).toBeNull();
  });
  it("always makes progress and handles no words", () => {
    expect(resumePoint(rms, win, 0.5)).toBeNull();
    expect(resumePoint(rms, win, null)).toBeNull();
  });
});

describe("normalizeLoudness", () => {
  const tone = (amp: number) => {
    const a = new Float32Array(SAMPLE_RATE);
    for (let i = 0; i < a.length; i++) a[i] = amp * Math.sin((2 * Math.PI * 200 * i) / SAMPLE_RATE);
    return a;
  };
  it("raises quiet speech toward the target", () => {
    const { audio, gain } = normalizeLoudness(tone(0.02));
    expect(gain).toBeCloseTo(0.1 / (0.02 / Math.SQRT2), 0);
    expect(Math.max(...audio)).toBeLessThanOrEqual(1);
  });
  it("never lowers loud audio and caps the gain", () => {
    expect(normalizeLoudness(tone(0.5)).gain).toBe(1);
    expect(normalizeLoudness(tone(0.0005)).gain).toBe(20);
    expect(normalizeLoudness(new Float32Array(100)).gain).toBe(1);
  });
});

describe("end-of-window hallucinations", () => {
  it("drops words Whisper places at the very end of the window", () => {
    const w = chunksToWords(
      [
        { text: " paste", timestamp: [9.6, 10.0] },
        { text: " radar", timestamp: [10.6, 10.6] },
        { text: " mein", timestamp: [10.6, null] },
      ],
      0,
      10.6,
      id,
    );
    expect(w.map((x) => x.text)).toEqual(["paste"]);
  });
});

describe("isSilent", () => {
  it("detects an all-quiet track and a track with any sound", () => {
    const a = new Float32Array(SAMPLE_RATE).fill(0.001);
    expect(isSilent(a)).toBe(true);
    a[8000] = 0.5;
    expect(isSilent(a)).toBe(false);
  });
});
