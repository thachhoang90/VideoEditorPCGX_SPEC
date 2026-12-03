import { describe, expect, it } from 'vitest';
import { applyCuts, detectCuts, mergeCuts, phraseOverlap, snapToWords } from '../../src/core/speechCleanup';
import { newProject } from '../../src/core/project';
import { mainClips, makeClip, setMagnetic, withMainClips } from '../../src/core/timeline';
import type { TranscriptWord } from '../../src/core/types';

/** Words from "text@start" with 0.3 s length each. */
function W(spec: string): TranscriptWord[] {
  return spec
    .trim()
    .split(/\s+/)
    .map((tok) => {
      const [text, t] = tok.split('@');
      const s = Number(t);
      return { text: text.replace(/_/g, ' '), start: s, end: Math.round((s + 0.3) * 1000) / 1000 };
    });
}

describe('speech cleanup (Tối ưu video có thoại)', () => {
  it('cuts long pauses but keeps breathing room, plus leading / trailing silence', () => {
    const words = W('xin@1 chào@1.35 các@1.7 bạn.@2.05 hôm@4 nay@4.35');
    const cuts = detectCuts(words, 8);
    expect(cuts.map((c) => [c.reason, c.start, c.end])).toEqual([
      ['silence', 0, 0.85],
      ['silence', 2.5, 3.85],
      ['silence', 4.8, 8],
    ]);
  });

  it('removes filler sounds and isolated "à"', () => {
    const words = W('hôm@0 nay@0.35 ừm@0.7 chúng@1.05 ta@1.4 à@2.0 học@2.6');
    const cuts = detectCuts(words, 3, { silence: false, fillers: true, repeats: true, retakes: true, maxPause: 0.6, pad: 0.15 });
    expect(cuts.map((c) => [c.reason, c.text])).toEqual([
      ['filler', 'ừm'],
      ['filler', 'à'],
    ]);
  });

  it('removes immediate repeats and stutters, keeping the last occurrence', () => {
    const words = W('tôi@0 tôi@0.35 muốn@0.7 nói@1.05 cái@1.4 này@1.75 cái@2.1 này@2.45 nhé@2.8');
    const cuts = detectCuts(words, 3.2, { silence: false, fillers: true, repeats: true, retakes: false, maxPause: 0.6, pad: 0.15 });
    expect(cuts.map((c) => [c.reason, c.text, c.start, c.end])).toEqual([
      ['repeat', 'tôi', 0, 0.35],
      ['repeat', 'cái này', 1.4, 2.1],
    ]);
  });

  it('drops a retake and keeps the last take (false start too)', () => {
    // take 1 (false start) … take 2 (complete)
    const words = W('bài@0 học@0.35 đầu@0.7 tiên@1.05 bài@2 học@2.35 đầu@2.7 tiên@3.05 là@3.4 giữ@3.75 ấm.@4.1');
    const cuts = detectCuts(words, 4.5, { silence: false, fillers: true, repeats: true, retakes: true, maxPause: 0.6, pad: 0.15 });
    expect(cuts).toEqual([{ start: 0, end: 2, reason: 'retake', text: 'bài học đầu tiên', by: 'local' }]);
    expect(phraseOverlap(['a', 'b', 'c'], ['a', 'x', 'b', 'c'])).toBe(1);
  });

  it('merges overlapping cuts with the most specific reason and snaps to words', () => {
    const merged = mergeCuts(
      [
        { start: 1, end: 2, reason: 'silence' },
        { start: 1.9, end: 2.5, reason: 'filler', text: 'ừm' },
        { start: 5, end: 6, reason: 'retake' },
      ],
      10,
    );
    // the filler keeps its range, the pause keeps only what is left around it
    expect(merged.map((c) => [c.reason, c.start, c.end])).toEqual([
      ['silence', 1, 1.9],
      ['filler', 1.9, 2.5],
      ['retake', 5, 6],
    ]);
    const words = W('một@0 hai@0.4 ba@0.8');
    expect(snapToWords([{ start: 0.45, end: 0.6, reason: 'stumble' }], words)[0]).toMatchObject({ start: 0.4, end: 0.7 });
  });

  it('removes the cuts from the main track and closes the holes inside each clip', () => {
    let d = newProject('t');
    d.source = { name: 'a.mp4', size: 1, duration: 100, hash1mb: 'x', width: 1920, height: 1080, fps: 30, videoCodec: 'avc', audioCodec: 'aac', hasAudio: true };
    d = withMainClips(d, [makeClip(0, 10, { id: 'A' }), makeClip(20, 30, { id: 'B', start: 15 })]);
    const r = applyCuts(d, [
      { start: 2, end: 3, reason: 'silence' },
      { start: 25, end: 26, reason: 'filler' },
    ]);
    expect(r.removed).toBe(2);
    // A → [0,2] + [3,10]; the 5 s gap before B is kept; B → [20,25] + [26,30]
    expect(mainClips(r.doc).map((c) => [c.sourceStart, c.sourceEnd, c.start])).toEqual([
      [0, 2, 0],
      [3, 10, 2],
      [20, 25, 14],
      [26, 30, 19],
    ]);
    expect(mainClips(r.doc)[0].id).toBe('A');
    const m = applyCuts(setMagnetic(d, true), [{ start: 2, end: 3, reason: 'silence' }]);
    expect(mainClips(m.doc).map((c) => c.start)).toEqual([0, 2, 9]);
  });
});
