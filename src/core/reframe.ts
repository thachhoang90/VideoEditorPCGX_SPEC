// Auto-reframe: pick the subject per sample (face → person → motion →
// centre), smooth the path per scene and turn it into crop keyframes.
import type { CropKeyframe, Interval, SubjectSample } from './types';

export interface Box {
  /** Normalised centre and size (0..1 of frame width/height). */
  x: number;
  y: number;
  w: number;
  h: number;
  score: number;
}

export interface RawTrackSample {
  t: number;
  faces: Box[];
  /** null = person detector was not run on this sample. */
  persons: Box[] | null;
  motion: { x: number | null; y: number | null; amount: number } | null;
}

const PERSON_HOLD = 2.2; // seconds a person result stays valid (detector runs every 2 s)

/** Choose one subject per sample. Scenes reset the continuity memory. */
export function chooseSubjects(raw: RawTrackSample[], scenes: Interval[]): SubjectSample[] {
  const out: SubjectSample[] = [];
  let sceneIdx = 0;
  let prev: { x: number; y: number } | null = null;
  let lastPersons: { t: number; boxes: Box[] } | null = null;
  for (const s of raw) {
    while (sceneIdx < scenes.length - 1 && s.t >= scenes[sceneIdx].end) {
      sceneIdx++;
      prev = null;
      lastPersons = null;
    }
    const faces = s.faces.filter((f) => f.score >= 0.5 && f.w >= 0.015);
    let pick: { x: number; y: number } | null = null;
    let kind: SubjectSample['kind'] = 'c';
    let span = 0;
    if (faces.length) {
      const maxArea = Math.max(...faces.map((f) => f.w * f.h));
      const scored = faces.map((f) => {
        const area = f.w * f.h;
        const cont = prev && Math.abs(f.x - prev.x) < 0.08 && Math.abs(f.y - prev.y) < 0.1 ? 1.8 : 1;
        return { f, v: area * (0.5 + f.score) * cont };
      });
      scored.sort((a, b) => b.v - a.v);
      pick = { x: scored[0].f.x, y: scored[0].f.y };
      kind = 'f';
      const big = faces.filter((f) => f.w * f.h >= maxArea * 0.4);
      if (big.length >= 2) {
        span = Math.max(...big.map((f) => f.x + f.w / 2)) - Math.min(...big.map((f) => f.x - f.w / 2));
      }
    } else {
      if (s.persons) lastPersons = { t: s.t, boxes: s.persons.filter((p) => p.score >= 0.4) };
      const persons = lastPersons && s.t - lastPersons.t <= PERSON_HOLD ? lastPersons.boxes : [];
      if (persons.length) {
        const scored = persons.map((p) => {
          const cont = prev && Math.abs(p.x - prev.x) < 0.1 ? 1.6 : 1;
          return { p, v: p.w * p.h * (0.5 + p.score) * cont };
        });
        scored.sort((a, b) => b.v - a.v);
        const p = scored[0].p;
        // aim at the upper body / head region
        pick = { x: p.x, y: Math.max(p.y - p.h * 0.25, p.h / 4) };
        kind = 'p';
        const big = persons.filter((q) => q.w * q.h >= p.w * p.h * 0.4);
        if (big.length >= 2) span = Math.max(...big.map((q) => q.x + q.w / 2)) - Math.min(...big.map((q) => q.x - q.w / 2));
      } else if (s.motion && s.motion.x !== null && s.motion.y !== null && s.motion.amount > 0.0015) {
        pick = { x: s.motion.x, y: s.motion.y };
        kind = 'm';
      }
    }
    if (pick) prev = pick;
    out.push({
      t: s.t,
      x: pick ? round4(pick.x) : null,
      y: pick ? round4(pick.y) : null,
      kind,
      span: round4(span),
      motion: round4(s.motion?.amount ?? 0),
    });
  }
  return out;
}

export interface SmoothOptions {
  /** Dead zone as a fraction of frame width (spec: ~5 %). */
  deadZone: number;
  /** Max pan speed, fraction of frame width per second. */
  maxSpeed: number;
  /** Centred moving-average window in seconds. */
  window: number;
}

export const DEFAULT_SMOOTH: SmoothOptions = { deadZone: 0.05, maxSpeed: 0.35, window: 1.0 };

function fillGaps(v: Array<number | null>, fallback: number): number[] {
  const out = new Array<number>(v.length);
  let first = v.findIndex((x) => x !== null);
  if (first < 0) return out.fill(fallback);
  let last = v[first] as number;
  for (let i = 0; i < v.length; i++) {
    if (v[i] !== null) last = v[i] as number;
    out[i] = i < first ? (v[first] as number) : last;
  }
  first = 0;
  return out;
}

function median3(v: number[]): number[] {
  if (v.length < 3) return v.slice();
  const out = v.slice();
  for (let i = 1; i < v.length - 1; i++) {
    const a = v[i - 1];
    const b = v[i];
    const c = v[i + 1];
    out[i] = Math.max(Math.min(a, b), Math.min(Math.max(a, b), c));
  }
  return out;
}

/**
 * Zero-phase dead zone: a forward pass lags behind a moving subject by the
 * dead-zone width, a backward pass leads by the same amount; averaging both
 * keeps the jitter rejection without the constant lag (we analyse offline).
 */
function deadZoneZeroPhase(v: number[], dz: number): number[] {
  const fwd = deadZone(v, dz);
  const bwd = deadZone(v.slice().reverse(), dz).reverse();
  return fwd.map((x, i) => (x + bwd[i]) / 2);
}

function deadZone(v: number[], dz: number): number[] {
  if (!v.length) return v;
  const out = new Array<number>(v.length);
  let c = v[0];
  for (let i = 0; i < v.length; i++) {
    const d = v[i] - c;
    if (d > dz) c = v[i] - dz;
    else if (d < -dz) c = v[i] + dz;
    out[i] = c;
  }
  return out;
}

