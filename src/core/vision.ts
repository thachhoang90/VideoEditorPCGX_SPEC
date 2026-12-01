// Image statistics for scene-cut and motion detection on small RGBA frames.
import type { Interval, SceneInfo } from './types';

export const HIST_BINS = 8; // per channel → 512 bins (dark scenes need fine bins)

/** Normalised RGB histogram (8×8×8 bins). */
export function rgbHistogram(rgba: Uint8ClampedArray | Uint8Array): Float32Array {
  const h = new Float32Array(HIST_BINS * HIST_BINS * HIST_BINS);
  const shift = 8 - Math.log2(HIST_BINS);
  let n = 0;
  for (let i = 0; i < rgba.length; i += 4) {
    const r = rgba[i] >> shift;
    const g = rgba[i + 1] >> shift;
    const b = rgba[i + 2] >> shift;
    h[(r * HIST_BINS + g) * HIST_BINS + b]++;
    n++;
  }
  if (n) for (let i = 0; i < h.length; i++) h[i] /= n;
  return h;
}

/** Total variation distance between two normalised histograms (0..1). */
export function histDistance(a: Float32Array, b: Float32Array): number {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += Math.abs(a[i] - b[i]);
  return s / 2;
}

/** Per-pixel HSV (0..255 each) of a downscaled frame, for content deltas. */
export function toHsv(rgba: Uint8ClampedArray | Uint8Array, w: number, h: number, step = 2): Uint8Array {
  const gw = Math.floor(w / step);
  const gh = Math.floor(h / step);
  const out = new Uint8Array(gw * gh * 3);
  let o = 0;
  for (let y = 0; y < gh; y++) {
    for (let x = 0; x < gw; x++) {
      const i = (y * step * w + x * step) * 4;
      const r = rgba[i];
      const g = rgba[i + 1];
      const b = rgba[i + 2];
      const max = Math.max(r, g, b);
      const min = Math.min(r, g, b);
      const d = max - min;
      let hue = 0;
      if (d > 0) {
        if (max === r) hue = ((g - b) / d + 6) % 6;
        else if (max === g) hue = (b - r) / d + 2;
        else hue = (r - g) / d + 4;
      }
      out[o++] = Math.round((hue / 6) * 255);
      out[o++] = max === 0 ? 0 : Math.round((d / max) * 255);
      out[o++] = max;
    }
  }
  return out;
}

/**
 * Mean per-pixel HSV change (0..255), like PySceneDetect's content detector.
 * Hue difference is circular and ignored for unsaturated pixels.
 */
export function hsvDelta(a: Uint8Array, b: Uint8Array): number {
  let dh = 0;
  let ds = 0;
  let dv = 0;
  const n = a.length / 3;
  for (let i = 0; i < a.length; i += 3) {
    if (a[i + 1] > 24 || b[i + 1] > 24) {
      const d = Math.abs(a[i] - b[i]);
      dh += Math.min(d, 255 - d);
    }
    ds += Math.abs(a[i + 1] - b[i + 1]);
    dv += Math.abs(a[i + 2] - b[i + 2]);
  }
  return n ? (dh + ds + dv) / (3 * n) : 0;
}

/** Combined frame distance for cut detection (0..1+). */
export function frameDistance(histA: Float32Array, histB: Float32Array, hsvA: Uint8Array, hsvB: Uint8Array): number {
  return Math.max(histDistance(histA, histB), hsvDelta(hsvA, hsvB) / 60);
}

/** Downscaled luminance image. */
export function toGray(rgba: Uint8ClampedArray | Uint8Array, w: number, h: number, step = 2): { data: Uint8Array; w: number; h: number } {
  const gw = Math.floor(w / step);
  const gh = Math.floor(h / step);
  const out = new Uint8Array(gw * gh);
  for (let y = 0; y < gh; y++) {
    for (let x = 0; x < gw; x++) {
      const i = ((y * step) * w + x * step) * 4;
      out[y * gw + x] = (rgba[i] * 77 + rgba[i + 1] * 150 + rgba[i + 2] * 29) >> 8;
    }
  }
  return { data: out, w: gw, h: gh };
}

