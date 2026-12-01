// Audio analysis: waveform peaks, energy (dB), silence detection and a
// heuristic "speech likely" estimate. Pure: fed with mono PCM chunks.
import type { Interval } from './types';

export const DB_FLOOR = -80;

export function dbToByte(db: number): number {
  return Math.max(0, Math.min(255, Math.round(((db - DB_FLOOR) / -DB_FLOOR) * 255)));
}

export function byteToDb(b: number): number {
  return DB_FLOOR + (b / 255) * -DB_FLOOR;
}

/** Accumulates mono samples into fixed windows (rate windows per second). */
export class AudioAccumulator {
  private peaks: number[] = [];
  private energy: number[] = [];
  private winPeak = 0;
  private winSq = 0;
  private winCount = 0;
  private winSize = 0;
  private sampleRate = 0;
  private nextIndex = 0;

  constructor(public readonly rate: number) {}

  /** Push mono samples starting at `timestamp` seconds. */
  push(data: Float32Array, sampleRate: number, timestamp: number): void {
    if (this.sampleRate !== sampleRate) {
      this.sampleRate = sampleRate;
      this.winSize = Math.max(1, Math.round(sampleRate / this.rate));
    }
    // Fill silence for gaps (e.g. missing audio at the start).
    const startIndex = Math.floor(Math.max(0, timestamp) * this.rate);
    while (this.nextIndex < startIndex && this.winCount === 0) {
      this.peaks.push(0);
      this.energy.push(0);
      this.nextIndex++;
    }
    for (let i = 0; i < data.length; i++) {
      const v = data[i];
      const a = v < 0 ? -v : v;
      if (a > this.winPeak) this.winPeak = a;
      this.winSq += v * v;
      this.winCount++;
      if (this.winCount >= this.winSize) this.flush();
    }
  }

  private flush(): void {
    if (this.winCount === 0) return;
    const rms = Math.sqrt(this.winSq / this.winCount);
    const db = rms > 0 ? 20 * Math.log10(rms) : DB_FLOOR;
    this.peaks.push(Math.min(255, Math.round(Math.min(1, this.winPeak) * 255)));
    this.energy.push(dbToByte(db));
    this.nextIndex++;
    this.winPeak = 0;
    this.winSq = 0;
    this.winCount = 0;
  }

  finish(duration: number): { peaks: Uint8Array; energy: Uint8Array } {
    this.flush();
    const n = Math.max(this.peaks.length, Math.ceil(duration * this.rate));
    const peaks = new Uint8Array(n);
    const energy = new Uint8Array(n);
    peaks.set(this.peaks.slice(0, n));
    energy.set(this.energy.slice(0, n));
    return { peaks, energy };
  }
}

export interface SilenceOptions {
  /** Absolute ceiling for the silence threshold (dBFS). */
  maxThresholdDb: number;
  /** Margin above the noise floor (dB). */
  marginDb: number;
  /** Minimum silence length (s). */
  minDuration: number;
}

const DEFAULT_SILENCE: SilenceOptions = { maxThresholdDb: -35, marginDb: 8, minDuration: 0.3 };

/** Adaptive threshold: noise floor (10th percentile) + margin, capped. */
export function silenceThresholdDb(energy: Uint8Array, opts: SilenceOptions = DEFAULT_SILENCE): number {
  if (energy.length === 0) return opts.maxThresholdDb;
  const sorted = Array.from(energy).sort((a, b) => a - b);
  const floorDb = byteToDb(sorted[Math.floor(sorted.length * 0.1)]);
  return Math.min(opts.maxThresholdDb, Math.max(-70, floorDb + opts.marginDb));
}

export function detectSilences(energy: Uint8Array, rate: number, opts: Partial<SilenceOptions> = {}): Interval[] {
  const o = { ...DEFAULT_SILENCE, ...opts };
  const thr = dbToByte(silenceThresholdDb(energy, o));
  const out: Interval[] = [];
  let start = -1;
  for (let i = 0; i <= energy.length; i++) {
    const quiet = i < energy.length && energy[i] <= thr;
    if (quiet && start < 0) start = i;
    if (!quiet && start >= 0) {
      const a = start / rate;
      const b = i / rate;
      if (b - a >= o.minDuration) out.push({ start: round3(a), end: round3(b) });
      start = -1;
    }
  }
  return out;
}

/**
 * Speech has a characteristic syllable-rate modulation (~2–8 Hz) of its
 * energy envelope. We measure, over 4 s blocks of non-silent audio, the share
 * of envelope modulation power that falls into 2–8 Hz.
 */
export function estimateSpeech(energy: Uint8Array, rate: number): { speechLikely: boolean; ratio: number } {
  const block = Math.round(rate * 4);
  if (energy.length < block) return { speechLikely: false, ratio: 0 };
  let voiced = 0;
  let total = 0;
  const thr = dbToByte(silenceThresholdDb(energy) + 6);
  for (let s = 0; s + block <= energy.length; s += block) {
    const seg = energy.subarray(s, s + block);
    let loud = 0;
    for (const v of seg) if (v > thr) loud++;
    if (loud < block * 0.3) continue;
    total++;
    const mean = seg.reduce((a, b) => a + b, 0) / seg.length;
    const x = Array.from(seg, (v) => v - mean);
    let inBand = 0;
    let all = 0;
    // naive DFT over 0.25 Hz steps (block is small: 200 samples)
    for (let k = 1; k < block / 2; k++) {
      const f = (k * rate) / block;
      let re = 0;
      let im = 0;
      for (let n = 0; n < x.length; n++) {
        const a = (2 * Math.PI * k * n) / block;
        re += x[n] * Math.cos(a);
        im -= x[n] * Math.sin(a);
      }
      const p = re * re + im * im;
      all += p;
      if (f >= 2 && f <= 8) inBand += p;
    }
    if (all > 0 && inBand / all > 0.45) voiced++;
  }
  const ratio = total ? voiced / total : 0;
  return { speechLikely: total > 0 && ratio >= 0.3, ratio: round3(ratio) };
}

/** Mean normalised energy (0..1) over [a, b]. */
export function meanEnergy(energy: Uint8Array, rate: number, a: number, b: number): number {
  const i0 = Math.max(0, Math.floor(a * rate));
  const i1 = Math.min(energy.length, Math.max(i0 + 1, Math.ceil(b * rate)));
  let s = 0;
  for (let i = i0; i < i1; i++) s += energy[i];
  return i1 > i0 ? s / (i1 - i0) / 255 : 0;
}

function round3(v: number): number {
  return Math.round(v * 1000) / 1000;
}
