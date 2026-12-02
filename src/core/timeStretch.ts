// Streaming WSOLA time-stretch (speed change with the pitch preserved) and a
// streaming linear resampler. Planar Float32 audio, any channel count.

/** Change tempo by `speed` (2 = twice as fast) without changing pitch. */
export class TimeStretcher {
  private readonly N: number; // frame length
  private readonly Hs: number; // synthesis hop
  private readonly Ha: number; // analysis hop
  private readonly tol: number; // search tolerance (±samples)
  private readonly win: Float32Array;
  private inBuf: Float32Array[]; // pending input
  private inBase = 0; // global index of inBuf[ch][0]
  private inLen = 0;
  private outAcc: Float32Array[]; // overlap-add accumulator (length N)
  private k = 0; // frame index
  private prevPos = -1; // chosen analysis position of the previous frame
  private finished = false;
  private totalIn = 0;

  constructor(
    private readonly channels: number,
    sampleRate: number,
    private readonly speed: number,
  ) {
    this.N = Math.max(256, Math.round((sampleRate * 0.03) / 2) * 2);
    this.Hs = this.N / 2;
    this.Ha = this.Hs * speed;
    this.tol = Math.round(sampleRate * 0.01);
    this.win = new Float32Array(this.N);
    // periodic Hann: overlapping windows at N/2 sum to exactly 1
    for (let i = 0; i < this.N; i++) this.win[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / this.N);
    this.inBuf = Array.from({ length: channels }, () => new Float32Array(0));
    this.outAcc = Array.from({ length: channels }, () => new Float32Array(this.N));
  }

  get bypass(): boolean {
    return Math.abs(this.speed - 1) < 1e-6;
  }

  push(planes: Float32Array[]): Float32Array[] {
    if (this.bypass) return planes.map((p) => p.slice());
    this.append(planes);
    return this.process(false);
  }

  /** Feed the remaining tail (zero padded) and return the last output. */
  flush(): Float32Array[] {
    if (this.bypass) return Array.from({ length: this.channels }, () => new Float32Array(0));
    this.finished = true;
    this.totalIn = this.inBase + this.inLen; // reads past the end return 0
    return this.process(true);
  }

  private append(planes: Float32Array[]): void {
    const add = planes[0]?.length ?? 0;
    if (!add) return;
    for (let c = 0; c < this.channels; c++) {
      const src = planes[Math.min(c, planes.length - 1)];
      const nb = new Float32Array(this.inLen + add);
      nb.set(this.inBuf[c].subarray(0, this.inLen));
      nb.set(src, this.inLen);
      this.inBuf[c] = nb;
    }
    this.inLen += add;
  }

  private sample(c: number, globalIdx: number): number {
    const i = globalIdx - this.inBase;
    return i >= 0 && i < this.inLen ? this.inBuf[c][i] : 0;
  }

  private process(final: boolean): Float32Array[] {
    const chunks: Float32Array[][] = Array.from({ length: this.channels }, () => []);
    const N = this.N;
    for (;;) {
      const nominal = Math.round(this.k * this.Ha);
      if (!final && nominal + this.tol + N > this.inBase + this.inLen) break;
      if (final && nominal >= this.totalIn) {
        // emit the tail still in the accumulator and stop
        for (let c = 0; c < this.channels; c++) chunks[c].push(this.outAcc[c].slice(0, N - this.Hs));
        break;
      }
      let pos = nominal;
      if (this.prevPos >= 0) pos = this.bestOffset(nominal);
      for (let c = 0; c < this.channels; c++) {
        const acc = this.outAcc[c];
        for (let n = 0; n < N; n++) acc[n] += this.win[n] * this.sample(c, pos + n);
        chunks[c].push(acc.slice(0, this.Hs));
        acc.copyWithin(0, this.Hs);
        acc.fill(0, N - this.Hs);
      }
      this.prevPos = pos;
      this.k++;
      // drop consumed input
      const keepFrom = Math.min(this.prevPos + this.Hs, Math.round(this.k * this.Ha) - this.tol) - 4;
      const drop = keepFrom - this.inBase;
      if (drop > 4096) {
        for (let c = 0; c < this.channels; c++) this.inBuf[c] = this.inBuf[c].slice(drop);
        this.inBase += drop;
        this.inLen -= drop;
      }
    }
    return chunks.map((list) => concat(list));
  }

  /** Position near `nominal` whose start best continues the previous frame (cross-correlation). */
  private bestOffset(nominal: number): number {
    const N = this.N;
    const ref = this.prevPos + this.Hs; // natural continuation of the previous frame
    let best = nominal;
    let bestScore = -Infinity;
    const step = 2;
    const nStep = 4;
    for (let d = -this.tol; d <= this.tol; d += step) {
      const cand = nominal + d;
      if (cand < this.inBase) continue;
      let s = 0;
      for (let n = 0; n < N; n += nStep) {
        let a = 0;
        let b = 0;
        for (let c = 0; c < this.channels; c++) {
          a += this.sample(c, ref + n);
          b += this.sample(c, cand + n);
        }
        s += a * b;
      }
      if (s > bestScore) {
        bestScore = s;
        best = cand;
      }
    }
    return best;
  }

  get done(): boolean {
    return this.finished;
  }
}

/** Streaming linear-interpolation resampler. */
export class Resampler {
  private pos = 0; // fractional read position relative to `last`
  private last: number[]; // previous sample per channel
  private readonly ratio: number;

  constructor(
    private readonly channels: number,
    fromRate: number,
    toRate: number,
  ) {
    this.ratio = fromRate / toRate;
    this.last = new Array(channels).fill(0);
  }

  get bypass(): boolean {
    return Math.abs(this.ratio - 1) < 1e-9;
  }

  push(planes: Float32Array[]): Float32Array[] {
    if (this.bypass) return planes;
    const n = planes[0]?.length ?? 0;
    if (!n) return planes.map(() => new Float32Array(0));
    // virtual input: [last, ...planes]; positions measured from `last` (index 0)
    const outCount = Math.max(0, Math.floor((n - this.pos) / this.ratio) + 1);
    const out = Array.from({ length: this.channels }, () => new Float32Array(outCount));
    let p = this.pos;
    let k = 0;
    for (; k < outCount; k++) {
      const i = Math.floor(p);
      if (i >= n) break;
      const f = p - i;
      for (let c = 0; c < this.channels; c++) {
        const src = planes[Math.min(c, planes.length - 1)];
        const a = i === 0 ? this.last[c] : src[i - 1];
        const b = src[i];
        out[c][k] = a + (b - a) * f;
      }
      p += this.ratio;
    }
    for (let c = 0; c < this.channels; c++) this.last[c] = planes[Math.min(c, planes.length - 1)][n - 1];
    this.pos = p - n;
    return k === outCount ? out : out.map((o) => o.slice(0, k));
  }
}

export function concat(list: Float32Array[]): Float32Array {
  const total = list.reduce((a, b) => a + b.length, 0);
  const out = new Float32Array(total);
  let o = 0;
  for (const a of list) {
    out.set(a, o);
    o += a.length;
  }
  return out;
}
