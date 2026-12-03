import { describe, expect, it } from 'vitest';
import { DEFAULT_CLEANUP, detectCuts, quietest, refineCuts, speechEdge, speechThreshold, type EnergyEnvelope } from '../../src/core/speechCleanup';
import { dbToByte } from '../../src/core/audioAnalysis';
import type { TranscriptWord } from '../../src/core/types';

function W(spec: string, len = 0.3): TranscriptWord[] {
  return spec
    .trim()
    .split(/\s+/)
    .map((tok) => {
      const [text, t] = tok.split('@');
      const s = Number(t);
      return { text, start: s, end: Math.round((s + len) * 1000) / 1000 };
    });
}

/** 100 values / s: -70 dB background, -20 dB where speech really is. */
function env(duration: number, speech: Array<[number, number]>, dips: Array<[number, number]> = []): EnergyEnvelope {
  const n = Math.round(duration * 100);
  const e = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    const t = (i + 0.5) / 100;
    const inSpeech = speech.some(([a, b]) => t >= a && t < b);
    const inDip = dips.some(([a, b]) => t >= a && t < b);
    e[i] = dbToByte(inSpeech && !inDip ? -20 : -70);
  }
  return { rate: 100, energy: e };
}

describe('cut edges on the audio (2.3.8)', () => {
  it('threshold, speech edges and the quietest point', () => {
    const e = env(4, [[1, 2]]);
    expect(speechThreshold(e)).toBeLessThan(-40);
    expect(speechEdge(e, 1.8, 1, -50)).toBeCloseTo(2, 1);
    expect(speechEdge(e, 1.2, -1, -50)).toBeCloseTo(1, 1);
    // never walks further than 0,35 s (a long note is not a word tail)
    expect(speechEdge(e, 1.2, 1, -50)).toBeCloseTo(1.55, 1);
    expect(quietest(e, 1.8, 2.2, 1.9)).toBeGreaterThanOrEqual(2);
  });

  it('a silence cut never eats a word onset the transcript timed late', () => {
    // transcript: "b" starts at 3.0, the voice really starts at 2.8
    const words = W('a@1 b@3');
    const e = env(5, [
      [1, 1.3],
      [2.8, 3.3],
    ]);
    const raw = detectCuts(words, 5, DEFAULT_CLEANUP);
    const mid = raw.find((c) => c.start > 1 && c.end < 3)!;
    expect(mid.end).toBeCloseTo(2.85, 2);
    const ref = refineCuts(raw, words, 5, DEFAULT_CLEANUP, e);
    const m2 = ref.find((c) => c.start > 1 && c.end < 3)!;
    expect(m2.end).toBeLessThanOrEqual(2.77);
    expect(m2.start).toBeGreaterThanOrEqual(1.3);
  });

  it('skips silences shorter than minCut and removes speech-free slivers between cuts', () => {
    const words = W('a@1 b@1.6 ừm@2.4 c@2.75');
    const raw = [
      { start: 1.9, end: 2.15, reason: 'silence' as const }, // 0,25 s < minCut
      { start: 2.4, end: 2.7, reason: 'filler' as const, text: 'ừm' },
      { start: 2.75 + 0.3 + 0.15, end: 4.2, reason: 'silence' as const },
    ];
    const ref = refineCuts(raw, words, 5, { ...DEFAULT_CLEANUP, minCut: 0.3, minKeep: 0.35 }, null);
    expect(ref.some((c) => c.reason === 'silence' && c.start < 2.2)).toBe(false);
    expect(ref.some((c) => c.reason === 'filler')).toBe(true);

    // two cuts with only 0,2 s of silence between them become one stretch
    const words2 = W('x@0.5 y@3');
    const r2 = refineCuts(
      [
        { start: 1.2, end: 1.6, reason: 'stumble' as const },
        { start: 1.8, end: 2.6, reason: 'silence' as const },
      ],
      words2,
      4,
      DEFAULT_CLEANUP,
      null,
    );
    const covered = (t: number) => r2.some((c) => t >= c.start && t < c.end);
    expect(covered(1.7)).toBe(true);
  });

  it('moves a filler cut edge to the quietest point next to it', () => {
    const words = W('một@1 ừm@1.5 hai@2.1');
    // the "ừm" voice really runs 1.45–1.9; quiet gap 1.9–2.1
    const e = env(3, [
      [1, 1.3],
      [1.45, 1.9],
      [2.1, 2.4],
    ]);
    const ref = refineCuts([{ start: 1.5, end: 2.1, reason: 'filler', text: 'ừm' }], words, 3, DEFAULT_CLEANUP, e);
    expect(ref[0].start).toBeLessThan(1.46);
    expect(ref[0].start).toBeGreaterThanOrEqual(1.3);
    expect(ref[0].end).toBeLessThanOrEqual(2.1);
  });
});
