// 2.4 D — tiếng hiệu ứng tạo bằng thuật toán: độ dài, không vượt 0 dBFS,
// không lệch DC, cùng seed cùng mẫu, whoosh/swoosh quét phổ đúng chiều.
import { describe, expect, it } from 'vitest';
import { SFX_PEAK, synthSfx, sfxSamples } from '../../src/audio/sfxSynth';
import { genSound, SFX_KINDS, SFX_INFO } from '../../src/core/sfx';

const RATE = 48000;

/** Radix-2 FFT magnitude of a Hann-windowed frame (n a power of 2). */
function spectrum(x: Float32Array, at: number, n: number): Float64Array {
  const re = new Float64Array(n);
  const im = new Float64Array(n);
  for (let i = 0; i < n; i++) re[i] = (x[at + i] ?? 0) * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (n - 1)));
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      [re[i], re[j]] = [re[j], re[i]];
      [im[i], im[j]] = [im[j], im[i]];
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const a = (-2 * Math.PI) / len;
    for (let i = 0; i < n; i += len) {
      for (let k = 0; k < len / 2; k++) {
        const wr = Math.cos(a * k);
        const wi = Math.sin(a * k);
        const ur = re[i + k];
        const ui = im[i + k];
        const vr = re[i + k + len / 2] * wr - im[i + k + len / 2] * wi;
        const vi = re[i + k + len / 2] * wi + im[i + k + len / 2] * wr;
        re[i + k] = ur + vr;
        im[i + k] = ui + vi;
        re[i + k + len / 2] = ur - vr;
        im[i + k + len / 2] = ui - vi;
      }
    }
  }
  const mag = new Float64Array(n / 2);
  for (let i = 0; i < n / 2; i++) mag[i] = Math.hypot(re[i], im[i]);
  return mag;
}

/** Spectral centroid (Hz) averaged over the frames of [u0, u1) of the sound. */
function centroid(x: Float32Array, u0: number, u1: number): number {
  const n = 1024;
  let num = 0;
  let den = 0;
  for (let at = Math.round(u0 * x.length); at + n <= Math.round(u1 * x.length); at += n / 2) {
    const m = spectrum(x, at, n);
    for (let k = 1; k < m.length; k++) {
      const p = m[k] * m[k];
      num += p * ((k * RATE) / n);
      den += p;
    }
  }
  return num / den;
}

describe('tiếng hiệu ứng tạo bằng thuật toán', () => {
  for (const kind of SFX_KINDS) {
    it(`${kind}: độ dài đúng, đỉnh ≤ 0 dBFS (= ${SFX_PEAK}), không DC, không NaN, mép không bật`, () => {
      for (const seed of [1, 2, 77]) {
        for (const len of [SFX_INFO[kind].minLen, SFX_INFO[kind].len, SFX_INFO[kind].maxLen]) {
          const s = genSound(kind, { seed, len });
          const x = synthSfx(s, RATE);
          expect(x.length).toBe(Math.round(s.len * RATE));
          let peak = 0;
          let sum = 0;
          let sq = 0;
          for (const v of x) {
            expect(Number.isFinite(v)).toBe(true);
            peak = Math.max(peak, Math.abs(v));
            sum += v;
            sq += v * v;
          }
          expect(peak).toBeLessThanOrEqual(1);
          expect(peak).toBeCloseTo(SFX_PEAK, 3);
          // DC < 0,1 % of the peak; there is sound (RMS > −45 dBFS)
          expect(Math.abs(sum / x.length)).toBeLessThan(1e-3 * peak);
          expect(10 * Math.log10(sq / x.length)).toBeGreaterThan(-45);
          // starts and ends at zero (fades: no click when cut there)
          expect(Math.abs(x[0])).toBeLessThan(1e-3);
          expect(Math.abs(x[x.length - 1])).toBeLessThan(1e-3);
        }
      }
    });
  }

  it('cùng seed → cùng mẫu (từng mẫu); seed khác → tiếng khác; tỉ lệ mẫu khác vẫn cùng độ dài theo giây', () => {
    for (const kind of SFX_KINDS) {
      const a = synthSfx(genSound(kind, { seed: 5 }), RATE);
      const b = synthSfx(genSound(kind, { seed: 5 }), RATE);
      expect(b).toEqual(a);
      const c = synthSfx(genSound(kind, { seed: 6 }), RATE);
      let diff = 0;
      for (let i = 0; i < Math.min(a.length, c.length); i++) diff += Math.abs(a[i] - c[i]);
      expect(diff / a.length).toBeGreaterThan(1e-3);
      const d = synthSfx(genSound(kind, { seed: 5 }), 44100);
      expect(d.length / 44100).toBeCloseTo(a.length / RATE, 3);
    }
    // the cache returns the same samples as a fresh synthesis
    const s = genSound('pop', { seed: 9 });
    expect(sfxSamples(s, RATE)).toEqual(synthSfx(s, RATE));
    expect(sfxSamples(s, RATE)).toBe(sfxSamples(s, RATE));
  });

  it('whoosh và swoosh lên: trọng tâm phổ đi lên; swoosh xuống: đi xuống', () => {
    for (const seed of [1, 3, 8]) {
      const w = synthSfx(genSound('whoosh', { seed, len: 0.8 }), RATE);
      const w0 = centroid(w, 0.1, 0.35);
      const w1 = centroid(w, 0.6, 0.85);
      expect(w1).toBeGreaterThan(w0 * 1.3);
      const up = synthSfx(genSound('swoosh-up', { seed, len: 0.6 }), RATE);
      expect(centroid(up, 0.6, 0.9)).toBeGreaterThan(centroid(up, 0.1, 0.4) * 1.5);
      const dn = synthSfx(genSound('swoosh-down', { seed, len: 0.6 }), RATE);
      expect(centroid(dn, 0.6, 0.9)).toBeLessThan(centroid(dn, 0.1, 0.4) / 1.5);
    }
  });

  it('độ sáng: cao hơn → trọng tâm phổ cao hơn', () => {
    for (const kind of ['whoosh', 'pop', 'ding'] as const) {
      const dark = synthSfx(genSound(kind, { seed: 2, bright: 0 }), RATE);
      const bright = synthSfx(genSound(kind, { seed: 2, bright: 1 }), RATE);
      expect(centroid(bright, 0, 1)).toBeGreaterThan(centroid(dark, 0, 1));
    }
  });
});
