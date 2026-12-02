import { describe, expect, it } from 'vitest';
import { Resampler, TimeStretcher, concat } from '../../src/core/timeStretch';

function sine(sec: number, sr: number, f: number): Float32Array {
  const a = new Float32Array(Math.round(sec * sr));
  for (let i = 0; i < a.length; i++) a[i] = 0.5 * Math.sin((2 * Math.PI * f * i) / sr);
  return a;
}

/** Dominant frequency via zero crossings. */
function freq(a: Float32Array, sr: number): number {
  let z = 0;
  for (let i = 1; i < a.length; i++) if (a[i - 1] < 0 && a[i] >= 0) z++;
  return z / (a.length / sr);
}

function run(st: TimeStretcher, input: Float32Array, chunk = 4096): Float32Array {
  const out: Float32Array[] = [];
  for (let i = 0; i < input.length; i += chunk) out.push(st.push([input.subarray(i, i + chunk)])[0]);
  out.push(st.flush()[0]);
  return concat(out);
}

describe('TimeStretcher (WSOLA)', () => {
  for (const speed of [0.5, 1.5, 2]) {
    it(`speed ${speed}: duration scales, pitch stays`, () => {
      const sr = 48000;
      const input = sine(2, sr, 440);
      const out = run(new TimeStretcher(1, sr, speed), input);
      expect(Math.abs(out.length - input.length / speed) / (input.length / speed)).toBeLessThan(0.03);
      const mid = out.subarray(Math.floor(out.length * 0.1), Math.floor(out.length * 0.9));
      expect(Math.abs(freq(mid, sr) - 440)).toBeLessThan(15);
      // no blow-up from the overlap-add
      let peak = 0;
      for (const v of mid) peak = Math.max(peak, Math.abs(v));
      expect(peak).toBeLessThan(0.6);
      expect(peak).toBeGreaterThan(0.3);
    });
  }
  it('passes audio through at speed 1', () => {
    const st = new TimeStretcher(2, 44100, 1);
    const a = sine(0.1, 44100, 300);
    const out = st.push([a, a]);
    expect(out[0]).toEqual(a);
  });
});

describe('Resampler', () => {
  it('converts 44.1 kHz to 48 kHz keeping frequency', () => {
    const r = new Resampler(1, 44100, 48000);
    const input = sine(1, 44100, 1000);
    const parts: Float32Array[] = [];
    for (let i = 0; i < input.length; i += 1000) parts.push(r.push([input.subarray(i, i + 1000)])[0]);
    const out = concat(parts);
    expect(Math.abs(out.length - 48000)).toBeLessThan(5);
    expect(Math.abs(freq(out, 48000) - 1000)).toBeLessThan(5);
  });
});
