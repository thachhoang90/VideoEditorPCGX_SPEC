import { describe, expect, it } from 'vitest';
import { manualShort, type ManualInputs } from '../../src/core/manualShort';
import type { ManualShortParams } from '../../src/core/types';
import { nearest, quietPoints, snapEnd, snapStart } from '../../src/core/snap';

const base: ManualShortParams = { targetDuration: 20, segMin: 2, segMax: 5, mode: 'even', keepOrder: true, skipHead: 0, skipTail: 0, seed: 42 };

function inputs(): ManualInputs {
  const scenes = [0, 36, 72, 108, 144].map((s, i) => ({ start: s, end: s + 36, motion: 0.1 * (i + 1), energy: 0.5 }));
  const silences = [];
  for (let t = 1.5; t < 180; t += 3) silences.push({ start: t, end: t + 1.5 });
  const rate = 50;
  const data = new Uint8Array(180 * rate);
  for (let i = 0; i < data.length; i++) data[i] = (i / rate) % 3 < 1.5 ? 220 : 10;
  const motion = Array.from({ length: 180 * 3 }, (_, i) => ({ t: i / 3, m: i / 3 > 108 ? 0.08 : 0.01 }));
  return { duration: 180, scenes, silences, energy: { data, rate }, motion };
}

function total(segs: Array<{ start: number; end: number }>): number {
  return segs.reduce((s, x) => s + x.end - x.start, 0);
}

describe('manual short selection', () => {
  it('is deterministic for the same seed and parameters', () => {
    const a = manualShort(base, inputs());
    const b = manualShort(base, inputs());
    expect(a).toEqual(b);
    const c = manualShort({ ...base, seed: 43 }, inputs());
    expect(c).not.toEqual(a);
  });

  for (const mode of ['even', 'random', 'lively'] as const) {
    it(`hits the target duration exactly (${mode})`, () => {
      const segs = manualShort({ ...base, mode }, inputs());
      expect(Math.abs(total(segs) - 20)).toBeLessThan(0.002);
      // no overlap, ordered, never across a scene cut
      for (let i = 0; i < segs.length; i++) {
        const s = segs[i];
        expect(s.end).toBeGreaterThan(s.start);
        if (i > 0) expect(s.start).toBeGreaterThanOrEqual(segs[i - 1].end);
        const cut = [36, 72, 108, 144].find((c) => s.start < c && s.end > c);
        expect(cut).toBeUndefined();
      }
    });
  }

  it('spreads segments across the whole video in "even" mode', () => {
    const segs = manualShort({ ...base, targetDuration: 30 }, inputs());
    expect(segs[0].start).toBeLessThan(40);
    expect(segs[segs.length - 1].end).toBeGreaterThan(140);
  });

  it('prefers lively parts in "lively" mode', () => {
    const segs = manualShort({ ...base, mode: 'lively', targetDuration: 30 }, inputs());
    const lively = segs.filter((s) => s.start >= 108).reduce((a, s) => a + s.end - s.start, 0);
    expect(lively / total(segs)).toBeGreaterThan(0.5);
  });

  it('respects skipHead / skipTail and segment length bounds', () => {
    const segs = manualShort({ ...base, skipHead: 30, skipTail: 30 }, inputs());
    expect(segs[0].start).toBeGreaterThanOrEqual(30);
    expect(segs[segs.length - 1].end).toBeLessThanOrEqual(150);
    for (const s of segs.slice(0, -1)) {
      expect(s.end - s.start).toBeGreaterThanOrEqual(1);
      expect(s.end - s.start).toBeLessThanOrEqual(5 * 1.2 + 1e-9);
    }
  });

  it('can shuffle the order when keepOrder is off', () => {
    const segs = manualShort({ ...base, keepOrder: false, mode: 'random', targetDuration: 40 }, inputs());
    const sorted = segs.slice().sort((a, b) => a.start - b.start);
    expect(segs).not.toEqual(sorted);
  });

  it('returns nothing for a too-short range', () => {
    expect(manualShort({ ...base, skipHead: 100, skipTail: 80 }, inputs())).toEqual([]);
  });
});

describe('cut-point snapping', () => {
  const words = [
    { text: 'xin', start: 1.0, end: 1.3 },
    { text: 'chào', start: 1.35, end: 1.8 },
    { text: 'các', start: 3.0, end: 3.2 },
    { text: 'bạn', start: 3.25, end: 3.6 },
  ];
  it('snaps to word boundaries with padding, never into neighbours', () => {
    expect(snapStart(2.9, { words })).toBeCloseTo(2.85);
    expect(snapEnd(1.7, { words })).toBeCloseTo(1.95);
    // padding limited by the previous/next word
    expect(snapStart(1.36, { words })).toBeCloseTo(1.3);
    expect(snapEnd(1.25, { words })).toBeCloseTo(1.35);
  });
  it('falls back to silences, then leaves the time alone', () => {
    const silences = [{ start: 5, end: 6 }];
    expect(snapStart(6.3, { silences })).toBeCloseTo(5.85);
    expect(snapEnd(4.8, { silences })).toBeCloseTo(5.15);
    expect(snapStart(50, { silences })).toBe(50);
  });
  it('finds nearest quiet points', () => {
    const q = quietPoints([{ start: 2, end: 3 }]);
    expect(q).toEqual([2, 2.5, 3]);
    expect(nearest(q, 2.6, 0.5)).toBe(2.5);
    expect(nearest(q, 9, 0.5)).toBe(9);
  });
});
