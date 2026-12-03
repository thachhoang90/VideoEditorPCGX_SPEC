import { describe, expect, it } from 'vitest';
import { estimateFlow, flowAt, morphGray, morphVerdict } from '../../src/core/flow';

/** Deterministic texture: smooth blobs, so block matching has something to hold on to. */
function texture(seed: number, ox = 0, oy = 0): (x: number, y: number) => number {
  return (x, y) => {
    const X = x - ox;
    const Y = y - oy;
    return 128 + 50 * Math.sin(X * 0.21 + seed) * Math.cos(Y * 0.17 - seed) + 40 * Math.sin((X + Y) * 0.09 + seed * 2);
  };
}

function frame(w: number, h: number, sq: { x: number; y: number; s: number }): Uint8Array {
  const bg = texture(1);
  const fg = texture(4, sq.x, sq.y);
  const out = new Uint8Array(w * h);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const inside = x >= sq.x && x < sq.x + sq.s && y >= sq.y && y < sq.y + sq.s;
      out[y * w + x] = Math.max(0, Math.min(255, Math.round(inside ? fg(x, y) : bg(x, y) * 0.6)));
    }
  return out;
}

describe('optical flow (morph cut)', () => {
  const w = 120;
  const h = 200;
  const a = frame(w, h, { x: 30, y: 60, s: 50 });
  const b = frame(w, h, { x: 37, y: 64, s: 50 }); // the "head" moved 7 px right, 4 px down

  it('finds the motion of the moving block and none on the still background', () => {
    const f = estimateFlow(a, b, w, h);
    const inside = flowAt(f, 55, 85);
    expect(inside.x).toBeGreaterThan(5.5);
    expect(inside.x).toBeLessThan(8.5);
    expect(inside.y).toBeGreaterThan(2.5);
    expect(inside.y).toBeLessThan(5.5);
    const bg = flowAt(f, 100, 180);
    expect(Math.abs(bg.x)).toBeLessThan(1);
    expect(Math.abs(bg.y)).toBeLessThan(1);
    expect(f.err1).toBeLessThan(f.err0 * 0.6);
    expect(morphVerdict(f)).toBe('morph');
  });

  it('the half-way morph puts the block half-way (not a double image)', () => {
    const f = estimateFlow(a, b, w, h);
    const mid = morphGray(a, b, w, h, f, 0.5);
    const want = frame(w, h, { x: 33.5, y: 62, s: 50 });
    // compare inside the block area, away from its edges
    let err = 0;
    let n = 0;
    for (let y = 70; y < 105; y++)
      for (let x = 42; x < 78; x++) {
        err += Math.abs(mid[y * w + x] - want[y * w + x]);
        n++;
      }
    let cross = 0;
    for (let y = 70; y < 105; y++) for (let x = 42; x < 78; x++) cross += Math.abs(Math.round((a[y * w + x] + b[y * w + x]) / 2) - want[y * w + x]);
    expect(err / n).toBeLessThan(cross / n);
    // ends match the two frames
    const s0 = morphGray(a, b, w, h, f, 0);
    const s1 = morphGray(a, b, w, h, f, 1);
    expect(s0[90 * w + 50]).toBe(a[90 * w + 50]);
    expect(s1[90 * w + 50]).toBe(b[90 * w + 50]);
  });

  it('two different shots are cross-faded, identical frames need nothing', () => {
    const other = new Uint8Array(w * h).map((_, i) => ((i * 2654435761) >>> 24) & 255);
    expect(morphVerdict(estimateFlow(a, other, w, h))).toBe('dissolve');
    expect(morphVerdict(estimateFlow(a, a, w, h))).toBe('same');
  });
});
