import { describe, expect, it } from "vitest";
import { downmix, StreamingResampler } from "./resampler";

function sine(freq: number, rate: number, sec: number) {
  const a = new Float32Array(Math.round(rate * sec));
  for (let i = 0; i < a.length; i++) a[i] = Math.sin((2 * Math.PI * freq * i) / rate);
  return a;
}

/** Estimates the frequency of a sine via zero crossings. */
function freqOf(a: Float32Array, rate: number) {
  let z = 0;
  for (let i = 1; i < a.length; i++) if (a[i - 1] < 0 && a[i] >= 0) z++;
  return z / (a.length / rate);
}

describe("StreamingResampler", () => {
  it.each([48_000, 44_100, 22_050, 16_000, 8_000])("%i Hz → 16 kHz keeps length and pitch", (rate) => {
    const src = sine(440, rate, 2);
    const r = new StreamingResampler(rate, 16_000, 2);
    // Feed in uneven chunks, like a decoder does.
    for (let i = 0; i < src.length; i += 1013) r.push(src.subarray(i, i + 1013));
    const out = r.finish();
    expect(Math.abs(out.length - 32_000)).toBeLessThanOrEqual(3);
    expect(freqOf(out, 16_000)).toBeCloseTo(440, -1);
    const peak = out.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
    expect(peak).toBeGreaterThan(0.85);
    expect(peak).toBeLessThanOrEqual(1.01); // sinc ripple when upsampling
  });

  it("attenuates content above the new Nyquist frequency (anti-aliasing)", () => {
    const src = sine(12_000, 48_000, 1); // inaudible at 16 kHz, must not alias into speech band
    const r = new StreamingResampler(48_000);
    r.push(src);
    const out = r.finish();
    const rms = Math.sqrt(out.reduce((s, v) => s + v * v, 0) / out.length);
    expect(rms).toBeLessThan(0.05);
  });

  it("output length does not depend on chunk sizes (no timing drift)", () => {
    const src = sine(300, 44_100, 3);
    const lens = [src.length, 1013, 1000, 999, 4096, 7].map((chunk) => {
      const r = new StreamingResampler(44_100);
      for (let i = 0; i < src.length; i += chunk) r.push(src.subarray(i, i + chunk));
      return r.finish();
    });
    const ref = lens[0];
    for (const o of lens) {
      expect(o.length).toBe(ref.length);
      let maxDiff = 0;
      for (let i = 0; i < o.length; i++) maxDiff = Math.max(maxDiff, Math.abs(o[i] - ref[i]));
      expect(maxDiff).toBeLessThan(1e-5);
    }
  });

  it("rejects an invalid rate", () => {
    expect(() => new StreamingResampler(0)).toThrow();
  });
});

describe("downmix", () => {
  it("averages channels", () => {
    expect(Array.from(downmix([new Float32Array([1, 0]), new Float32Array([0, 1])]))).toEqual([0.5, 0.5]);
  });
});