export interface MotionResult {
  /** Mean absolute difference normalised 0..1. */
  amount: number;
  /** Centroid of changed pixels (normalised), null if too little motion. */
  x: number | null;
  y: number | null;
  /** Fraction of pixels that changed. */
  coverage: number;
}

/** Frame difference → motion amount and centroid of the moving region. */
export function motionBetween(a: Uint8Array, b: Uint8Array, w: number, h: number, threshold = 18): MotionResult {
  let sum = 0;
  let cnt = 0;
  let sx = 0;
  let sy = 0;
  let wsum = 0;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      const d = Math.abs(a[i] - b[i]);
      sum += d;
      if (d > threshold) {
        cnt++;
        sx += x * d;
        sy += y * d;
        wsum += d;
      }
    }
  }
  const n = w * h;
  const coverage = cnt / n;
  const amount = sum / n / 255;
  if (cnt < Math.max(4, n * 0.0015) || coverage > 0.6) return { amount, x: null, y: null, coverage };
  return { amount, x: (sx / wsum + 0.5) / w, y: (sy / wsum + 0.5) / h, coverage };
}

export interface SceneSample {
  t: number;
  /** Histogram distance to the previous sample. */
  dist: number;
}

/**
 * Cut detection: a sample is a cut when its distance is far above the local
 * level (adaptive) and above an absolute floor. Minimum scene length applies.
 */
export function detectCuts(samples: SceneSample[], opts: { absMin?: number; k?: number; window?: number; minScene?: number } = {}): number[] {
  const absMin = opts.absMin ?? 0.28;
  const k = opts.k ?? 5;
  const win = opts.window ?? 12;
  const minScene = opts.minScene ?? 0.6;
  const cuts: number[] = [];
  let lastCut = -Infinity;
  for (let i = 1; i < samples.length; i++) {
    const d = samples[i].dist;
    if (d < absMin) continue;
    // local statistics excluding the candidate itself
    let s = 0;
    let s2 = 0;
    let n = 0;
    for (let j = Math.max(1, i - win); j <= Math.min(samples.length - 1, i + win); j++) {
      if (j === i) continue;
      s += samples[j].dist;
      s2 += samples[j].dist * samples[j].dist;
      n++;
    }
    const mean = n ? s / n : 0;
    const sd = n ? Math.sqrt(Math.max(0, s2 / n - mean * mean)) : 0;
    if (d < mean + k * sd && d < 0.6) continue;
    // local maximum within ±2 samples
    let isMax = true;
    for (let j = Math.max(1, i - 2); j <= Math.min(samples.length - 1, i + 2); j++) {
      if (j !== i && samples[j].dist > d) isMax = false;
    }
    if (!isMax) continue;
    const t = samples[i].t;
    if (t - lastCut < minScene) continue;
    cuts.push(t);
    lastCut = t;
  }
  return cuts;
}

export function scenesFromCuts(cuts: number[], duration: number): Interval[] {
  const out: Interval[] = [];
  let a = 0;
  for (const c of cuts) {
    if (c - a > 0.05 && c < duration) {
      out.push({ start: a, end: c });
      a = c;
    }
  }
  if (duration - a > 0.01) out.push({ start: a, end: duration });
  return out;
}

/** Attach mean motion / energy to scenes. */
export function annotateScenes(
  scenes: Interval[],
  motion: Array<{ t: number; m: number }>,
  energyMean: (a: number, b: number) => number,
): SceneInfo[] {
  let j = 0;
  return scenes.map((s) => {
    let sum = 0;
    let n = 0;
    while (j < motion.length && motion[j].t < s.start) j++;
    let k = j;
    while (k < motion.length && motion[k].t < s.end) {
      sum += motion[k].m;
      n++;
      k++;
    }
    return { ...s, motion: n ? Math.min(1, (sum / n) * 8) : 0, energy: energyMean(s.start, s.end) };
  });
}