function movingAverage(v: number[], radius: number): number[] {
  if (radius <= 0 || v.length < 2) return v.slice();
  const out = new Array<number>(v.length);
  for (let i = 0; i < v.length; i++) {
    let s = 0;
    let n = 0;
    for (let j = Math.max(0, i - radius); j <= Math.min(v.length - 1, i + radius); j++) {
      s += v[j];
      n++;
    }
    out[i] = s / n;
  }
  return out;
}

function rateLimit(v: number[], t: number[], maxSpeed: number): number[] {
  if (!v.length) return v;
  const out = v.slice();
  for (let i = 1; i < v.length; i++) {
    const maxStep = maxSpeed * Math.max(1e-3, t[i] - t[i - 1]);
    const d = out[i] - out[i - 1];
    if (d > maxStep) out[i] = out[i - 1] + maxStep;
    else if (d < -maxStep) out[i] = out[i - 1] - maxStep;
  }
  return out;
}

export interface PathPoint {
  t: number;
  x: number;
  y: number;
}

/** Smooth the subject path scene by scene. Returns one point per sample. */
export function smoothPath(samples: SubjectSample[], scenes: Interval[], opts: SmoothOptions = DEFAULT_SMOOTH): PathPoint[][] {
  const result: PathPoint[][] = [];
  const sceneList = scenes.length ? scenes : [{ start: 0, end: Infinity }];
  let i = 0;
  for (const sc of sceneList) {
    const seg: SubjectSample[] = [];
    while (i < samples.length && samples[i].t < sc.end) {
      if (samples[i].t >= sc.start) seg.push(samples[i]);
      i++;
    }
    if (!seg.length) {
      result.push([]);
      continue;
    }
    const t = seg.map((s) => s.t);
    const dt = seg.length > 1 ? (t[t.length - 1] - t[0]) / (seg.length - 1) : 1;
    const radius = Math.max(0, Math.round(opts.window / 2 / Math.max(dt, 1e-3)));
    const process = (vals: Array<number | null>) => {
      let v = fillGaps(vals, 0.5);
      v = median3(v);
      v = deadZoneZeroPhase(v, opts.deadZone);
      v = movingAverage(v, radius);
      v = rateLimit(v, t, opts.maxSpeed);
      return v;
    };
    const xs = process(seg.map((s) => s.x));
    const ys = process(seg.map((s) => s.y));
    result.push(seg.map((s, k) => ({ t: s.t, x: clamp01(xs[k]), y: clamp01(ys[k]) })));
  }
  return result;
}

/** Ramer–Douglas–Peucker on (t, x, y) with a value tolerance. */
export function simplify(points: PathPoint[], eps: number): PathPoint[] {
  if (points.length <= 2) return points.slice();
  const keep = new Uint8Array(points.length);
  keep[0] = 1;
  keep[points.length - 1] = 1;
  const stack: Array<[number, number]> = [[0, points.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop()!;
    const pa = points[a];
    const pb = points[b];
    let maxD = 0;
    let idx = -1;
    for (let k = a + 1; k < b; k++) {
      const p = points[k];
      const u = pb.t === pa.t ? 0 : (p.t - pa.t) / (pb.t - pa.t);
      const ex = pa.x + (pb.x - pa.x) * u;
      const ey = pa.y + (pb.y - pa.y) * u;
      const d = Math.max(Math.abs(p.x - ex), Math.abs(p.y - ey));
      if (d > maxD) {
        maxD = d;
        idx = k;
      }
    }
    if (maxD > eps && idx > 0) {
      keep[idx] = 1;
      stack.push([a, idx], [idx, b]);
    }
  }
  return points.filter((_, k) => keep[k]);
}

/**
 * Keyframes for the whole video: simplified per scene, holding the last value
 * until each cut and jumping exactly at the cut (no pan across scene cuts).
 */
export function pathToKeyframes(paths: PathPoint[][], scenes: Interval[], eps = 0.004): CropKeyframe[] {
  const out: CropKeyframe[] = [];
  const sceneList = scenes.length ? scenes : [{ start: 0, end: Infinity }];
  paths.forEach((path, si) => {
    if (!path.length) return;
    const sc = sceneList[si];
    const simp = simplify(path, eps);
    const first = simp[0];
    const last = simp[simp.length - 1];
    if (first.t > sc.start + 1e-3) out.push(kf(sc.start, first.x, first.y));
    for (const p of simp) out.push(kf(p.t, p.x, p.y));
    if (Number.isFinite(sc.end) && last.t < sc.end - 2e-3) out.push(kf(sc.end - 1e-3, last.x, last.y));
  });
  return out;
}

/** Intervals where the significant subjects span wider than the crop for ≥ minDuration. */
export function wideIntervals(samples: SubjectSample[], cropWidth: number, minDuration: number): Interval[] {
  const out: Interval[] = [];
  let start: number | null = null;
  let lastT = 0;
  for (const s of samples) {
    const wide = s.span > cropWidth * 0.98;
    if (wide && start === null) start = s.t;
    if (!wide && start !== null) {
      if (lastT - start >= minDuration) out.push({ start, end: s.t });
      start = null;
    }
    lastT = s.t;
  }
  if (start !== null && lastT - start >= minDuration) out.push({ start, end: lastT });
  return out;
}

function kf(t: number, x: number, y: number): CropKeyframe {
  return { t: Math.round(t * 1000) / 1000, x: round4(x), y: round4(y) };
}

function clamp01(v: number): number {
  return Math.min(1, Math.max(0, v));
}

function round4(v: number): number {
  return Math.round(v * 10000) / 10000;
}
