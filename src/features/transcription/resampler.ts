/**
 * Streaming resampler to 16 kHz (Whisper's input rate).
 * Works chunk by chunk so a long video never needs its full-rate audio in memory.
 * Uses band-limited (windowed-sinc, Hann window) interpolation evaluated only at the
 * output points: proper anti-aliasing at ~16 k multiply-adds per output sample-second.
 */
export class StreamingResampler {
  private readonly ratio: number; // source samples per output sample
  private readonly fc: number; // cutoff, as a fraction of the source Nyquist
  private readonly half: number; // kernel half-width in source samples
  private buf = new Float32Array(0); // raw source samples not yet fully used
  private bufStart = 0; // global index of buf[0]
  private total = 0; // source samples received
  private nextPos = 0; // global source position of the next output sample
  private out: Float32Array;
  private outLen = 0;

  constructor(
    readonly srcRate: number,
    readonly dstRate = 16_000,
    expectedSeconds = 60,
  ) {
    if (!(srcRate > 0)) throw new Error(`Invalid sample rate ${srcRate}`);
    this.ratio = srcRate / dstRate;
    this.fc = Math.min(1, dstRate / srcRate) * 0.9;
    this.half = Math.ceil(8 / this.fc);
    this.out = new Float32Array(Math.ceil(expectedSeconds * dstRate) + dstRate);
  }

  private sampleAt(g: number): number {
    const i = g - this.bufStart;
    return i >= 0 && i < this.buf.length ? this.buf[i] : 0; // zero outside the signal
  }

  private interpolate(pos: number): number {
    const center = Math.floor(pos);
    let sum = 0;
    let wsum = 0;
    for (let g = center - this.half + 1; g <= center + this.half; g++) {
      if (g < 0 || g >= this.total) continue;
      const d = pos - g;
      const x = Math.PI * this.fc * d;
      const sinc = d === 0 ? 1 : Math.sin(x) / x;
      const win = 0.5 + 0.5 * Math.cos((Math.PI * d) / this.half);
      const w = sinc * win;
      sum += this.sampleAt(g) * w;
      wsum += w;
    }
    return wsum !== 0 ? sum / wsum : 0; // normalise: exact unity gain at DC
  }

  /** Push one chunk of mono audio at srcRate. */
  push(mono: Float32Array): void {
    const merged = new Float32Array(this.buf.length + mono.length);
    merged.set(this.buf, 0);
    merged.set(mono, this.buf.length);
    this.buf = merged;
    this.total += mono.length;

    // Emit outputs whose whole kernel is available.
    while (Math.floor(this.nextPos) + this.half < this.total) {
      this.emit(this.interpolate(this.nextPos));
      this.nextPos += this.ratio;
    }
    // Drop samples no future kernel can reach (never more than we hold).
    const drop = Math.min(this.buf.length, Math.max(0, Math.floor(this.nextPos) - this.half + 1 - this.bufStart));
    if (drop > 0) {
      this.buf = this.buf.slice(drop);
      this.bufStart += drop;
    }
  }

  private emit(v: number) {
    if (this.outLen === this.out.length) {
      const bigger = new Float32Array(Math.ceil(this.out.length * 1.5) + this.dstRate);
      bigger.set(this.out);
      this.out = bigger;
    }
    this.out[this.outLen++] = v;
  }

  finish(): Float32Array {
    while (this.nextPos < this.total) {
      this.emit(this.interpolate(this.nextPos));
      this.nextPos += this.ratio;
    }
    return this.out.slice(0, this.outLen);
  }
}

/** Averages planar channels into one mono buffer. */
export function downmix(planes: Float32Array[]): Float32Array {
  if (planes.length === 1) return planes[0];
  const n = planes[0].length;
  const out = new Float32Array(n);
  for (const p of planes) for (let i = 0; i < n; i++) out[i] += p[i];
  const k = 1 / planes.length;
  for (let i = 0; i < n; i++) out[i] *= k;
  return out;
}
