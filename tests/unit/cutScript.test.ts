import { describe, expect, it } from 'vitest';
import { buildCutScript, diffWords, fmtT, parseCutScript, parseT, planFromScript } from '../../src/core/cutScript';
import { cuesToSrtText, parseSrtBlocks, planSrtEdit } from '../../src/core/srtEdit';
import { applyCuts, detectCuts, smoothJumpCuts, timelineRangesToCuts, isJumpCut, ALT_ZOOM } from '../../src/core/speechCleanup';
import { newProject } from '../../src/core/project';
import { clipDuration, mainClips, makeClip, withMainClips } from '../../src/core/timeline';
import { mapWordsToTimeline, wordsToCues } from '../../src/core/subtitles';
import type { CleanupLog, TranscriptWord } from '../../src/core/types';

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

// a talk: intro, a behind-the-scenes block (10–20 s), an answer with a filler
const words = W(
  'Xin@1 chào@1.35 quý@1.7 vị.@2.05 Hôm@2.6 nay@2.95 bàn@3.3 về@3.65 mắt.@4 ' +
    'cắt@10.5 lại@10.85 nhé@11.2 anh@11.55 ơi@11.9 ' +
    'Trẻ@20.2 sinh@20.55 non@20.9 ừm@21.6 cần@22.3 khám@22.65 lại.@23',
);
const DUR = 25;

function cleanedDoc() {
  const d0 = withMainClips({ ...newProject(), source: { name: 'C0487.MP4', size: 1, duration: DUR, hash1mb: 'x', width: 1920, height: 1080, fps: 25, videoCodec: 'avc1', audioCodec: 'mp4a', hasAudio: true } }, [makeClip(0, DUR)]);
  const cuts = [...detectCuts(words, DUR), { start: 10.4, end: 12.3, reason: 'offscript' as const, text: 'cắt lại nhé anh ơi', by: 'gemini' as const }];
  const merged = cuts.sort((a, b) => a.start - b.start);
  const r = applyCuts(d0, merged);
  const log: CleanupLog = { at: '', source: 'test', removed: r.removed, cuts: merged, sections: [{ start: 1, title: 'Mở đầu' }, { start: 20.2, title: 'Khám lại' }], topic: 'Khám mắt trẻ sinh non' };
  return { doc: { ...r.doc, cleanupLog: log }, log };
}

describe('time format of the cut script', () => {
  it('formats and reads mm:ss.d', () => {
    expect(fmtT(66.444)).toBe('01:06.44');
    expect(fmtT(3725.1)).toBe('1:02:05.10');
    expect(fmtT(59.999)).toBe('01:00.00');
    expect(parseT('01:06.4')).toBeCloseTo(66.4);
    expect(parseT('1:06,5')).toBeCloseTo(66.5);
    expect(parseT('1:02:05.1')).toBeCloseTo(3725.1);
    expect(parseT('abc')).toBeNull();
  });
});

