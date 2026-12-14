// Any audio (44.1/48 kHz, mono/stereo) → 16 kHz mono, chunk by chunk, for listening (volume and Whisper).
// A 4th-order low-pass (two biquads) below the new Nyquist, then linear interpolation. Bounded memory: it only
// keeps the filter state and the last sample between chunks.

class Biquad {
  private x1 = 0; private x2 = 0; private y1 = 0; private y2 = 0;
  private b0: number; private b1: number; private b2: number; private a1: number; private a2: number;
  constructor(sampleRate: number, cutoff: number, q = Math.SQRT1_2) {
    const w = (2 * Math.PI * cutoff) / sampleRate, alpha = Math.sin(w) / (2 * q), c = Math.cos(w), a0 = 1 + alpha;
    this.b0 = (1 - c) / 2 / a0; this.b1 = (1 - c) / a0; this.b2 = (1 - c) / 2 / a0;
    this.a1 = (-2 * c) / a0; this.a2 = (1 - alpha) / a0;
  }
  run(x: number): number {
    const y = this.b0 * x + this.b1 * this.x1 + this.b2 * this.x2 - this.a1 * this.y1 - this.a2 * this.y2;
    this.x2 = this.x1; this.x1 = x; this.y2 = this.y1; this.y1 = y;
    return y;
  }
}

export class Resampler {
  private f1: Biquad | null; private f2: Biquad | null;
  private ratio: number;
  /** position of the next output sample, in input samples, relative to the start of the current chunk */
  private pos = 0;
  private last = 0;
  private parts: Float32Array[] = [];
  private length = 0;

  constructor(private inRate: number, private outRate = 16000) {
    this.ratio = inRate / outRate;
    const cutoff = Math.min(outRate * 0.45, inRate * 0.45);
    this.f1 = inRate > outRate ? new Biquad(inRate, cutoff) : null;
    this.f2 = inRate > outRate ? new Biquad(inRate, cutoff) : null;
  }

  /** planes: one Float32Array per channel, same length */
  push(planes: Float32Array[]) {
    const n = planes[0]?.length ?? 0;
    if (!n) return;
    const mono = new Float32Array(n);
    const k = 1 / planes.length;
    for (const p of planes) for (let i = 0; i < n; i++) mono[i] += p[i] * k;
    if (this.f1 && this.f2) for (let i = 0; i < n; i++) mono[i] = this.f2.run(this.f1.run(mono[i]));
    const out = new Float32Array(Math.ceil((n - this.pos) / this.ratio) + 1);
    let m = 0;
    while (this.pos < n) {
      const i = Math.floor(this.pos), fr = this.pos - i;
      const a = i < 0 ? this.last : mono[i], b = i + 1 < n ? mono[i + 1] : mono[n - 1];
      out[m++] = a + (b - a) * fr;
      this.pos += this.ratio;
    }
    this.pos -= n;
    this.last = mono[n - 1];
    this.parts.push(out.subarray(0, m));
    this.length += m;
  }

  /** Pad with silence up to a sample offset (a gap in the source's audio). */
  padTo(samples: number) {
    if (samples > this.length) { this.parts.push(new Float32Array(samples - this.length)); this.length = samples; }
  }

  get samples() { return this.length; }

  finish(): Float32Array {
    const out = new Float32Array(this.length);
    let o = 0;
    for (const p of this.parts) { out.set(p, o); o += p.length; }
    this.parts = [out];
    return out;
  }
}
