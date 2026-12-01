// Cut-point snapping: to word boundaries (transcript) or quiet points
// (silences / local energy minima) so cuts don't land mid-speech.
import type { Interval, TranscriptWord } from './types';

/** Quiet points: silence edges and midpoints, plus local energy minima. */
export function quietPoints(silences: Interval[], energy?: { data: Uint8Array; rate: number }): number[] {
  const pts: number[] = [];
  for (const s of silences) {
    pts.push(s.start, (s.start + s.end) / 2, s.end);
  }
  if (energy && energy.data.length > 4) {
    const { data, rate } = energy;
    // local minima at ~10 Hz resolution, quieter than the 30th percentile
    const step = Math.max(1, Math.round(rate / 10));
    const sorted = Array.from(data).sort((a, b) => a - b);
    const p30 = sorted[Math.floor(sorted.length * 0.3)];
    const radius = Math.max(1, Math.round(rate * 0.25));
    for (let i = radius; i < data.length - radius; i += step) {
      const v = data[i];
      if (v > p30) continue;
      let isMin = true;
      for (let j = i - radius; j <= i + radius; j++) {
        if (data[j] < v) {
          isMin = false;
          break;
        }
      }
      if (isMin) pts.push(i / rate);
    }
  }
  pts.sort((a, b) => a - b);
  // dedupe
  const out: number[] = [];
  for (const p of pts) if (!out.length || p - out[out.length - 1] > 0.02) out.push(round3(p));
  return out;
}

/** Nearest point within maxShift of t (binary search); t itself if none. */
export function nearest(points: number[], t: number, maxShift: number): number {
  if (!points.length) return t;
  let lo = 0;
  let hi = points.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (points[mid] < t) lo = mid + 1;
    else hi = mid;
  }
  let best = t;
  let bestD = maxShift;
  for (const k of [lo - 1, lo, lo + 1]) {
    if (k < 0 || k >= points.length) continue;
    const d = Math.abs(points[k] - t);
    if (d <= bestD) {
      bestD = d;
      best = points[k];
    }
  }
  return best;
}

export interface SnapContext {
  words?: TranscriptWord[];
  silences?: Interval[];
  quiet?: number[];
}

export interface SnapOptions {
  /** Max distance (s) a cut may move. */
  maxShift: number;
  /** Padding (s) added before a start / after an end (spec: 0.1–0.2). */
  pad: number;
}

export const DEFAULT_SNAP: SnapOptions = { maxShift: 1.5, pad: 0.15 };

/**
 * Snap a segment start: to the nearest word start (then pad earlier, but not
 * into the previous word), otherwise to the end of the nearest silence.
 */
export function snapStart(t: number, ctx: SnapContext, o: SnapOptions = DEFAULT_SNAP): number {
  const words = ctx.words ?? [];
  if (words.length) {
    const i = nearestWordIndex(words, t, 'start');
    if (i >= 0 && Math.abs(words[i].start - t) <= o.maxShift) {
      const prevEnd = i > 0 ? words[i - 1].end : 0;
      const padded = Math.max(prevEnd, words[i].start - o.pad, 0);
      return round3(Math.min(words[i].start, padded));
    }
  }
  const sil = ctx.silences ?? [];
  if (sil.length) {
    const ends = sil.map((s) => s.end);
    const e = nearest(ends, t, o.maxShift);
    if (e !== t) return round3(Math.max(0, e - o.pad));
  }
  if (ctx.quiet?.length) return round3(nearest(ctx.quiet, t, Math.min(o.maxShift, 0.5)));
  return round3(t);
}

/** Snap a segment end: to the nearest word end (+pad, not into the next word), else silence start. */
export function snapEnd(t: number, ctx: SnapContext, o: SnapOptions = DEFAULT_SNAP, duration = Infinity): number {
  const words = ctx.words ?? [];
  if (words.length) {
    const i = nearestWordIndex(words, t, 'end');
    if (i >= 0 && Math.abs(words[i].end - t) <= o.maxShift) {
      const nextStart = i < words.length - 1 ? words[i + 1].start : duration;
      const padded = Math.min(nextStart, words[i].end + o.pad, duration);
      return round3(Math.max(words[i].end, padded));
    }
  }
  const sil = ctx.silences ?? [];
  if (sil.length) {
    const starts = sil.map((s) => s.start);
    const s = nearest(starts, t, o.maxShift);
    if (s !== t) return round3(Math.min(duration, s + o.pad));
  }
  if (ctx.quiet?.length) return round3(Math.min(duration, nearest(ctx.quiet, t, Math.min(o.maxShift, 0.5))));
  return round3(Math.min(duration, t));
}

function nearestWordIndex(words: TranscriptWord[], t: number, edge: 'start' | 'end'): number {
  let best = -1;
  let bestD = Infinity;
  // words are sorted by time: binary search then look around
  let lo = 0;
  let hi = words.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (words[mid][edge] < t) lo = mid + 1;
    else hi = mid;
  }
  for (let k = Math.max(0, lo - 2); k <= Math.min(words.length - 1, lo + 2); k++) {
    const d = Math.abs(words[k][edge] - t);
    if (d < bestD) {
      bestD = d;
      best = k;
    }
  }
  return best;
}

function round3(v: number): number {
  return Math.round(v * 1000) / 1000;
}
