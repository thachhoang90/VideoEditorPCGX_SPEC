import { describe, expect, it } from 'vitest';
import { AudioAccumulator, detectSilences, estimateSpeech } from '../../src/core/audioAnalysis';
import { detectCuts, histDistance, motionBetween, rgbHistogram, scenesFromCuts } from '../../src/core/vision';

function tone(seconds: number, sr: number, fn: (t: number) => number): Float32Array {
  const a = new Float32Array(Math.round(seconds * sr));
  for (let i = 0; i < a.length; i++) a[i] = fn(i / sr);
  return a;
}

describe('audio analysis', () => {
  it('finds beep/silence alternation', () => {
    const sr = 48000;
    const acc = new AudioAccumulator(50);
    const data = tone(12, sr, (t) => (t % 3 < 1.5 ? 0.5 * Math.sin(2 * Math.PI * 880 * t) : 0));
    // push in uneven chunks
    for (let i = 0; i < data.length; i += 1024) acc.push(data.subarray(i, i + 1024), sr, i / sr);
    const { energy, peaks } = acc.finish(12);
    expect(energy.length).toBe(600);
    expect(Math.max(...peaks)).toBeGreaterThan(120);
    const sil = detectSilences(energy, 50);
    expect(sil.length).toBe(4);
    expect(sil[0].start).toBeCloseTo(1.5, 1);
    expect(sil[0].end).toBeCloseTo(3, 1);
    expect(estimateSpeech(energy, 50).speechLikely).toBe(false);
  });

  it('estimates speech-like syllabic modulation', () => {
    const sr = 16000;
    const acc = new AudioAccumulator(50);
    // 4.5 Hz amplitude modulation of noise-like signal, like syllables
    let seed = 1;
    const noise = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1;
    const data = tone(20, sr, (t) => noise() * 0.3 * (0.5 + 0.5 * Math.sin(2 * Math.PI * 4.5 * t)) ** 2);
    acc.push(data, sr, 0);
    const { energy } = acc.finish(20);
    expect(estimateSpeech(energy, 50).speechLikely).toBe(true);
  });
});

describe('scene and motion detection', () => {
  function frame(w: number, h: number, bg: [number, number, number], box?: { x: number; color: [number, number, number] }) {
    const a = new Uint8ClampedArray(w * h * 4);
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const i = (y * w + x) * 4;
        const inBox = box && x >= box.x && x < box.x + 20 && y >= 20 && y < 50;
        const c = inBox ? box!.color : bg;
        a[i] = c[0];
        a[i + 1] = c[1];
        a[i + 2] = c[2];
        a[i + 3] = 255;
      }
    return a;
  }

  it('detects a hard cut by histogram distance', () => {
    const a = rgbHistogram(frame(64, 36 * 2, [30, 40, 60], { x: 5, color: [250, 90, 50] }));
    const b = rgbHistogram(frame(64, 72, [30, 40, 60], { x: 10, color: [250, 90, 50] }));
    const c = rgbHistogram(frame(64, 72, [60, 40, 20], { x: 10, color: [50, 190, 250] }));
    expect(histDistance(a, b)).toBeLessThan(0.05);
    expect(histDistance(b, c)).toBeGreaterThan(0.8);
    const samples = Array.from({ length: 60 }, (_, i) => ({ t: i / 10, dist: i === 30 ? 0.9 : 0.01 + (i % 3) * 0.005 }));
    const cuts = detectCuts(samples);
    expect(cuts).toEqual([3]);
    expect(scenesFromCuts(cuts, 6)).toEqual([
      { start: 0, end: 3 },
      { start: 3, end: 6 },
    ]);
  });

  it('locates the moving block by frame difference', () => {
    const w = 100;
    const h = 60;
    const g = (x: number) => {
      const f = frame(w, h, [20, 20, 20], { x, color: [240, 240, 240] });
      const out = new Uint8Array(w * h);
      for (let i = 0; i < w * h; i++) out[i] = f[i * 4];
      return out;
    };
    const m = motionBetween(g(30), g(40), w, h);
    // union of both box positions spans x 30..60 → centre ≈ 45 / 100
    expect(m.x).not.toBeNull();
    expect(m.x!).toBeGreaterThan(0.35);
    expect(m.x!).toBeLessThan(0.55);
    expect(m.y!).toBeCloseTo(35 / 60, 1);
    expect(motionBetween(g(30), g(30), w, h).x).toBeNull();
  });
});
