import { describe, expect, it } from 'vitest';
import { chooseSubjects, pathToKeyframes, simplify, smoothPath, wideIntervals, type RawTrackSample } from '../../src/core/reframe';
import { interpolateKeyframes } from '../../src/core/crop';
import { mulberry32 } from '../../src/core/rng';
import type { SubjectSample } from '../../src/core/types';

const FPS = 3;
const opts = { deadZone: 0.05, maxSpeed: 0.35, window: 1 };

function series(dur: number, fn: (t: number) => number | null): SubjectSample[] {
  const out: SubjectSample[] = [];
  for (let i = 0; i <= dur * FPS; i++) {
    const t = i / FPS;
    const x = fn(t);
    out.push({ t, x, y: x === null ? null : 0.5, kind: x === null ? 'c' : 'm', span: 0, motion: 0.01 });
  }
  return out;
}

describe('reframe smoothing', () => {
  it('removes jitter inside the dead zone', () => {
    const rnd = mulberry32(7);
    const s = series(30, () => 0.5 + (rnd() - 0.5) * 0.06); // ±3 % noise
    const [path] = smoothPath(s, [{ start: 0, end: 30.5 }], opts);
    const xs = path.map((p) => p.x);
    expect(Math.max(...xs) - Math.min(...xs)).toBeLessThan(0.02);
  });

  it('jumps at scene cuts without panning across them', () => {
    const s = series(20, (t) => (t < 10 ? 0.2 : 0.8));
    const scenes = [
      { start: 0, end: 10 },
      { start: 10, end: 20.5 },
    ];
    const paths = smoothPath(s, scenes, opts);
    const kfs = pathToKeyframes(paths, scenes);
    expect(interpolateKeyframes(kfs, 9.99)!.x).toBeCloseTo(0.2, 3);
    expect(interpolateKeyframes(kfs, 10)!.x).toBeCloseTo(0.8, 3);
    // no intermediate value anywhere around the cut
    for (let t = 9; t < 11; t += 0.01) {
      const x = interpolateKeyframes(kfs, t)!.x;
      expect(x < 0.21 || x > 0.79).toBe(true);
    }
  });

  it('limits the pan speed inside a scene', () => {
    const s = series(10, (t) => (t < 3 ? 0.2 : 0.8));
    const [path] = smoothPath(s, [{ start: 0, end: 10.5 }], opts);
    for (let i = 1; i < path.length; i++) {
      const v = Math.abs(path[i].x - path[i - 1].x) / (path[i].t - path[i - 1].t);
      expect(v).toBeLessThanOrEqual(opts.maxSpeed + 1e-9);
    }
    expect(path[path.length - 1].x).toBeGreaterThan(0.7);
  });

  it('follows a moving subject within the dead zone plus lag', () => {
    const s = series(20, (t) => 0.2 + 0.03 * t); // 3 %/s
    const [path] = smoothPath(s, [{ start: 0, end: 20.5 }], opts);
    for (const p of path.slice(6)) {
      const truth = 0.2 + 0.03 * p.t;
      expect(Math.abs(p.x - truth)).toBeLessThan(0.07);
    }
  });

  it('fills gaps by holding the last known position', () => {
    const s = series(6, (t) => (t > 2 && t < 4 ? null : 0.7));
    const [path] = smoothPath(s, [{ start: 0, end: 6.5 }], opts);
    expect(path.every((p) => Math.abs(p.x - 0.7) < 1e-6)).toBe(true);
  });

  it('simplifies keyframes but keeps the shape', () => {
    const pts = Array.from({ length: 100 }, (_, i) => ({ t: i / 10, x: i < 50 ? 0.3 : 0.3 + (i - 50) * 0.005, y: 0.5 }));
    const simp = simplify(pts, 0.004);
    expect(simp.length).toBeLessThan(10);
    for (const p of pts) {
      const v = interpolateKeyframes(simp, p.t)!.x;
      expect(Math.abs(v - p.x)).toBeLessThanOrEqual(0.0041);
    }
  });
});

describe('subject choice', () => {
  const face = (x: number, w: number, score = 0.9) => ({ x, y: 0.4, w, h: w * 1.6, score });

  it('prefers faces, then persons, then motion, then centre', () => {
    const raw: RawTrackSample[] = [
      { t: 0, faces: [face(0.3, 0.1)], persons: null, motion: { x: 0.8, y: 0.5, amount: 0.05 } },
      { t: 1, faces: [], persons: [{ x: 0.6, y: 0.6, w: 0.2, h: 0.8, score: 0.8 }], motion: { x: 0.8, y: 0.5, amount: 0.05 } },
      { t: 3, faces: [], persons: [], motion: { x: 0.8, y: 0.5, amount: 0.05 } },
      { t: 4, faces: [], persons: [], motion: { x: null, y: null, amount: 0 } },
    ];
    const s = chooseSubjects(raw, [{ start: 0, end: 10 }]);
    expect(s.map((x) => x.kind)).toEqual(['f', 'p', 'm', 'c']);
    expect(s[1].x).toBeCloseTo(0.6);
    expect(s[3].x).toBeNull();
  });

  it('keeps the large stable face and flags two people far apart', () => {
    const raw: RawTrackSample[] = [];
    for (let i = 0; i < 15; i++) raw.push({ t: i / 3, faces: [face(0.15, 0.09), face(0.85, 0.1)], persons: null, motion: null });
    const s = chooseSubjects(raw, [{ start: 0, end: 10 }]);
    // continuity: once chosen, the same face stays selected
    expect(new Set(s.map((x) => x.x)).size).toBe(1);
    expect(s[0].span).toBeGreaterThan(0.6);
    const wide = wideIntervals(s, 0.316, 2);
    expect(wide.length).toBe(1);
    expect(wide[0].end - wide[0].start).toBeGreaterThanOrEqual(2);
  });
});