describe('Tóm tắt kịch bản cắt', () => {
  it('lists the kept parts with their source range, the removed blocks and the text', () => {
    const { doc, log } = cleanedDoc();
    const text = buildCutScript({ name: 'C0487.MP4', topic: log.topic, sourceDuration: DUR, clips: mainClips(doc), words, log });
    expect(text).toContain('TÓM TẮT KỊCH BẢN CẮT: C0487.MP4');
    expect(text).toContain('Chủ đề: Khám mắt trẻ sinh non');
    expect(text).toMatch(/\[ĐOẠN 1 – Mở đầu \| Nguồn: 00:00\.85 - 00:04\.45\]/);
    expect(text).toContain('Xin chào quý vị.');
    expect(text).toMatch(/\[CẮT BỎ \| Nguồn: [\d:.]+ - [\d:.]+ \| Hậu trường/);
    expect(text).toContain('Khám lại');
    // the filler inside the answer is a small cut of that part
    expect(text).toMatch(/- Cắt 00:21\.\d\d-00:2\d\.\d\d · à \/ ừ \/ ừm/);
    expect(text).not.toMatch(/^.*ừm cần.*$/m);
  });

  it('round trip: an unchanged script gives the same clips back', () => {
    const { doc, log } = cleanedDoc();
    const text = buildCutScript({ name: 'x', sourceDuration: DUR, clips: mainClips(doc), words, log });
    const plan = planFromScript(parseCutScript(text), mainClips(doc), words, DUR);
    const a = mainClips(doc).map((c) => [c.sourceStart.toFixed(2), c.sourceEnd.toFixed(2)]);
    const b = plan.clips.map((c) => [c.sourceStart.toFixed(2), c.sourceEnd.toFixed(2)]);
    expect(b).toEqual(a);
    expect(plan.wordCuts).toEqual([]);
  });

  it('deleting a sentence cuts it; [GIỮ] brings a removed block back; deleting "- Cắt" keeps that piece', () => {
    const { doc, log } = cleanedDoc();
    const text = buildCutScript({ name: 'x', sourceDuration: DUR, clips: mainClips(doc), words, log });
    const edited = text
      .replace('Hôm nay bàn về mắt.\n', '')
      .replace(/\[CẮT BỎ (\| Nguồn: [\d:.]+ - [\d:.]+ \| Hậu trường)/, '[GIỮ $1')
      .replace(/^ {2}- Cắt 00:21.*\n/m, '');
    const plan = planFromScript(parseCutScript(edited), mainClips(doc), words, DUR);
    const covered = (t: number) => plan.clips.some((c) => t >= c.sourceStart && t < c.sourceEnd);
    expect(covered(3)).toBe(false); // "Hôm nay bàn về mắt." is gone
    expect(covered(1.2)).toBe(true);
    expect(covered(11)).toBe(true); // behind-the-scenes block restored
    expect(covered(21.7)).toBe(true); // "ừm" kept
    expect(plan.removedRanges.some((r) => r.start < 3 && r.end > 3)).toBe(true);
    // clips are back to back from 0
    let t = 0;
    for (const c of plan.clips) {
      expect(c.start).toBeCloseTo(t, 6);
      t += clipDuration(c);
    }
  });

  it('a changed word only corrects the subtitle text', () => {
    const d = diffWords(W('khám@1 mắt@1.3 trẻ@1.6 sinh@1.9 non@2.2'), ['khám mắt trẻ sơ sinh non']);
    expect(d.cuts).toEqual([]);
    const d2 = diffWords(W('khám@1 mắt@1.3 trẻ@1.6 sinh@1.9 non@2.2'), ['khám mắt sinh non']);
    expect(d2.cuts).toHaveLength(1);
    expect(d2.cuts[0].text).toBe('trẻ');
    const d3 = diffWords(W('oxi@1 trước@1.3'), ['oxy trước']);
    expect(d3.cuts).toEqual([]);
    expect([...d3.texts.values()]).toEqual(['oxy']);
  });

  it('rejects a part without a valid source range', () => {
    expect(() => parseCutScript('[ĐOẠN 1 | Nguồn: 00:10 - 00:05]\nabc')).toThrow(/mốc cuối/);
    expect(() => parseCutScript('[ĐOẠN 1]\nabc')).toThrow(/Nguồn/);
  });
});

describe('Phụ đề sau cắt (SRT)', () => {
  const tl = W('một@0 hai@0.4 ba.@0.8 bốn@2 năm@2.4 sáu.@2.8 bảy@4 tám@4.4');
  const cues = wordsToCues(tl, { maxCharsPerLine: 32 }).map((c, i) => ({ ...c, id: `s${i}` }));

  it('round trip without changes changes nothing', () => {
    const plan = planSrtEdit(cues, parseSrtBlocks(cuesToSrtText(cues)), tl);
    expect(plan.changed).toBe(false);
  });

  it('a deleted block cuts its speech, a deleted word cuts that word, a text fix only changes the text', () => {
    const srt = cuesToSrtText(cues);
    const blocks = parseSrtBlocks(srt);
    expect(blocks.map((b) => b.index)).toEqual([1, 2, 3]);
    const edited = srt
      .split('\n\n')
      .filter((b) => !b.startsWith('2\n'))
      .join('\n\n')
      .replace('một hai ba.', 'một ba.')
      .replace('bảy tám', 'Bảy tám!');
    const plan = planSrtEdit(cues, parseSrtBlocks(edited), tl);
    expect(plan.stats.deleted).toBe(1);
    expect(plan.stats.wordCuts).toBe(1);
    expect(plan.cutRanges.some((r) => r.start <= 2.05 && r.end >= 3)).toBe(true);
    expect(plan.cutRanges.some((r) => r.text === 'hai')).toBe(true);
    expect(plan.cues.find((c) => c.id === 's2')!.text).toBe('Bảy tám!');
  });

  it('timeline ranges cut only the clip they cover', () => {
    const d = withMainClips(newProject(), [makeClip(0, 5, { start: 0 }), makeClip(0, 5, { start: 5 })]);
    const cuts = timelineRangesToCuts(mainClips(d), [{ start: 6, end: 7 }]);
    expect(cuts).toHaveLength(1);
    const r = applyCuts(d, cuts);
    expect(mainClips(r.doc).map((c) => [c.sourceStart, c.sourceEnd])).toEqual([
      [0, 5],
      [0, 1],
      [2, 5],
    ]);
  });
});

describe('smoothing jump cuts', () => {
  it('puts a morph on every jump cut and alternates the framing for zoom-alt', () => {
    const d = withMainClips(newProject(), [makeClip(0, 2), makeClip(3, 5), makeClip(6, 8), makeClip(8, 10)]);
    const clips = mainClips(d);
    expect(isJumpCut(clips[0], clips[1])).toBe(true);
    expect(isJumpCut(clips[2], clips[3])).toBe(false); // continuous source
    const m = smoothJumpCuts(clips, 'morph', 0.24);
    expect(m.map((c) => c.transitionIn?.kind ?? '-')).toEqual(['-', 'morph', 'morph', '-']);
    const z = smoothJumpCuts(m, 'zoom-alt', 0.24);
    expect(z.map((c) => c.transitionIn?.kind ?? '-')).toEqual(['-', '-', '-', '-']);
    expect(z.map((c) => c.fx?.zoomFrom ?? 1)).toEqual([1, ALT_ZOOM, 1, 1]);
    // a transition set by hand is kept
    const hand = clips.map((c, i) => (i === 1 ? { ...c, transitionIn: { kind: 'flash' as const, dur: 0.2 } } : c));
    expect(smoothJumpCuts(hand, 'morph', 0.24)[1].transitionIn?.kind).toBe('flash');
  });

  it('subtitles rebuilt from the words that remain have no removed words', () => {
    const { doc } = cleanedDoc();
    const cues = wordsToCues(mapWordsToTimeline(words, mainClips(doc)), { maxCharsPerLine: 32 });
    const all = cues.map((c) => c.text).join(' ');
    expect(all).not.toContain('ừm');
    expect(all).not.toContain('anh ơi');
    expect(all).toContain('cần khám lại.');
  });
});
