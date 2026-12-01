import { describe, expect, it } from 'vitest';
import { baseCropSize, cropCenter, cropRect, frameLayout, interpolateKeyframes } from '../../src/core/crop';
import { makeClip } from '../../src/core/timeline';
import { defaultExportName, normaliseFps, outputSize, safeFileName } from '../../src/core/exportSettings';

describe('crop geometry', () => {
  it('computes the largest crop of an aspect', () => {
    const b = baseCropSize(1920, 1080, 9, 16);
    expect(b.h).toBe(1080);
    expect(b.w).toBeCloseTo(607.5);
    const wide = baseCropSize(1920, 1080, 21, 9);
    expect(wide.w).toBe(1920);
    expect(wide.h).toBeCloseTo(822.86, 1);
  });

  it('clamps the crop inside the frame', () => {
    const r = cropRect(1920, 1080, { w: 9, h: 16 }, 1, 0, 0.5);
    expect(r.x).toBe(0);
    const r2 = cropRect(1920, 1080, { w: 9, h: 16 }, 1, 1, 0.5);
    expect(r2.x + r2.w).toBeCloseTo(1920);
    const z = cropRect(1920, 1080, { w: 9, h: 16 }, 2, 0.5, 0.5);
    expect(z.h).toBe(540);
    expect(z.y).toBe(270);
  });

  it('interpolates keyframes linearly and holds at the ends', () => {
    const k = [
      { t: 0, x: 0.2, y: 0.5 },
      { t: 10, x: 0.8, y: 0.5 },
    ];
    expect(interpolateKeyframes(k, -1)?.x).toBe(0.2);
    expect(interpolateKeyframes(k, 5)?.x).toBeCloseTo(0.5);
    expect(interpolateKeyframes(k, 20)?.x).toBe(0.8);
    expect(interpolateKeyframes([], 1)).toBeNull();
  });

  it('resolves the crop centre per mode', () => {
    const auto = [{ t: 0, x: 0.9, y: 0.5 }];
    const c = makeClip(0, 10);
    expect(cropCenter(c, 1, auto).x).toBe(0.9);
    expect(cropCenter({ ...c, crop: { ...c.crop, mode: 'center' } }, 1, auto).x).toBe(0.5);
    expect(cropCenter({ ...c, crop: { mode: 'manual', zoom: 1, keyframes: [{ t: 0, x: 0.1, y: 0.4 }] } }, 1, auto)).toEqual({ x: 0.1, y: 0.4 });
  });

  it('lays out fit + blur with the whole frame inside the output', () => {
    const c = { ...makeClip(0, 10), crop: { mode: 'fit-blur' as const, zoom: 1, keyframes: [] } };
    const l = frameLayout(1920, 1080, { w: 9, h: 16 }, c, 0, [], 1080, 1920);
    expect(l.kind).toBe('fit');
    if (l.kind === 'fit') {
      expect(l.fg.w).toBeCloseTo(1080);
      expect(l.fg.h).toBeCloseTo(607.5);
      expect(l.fg.y).toBeCloseTo((1920 - 607.5) / 2);
    }
  });
});

describe('export settings', () => {
  it('sizes outputs by the short side', () => {
    expect(outputSize({ w: 9, h: 16 }, '720', 1920, 1080)).toEqual({ width: 720, height: 1280 });
    expect(outputSize({ w: 9, h: 16 }, '1080', 1920, 1080)).toEqual({ width: 1080, height: 1920 });
    expect(outputSize({ w: 3, h: 4 }, '720', 1920, 1080)).toEqual({ width: 720, height: 960 });
    expect(outputSize({ w: 3, h: 4 }, '1080', 1920, 1080)).toEqual({ width: 1080, height: 1440 });
    // free ratio, rounded to even numbers
    expect(outputSize({ w: 2, h: 3 }, '1080', 1920, 1080)).toEqual({ width: 1080, height: 1620 });
    expect(outputSize({ w: 5, h: 7.3 }, '720', 1920, 1080)).toEqual({ width: 720, height: 1052 });
    // native crop size of a 1080p source
    expect(outputSize({ w: 9, h: 16 }, 'source', 1920, 1080)).toEqual({ width: 608, height: 1080 });
  });

  it('builds the default file name', () => {
    expect(defaultExportName('Dự án: số 1', { w: 9, h: 16 }, 29.6)).toBe('Dự án_ số 1_9x16_30s.mp4');
    expect(safeFileName('a/b\\c*?')).toBe('a_b_c__');
  });

  it('normalises measured frame rates', () => {
    expect(normaliseFps(30)).toBe(30);
    expect(normaliseFps(29.97)).toBeCloseTo(30000 / 1001);
    expect(normaliseFps(59.94)).toBeCloseTo(60000 / 1001);
    expect(normaliseFps(23.5)).toBe(23.5);
  });
});
