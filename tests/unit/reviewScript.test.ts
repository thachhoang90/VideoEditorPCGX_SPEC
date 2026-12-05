// 2.4 AI edit Video có duyệt: kịch bản duyệt (đọc / ghi / căn theo từ),
// dấu cắt trong câu, tiếng nói không có chữ, đổi giờ gốc ↔ giờ đã dựng.
import { describe, expect, it } from 'vitest';
import {
  cutsFromReview,
  findUntranscribedSpeech,
  markInReview,
  parseReviewScript,
  proposalDoc,
  readReview,
  renderReview,
  ReviewError,
  scanFillers,
  sourceCuesToTimeline,
  timelineCuesToSource,
  tokenize,
  type ReviewInput,
} from '../../src/core/reviewScript';
import { applyCuts, DEFAULT_CLEANUP, detectCuts, refineCuts, type EnergyEnvelope } from '../../src/core/speechCleanup';
import { docFromFile, newProject, parseProject, serializeProject } from '../../src/core/project';
import { mainClips, makeClip, withMainClips } from '../../src/core/timeline';
import { mapWordsToTimeline, wordsToCues } from '../../src/core/subtitles';
import { cuesToSrtText, parseSrtBlocks } from '../../src/core/srtEdit';
import type { TranscriptWord } from '../../src/core/types';

function W(spec: string, len = 0.26): TranscriptWord[] {
  return spec
    .trim()
    .split(/\s+/)
    .map((tok) => {
      const [text, t] = tok.split('@');
      const s = Number(t);
      return { text: text.replace(/_/g, ' '), start: s, end: Math.round((s + len) * 1000) / 1000 };
    });
}

// a talk: greeting, a filler, a repeat, a retake (said again), an "à" right against the words, thanks
const words = W(
  'Xin@1 chào@1.3 các@1.6 bạn.@1.9 ừm@3.6 hôm@4.3 nay@4.6 hôm@4.9 nay@5.2 chúng@5.5 ta@5.8 học.@6.1 ' +
    'Bài@8 học@8.3 đầu@8.6 tiên@8.9 Bài@10.5 học@10.8 đầu@11.1 tiên@11.4 là@11.7 à@12 giữ@12.3 ấm@12.6 cho@12.9 trẻ.@13.2 ' +
    'Cảm@15.3 ơn@15.6 các@16.3 bạn@16.6 đã@16.9 xem.@17.2',
);
const DUR = 19;
// an ừm nobody wrote down, between "ơn" and "các" (0,44 s gap: not a pause to cut)
const VOICE = [{ start: 15.95, end: 16.22 }];

function input(over: Partial<ReviewInput> = {}): ReviewInput {
  return {
    name: 'C0493.MP4',
    topic: 'Giữ ấm cho trẻ',
    sourceDuration: DUR,
    clips: [makeClip(0, DUR)],
    words,
    cuts: detectCuts(words, DUR),
    voice: VOICE,
    sections: [
      { start: 1, title: 'Mở đầu' },
      { start: 10.5, title: 'Bài học đầu tiên' },
    ],
    ...over,
  };
}

function header(i: ReviewInput) {
  return { name: i.name, topic: i.topic, sourceDuration: i.sourceDuration };
}

/** An energy curve (100/s): words loud (-12 dB), `extra` ranges at -22 dB, the rest silent. */
function env(ws: TranscriptWord[], extra: Array<{ start: number; end: number; db?: number }> = [], dur = DUR): EnergyEnvelope {
  const rate = 100;
  const e = new Uint8Array(Math.ceil(dur * rate));
  const toByte = (db: number) => Math.round(((db + 80) / 80) * 255);
  e.fill(toByte(-78));
  for (const w of ws) for (let i = Math.round(w.start * rate); i < Math.round(w.end * rate); i++) e[i] = toByte(-12);
  for (const x of extra) for (let i = Math.round(x.start * rate); i < Math.round(x.end * rate); i++) e[i] = toByte(x.db ?? -22);
  return { rate, energy: e };
}

const cutText = (r: { cuts: Array<{ start: number; end: number }> }, w: TranscriptWord) => r.cuts.some((c) => (w.start + w.end) / 2 >= c.start && (w.start + w.end) / 2 < c.end);
const find = (text: string, n = 0) => words.filter((w) => w.text === text)[n];

describe('kịch bản duyệt: bản AI đề xuất', () => {
  it('lời giữ lại theo đoạn, chỗ cắt nhỏ đánh dấu trong câu, khối cắt lớn dạng [CẮT BỎ …]', () => {
    const i = input();
    const text = renderReview(proposalDoc(i), header(i), { n: i.cuts.length, summary: 'x' });
    expect(text).toMatch(/^KỊCH BẢN DUYỆT: C0493\.MP4\nChủ đề: Giữ ấm cho trẻ\n/);
    expect(text).toContain('Cách duyệt: [-…-] là chỗ AI đề xuất cắt');
    expect(text).toMatch(/\[ĐOẠN 1 – Mở đầu \| Nguồn: 00:00\.00 - 00:\d\d\.\d\d\]/);
    // filler and repeat inside the sentence, the untranscribed sound kept as {ừm? …}
    expect(text).toContain('\n[-ừm hôm nay-] hôm nay chúng ta học.\n');
    expect(text).toContain('Cảm ơn {ừm? 0,3s} các bạn đã xem.');
    // pauses are proposed as cuts too, at the end of the sentence before them
    expect(text).toContain('[-…0,8s-] Xin chào các bạn. [-…1,3s-]\n');
    // the retake is a removed block between separators, then the next part with its section title
    expect(text).toMatch(/-{68}\n\[CẮT BỎ – Nói lại \(giữ lần sau\) \| Nguồn: 00:0\d\.\d\d - 00:1\d\.\d\d \| \d,\d s\]\n {2}“Bài học đầu tiên”\n-{68}/);
    expect(text).toMatch(/\[ĐOẠN 2 – Bài học đầu tiên \| Nguồn: /);
    // "à" against the words is not proposed (no pause around it): it stays plain text
    expect(text).toContain('Bài học đầu tiên là à giữ ấm cho trẻ.');
    expect(text).toContain('(Đề xuất cắt: 1 chỗ trong câu, 2 khoảng lặng)');
    expect(text).toContain('(Đề xuất cắt: 2 khoảng lặng; 1 chỗ có tiếng nhưng không có chữ {ừm?})');
  });

  it('đọc lại bản chưa sửa cho đúng danh sách cắt của AI', () => {
    const i = input();
    const text = renderReview(proposalDoc(i), header(i));
    const r = cutsFromReview(readReview(text, i), i, DEFAULT_CLEANUP);
    for (const w of words) expect(cutText(r, w)).toBe(cutText({ cuts: i.cuts }, w));
    // the proposal's pauses are still cut
    const silent = (a: number, b: number, cuts: Array<{ start: number; end: number }>) => cuts.filter((c) => c.end > a && c.start < b).reduce((n, c) => n + Math.min(b, c.end) - Math.max(a, c.start), 0);
    expect(silent(2.2, 3.6, r.cuts)).toBeCloseTo(silent(2.2, 3.6, i.cuts), 1);
    expect(r.stats.added).toBe(0);
    expect(r.stats.kept).toBe(0);
    expect(r.keptVoice).toEqual(VOICE);
    expect(r.keptWords.map((w) => w.text).join(' ')).toBe('Xin chào các bạn. hôm nay chúng ta học. Bài học đầu tiên là à giữ ấm cho trẻ. Cảm ơn các bạn đã xem.');
    expect(r.keptWords).toHaveLength(25);
  });
});

describe('kịch bản duyệt: người dùng sửa', () => {
  const i = input();
  const base = renderReview(proposalDoc(i), header(i));

  it('bỏ dấu [- -] để giữ, xóa chữ để cắt, sửa chữ chỉ đổi phụ đề, xóa {ừm?} để cắt', () => {
    const edited = base
      .replace('[-ừm hôm nay-]', 'ừm hôm nay') // keep ừm and the repeat
      .replace('ơn {ừm? 0,3s} các', 'ơn các') // delete the untranscribed sound
      .replace('là à giữ', 'là giữ') // the "à" against the words
      .replace('Xin chào các bạn.', 'Xin chao các bạn!'); // spelling: text only
    const r = cutsFromReview(readReview(edited, i), i, DEFAULT_CLEANUP);
    expect(cutText(r, find('ừm'))).toBe(false);
    expect(cutText(r, find('hôm', 0))).toBe(false);
    expect(cutText(r, find('à'))).toBe(true);
    expect(r.stats.added).toBe(1);
    expect(r.stats.kept).toBe(1); // "ừm hôm nay": one place, three words
    expect(r.stats.keptUnits).toBe(3);
    expect(r.stats.addedText).toEqual(['à']);
    expect(r.stats.voiceCut).toBe(1);
    // the untranscribed sound is cut
    expect(r.cuts.some((c) => c.start <= 15.96 && c.end >= 16.21)).toBe(true);
    // spelling fixed, words not cut
    expect(cutText(r, find('chào'))).toBe(false);
    expect(r.words.find((w) => w.start === 1.3)!.text).toBe('chao');
    expect(r.words.find((w) => w.start === 1.9)!.text).toBe('bạn!');
    expect(r.stats.fixed).toBe(2);
    expect(r.keptWords.map((w) => w.text)).not.toContain('à');
  });

  it('cắt "à" sát chữ: mép cắt nằm giữa hai từ bên cạnh, không ăn vào từ giữ lại', () => {
    const r = cutsFromReview(readReview(base.replace('là à giữ', 'là giữ'), i), i, DEFAULT_CLEANUP);
    const a = find('à');
    const c = r.cuts.find((x) => x.start <= a.start && x.end >= a.end)!;
    expect(c.reason).toBe('manual');
    expect(c.start).toBeGreaterThanOrEqual(find('là').end - 1e-6);
    expect(c.end).toBeLessThanOrEqual(find('giữ').start + 1e-6);
  });

  it('giữ một khoảng lặng: …1,2s không còn dấu thì không cắt khoảng lặng đó', () => {
    const m = /Xin chào các bạn\. \[-(…\d,\ds)-\]/.exec(base)!;
    const r = cutsFromReview(readReview(base.replace(`[-${m[1]}-]`, m[1]), i), i, DEFAULT_CLEANUP);
    expect(r.cuts.some((c) => c.reason === 'silence' && c.start < 3 && c.end > 2.5)).toBe(false);
    expect(r.stats.kept).toBe(1);
  });

  it('[CẮT BỎ …] → [GIỮ …] giữ cả khối; xóa câu để lại khoảng lặng dài thì khoảng lặng cũng bị cắt', () => {
    const r = cutsFromReview(readReview(base.replace('[CẮT BỎ – Nói lại', '[GIỮ – Nói lại'), i), i, DEFAULT_CLEANUP);
    for (const w of words.filter((x) => x.start >= 8 && x.start < 9)) expect(cutText(r, w)).toBe(false);
    // delete the last sentence: its words and the pause before it go
    const r2 = cutsFromReview(readReview(base.replace(/^Cảm ơn .*\n/m, ''), i), i, DEFAULT_CLEANUP);
    expect(cutText(r2, find('Cảm'))).toBe(true);
    const kept = (a: number, b: number) => b - a - r2.cuts.filter((c) => c.end > a && c.start < b).reduce((n, c) => n + Math.min(b, c.end) - Math.max(a, c.start), 0);
    expect(kept(13.46, DUR)).toBeLessThan(0.7);
  });

  it('nới mốc Nguồn của một đoạn vào khối đã cắt: lời ở phần nới ra được giữ', () => {
    const m = /\[ĐOẠN 2 – Bài học đầu tiên \| Nguồn: (\S+) - (\S+)\]/.exec(base)!;
    const r = cutsFromReview(readReview(base.replace(`Nguồn: ${m[1]} - ${m[2]}]`, `Nguồn: 00:07.90 - ${m[2]}]`), i), i, DEFAULT_CLEANUP);
    expect(cutText(r, words.find((w) => w.start === 8)!)).toBe(false);
  });

  it('Rà từ đệm (trước khi cắt): đánh dấu cắt trong bản duyệt rồi viết lại', () => {
    const segs = readReview(base, i);
    const hits = scanFillers(cutsFromReview(segs, i, DEFAULT_CLEANUP).keptWords, VOICE);
    expect(hits.map((h) => `${h.kind}:${h.text}:${h.strength}`)).toEqual(['word:à:soft', 'voice:ừm?:soft']);
    expect(hits[0].context).toBe('… học đầu tiên là [à] giữ ấm cho trẻ. …');
    expect(hits[1].context).toBe('… cho trẻ. Cảm ơn [ừm? 0,3s] các bạn đã xem. …');
    const text = renderReview(markInReview(segs, hits), header(i));
    expect(text).toContain('[-{ừm? 0,3s}-]');
    expect(text).toContain('là [-à-] giữ');
    const r = cutsFromReview(readReview(text, i), i, DEFAULT_CLEANUP);
    expect(cutText(r, find('à'))).toBe(true);
    expect(r.stats.voiceCut).toBe(1);
  });
});

describe('đọc kịch bản duyệt', () => {
  it('dấu trong câu: [-từ-], [-…0,8s-], …0,8s, {ừm? 0,3s}, [-{ừm? 0,3s}-]', () => {
    const t = tokenize(['Xin [-ừm à-] chào [-…0,8s-] quý …0,8s vị {ừm? 0,3s} ạ [-{ừm? 0,2s}-].']);
    expect(t.map((x) => (x.kind === 'w' ? `${x.text}${x.cut ? '-' : ''}` : `${x.kind}${x.cut ? '-' : ''}`))).toEqual(['Xin', 'ừm-', 'à-', 'chào', 'p-', 'quý', 'p', 'vị', 'v', 'ạ', 'v-']);
  });

  it('dòng tiêu đề thiếu mốc báo lỗi; [CHÈN THẺ …] bỏ qua; đọc được kiểu tomtat1 "[CẮT BỎ …: mm:ss - mm:ss]"', () => {
    expect(() => parseReviewScript('[ĐOẠN 1 | Nguon 00:01]\nXin chào')).toThrow(ReviewError);
    const items = parseReviewScript(
      ['[MỞ ĐẦU | Nguồn: 00:01 - 00:30]', '(Cắt bỏ khoảng lặng)', 'Xin chào', '-'.repeat(68), '[CẮT BỎ HẬU TRƯỜNG & TAKE HỎNG: 00:31 - 01:06]', '[CHÈN THẺ CÂU HỎI 1]: Khi nào?', '-'.repeat(68), '[CÂU 1 - Ý 1 | Nguồn: 01:06 - 01:24]', 'Việc kết thúc'].join('\n'),
    );
    expect(items.map((x) => `${x.kind}:${x.a}-${x.b}:${x.head}`)).toEqual(['keep:1-30:MỞ ĐẦU', 'removed:31-66:CẮT BỎ HẬU TRƯỜNG & TAKE HỎNG', 'keep:66-84:CÂU 1 - Ý 1']);
    expect((items[0] as { lines: string[] }).lines).toEqual(['Xin chào']);
  });

  it('không còn đoạn nào được giữ thì báo lỗi', () => {
    expect(() => readReview('KỊCH BẢN DUYỆT\n[CẮT BỎ | Nguồn: 00:00 - 00:10]', input())).toThrow(ReviewError);
  });

  it('chữ gõ sai nhiều từ: từ giống nhất được giữ (sửa chữ), từ còn lại bị cắt', () => {
    const i = input();
    const base = renderReview(proposalDoc(i), header(i));
    // "Cảm ơn các bạn" → "Cám ơn bạn": "các" deleted, "Cảm" fixed
    const r = cutsFromReview(readReview(base.replace('Cảm ơn {ừm? 0,3s} các bạn đã xem.', 'Cám ơn {ừm? 0,3s} bạn đã xem.'), i), i, DEFAULT_CLEANUP);
    expect(cutText(r, find('các', 1))).toBe(true);
    expect(cutText(r, find('Cảm'))).toBe(false);
    expect(r.words.find((w) => w.text === 'Cám')).toBeTruthy();
  });
});

describe('tiếng nói không có chữ', () => {
  it('tìm tiếng giữa hai từ, bỏ qua đuôi / đầu từ và tiếng quá ngắn; ngưỡng thời lượng chỉnh được', () => {
    const e = env(words, [
      { start: 15.95, end: 16.22 }, // an ừm nobody wrote down
      { start: 6.36, end: 6.5 }, // tail of "học." (joined to the word)
      { start: 9.6, end: 9.7 }, // 0,1 s: too short
    ]);
    const v = findUntranscribedSpeech(words, e, DUR, { minDur: 0.15 });
    expect(v).toHaveLength(1);
    expect(v[0].start).toBeGreaterThan(15.93);
    expect(v[0].start).toBeLessThan(15.99);
    expect(v[0].end).toBeGreaterThan(16.18);
    expect(v[0].end).toBeLessThan(16.24);
    // a lower limit finds the short one too
    expect(findUntranscribedSpeech(words, e, DUR, { minDur: 0.08 }).length).toBe(2);
    // no level curve: nothing
    expect(findUntranscribedSpeech(words, null, DUR)).toEqual([]);
  });

  it('tiếng nhỏ hơn hẳn lời nói (ồn nền) không bị coi là giọng nói', () => {
    const e = env(words, [{ start: 15.95, end: 16.22, db: -50 }]);
    expect(findUntranscribedSpeech(words, e, DUR)).toEqual([]);
  });
});

describe('SRT: giờ video gốc ↔ giờ video đã dựng', () => {
  // 0–2 kept, 2–5 cut, 5–9 kept at 2× speed? no: normal; then 12–14
  const clips = [makeClip(0, 2), { ...makeClip(5, 9), start: 2 }, { ...makeClip(12, 14), start: 6 }];

  it('đổi giờ gốc sang giờ đã dựng; câu nằm trong phần bị cắt thì bỏ', () => {
    const r = sourceCuesToTimeline(
      [
        { start: 0.5, end: 1.5, text: 'a' },
        { start: 3, end: 4, text: 'cắt mất' },
        { start: 5.5, end: 6.5, text: 'b' },
        { start: 8.5, end: 12.5, text: 'qua điểm cắt' },
      ],
      clips,
    );
    expect(r.dropped).toBe(1);
    expect(r.cues.map((c) => [c.text, c.start, c.end])).toEqual([
      ['a', 0.5, 1.5],
      ['b', 2.5, 3.5],
      ['qua điểm cắt', 5.5, 6.5],
    ]);
  });

  it('đổi giờ đã dựng về giờ gốc, đi hai chiều khớp nhau', () => {
    const tl = [
      { start: 0.5, end: 1.5, text: 'a' },
      { start: 2.5, end: 3.5, text: 'b' },
      { start: 6.2, end: 7.5, text: 'c' },
    ];
    const src = timelineCuesToSource(tl, clips);
    expect(src.map((c) => [c.start, c.end])).toEqual([
      [0.5, 1.5],
      [5.5, 6.5],
      [12.2, 13.5],
    ]);
    expect(sourceCuesToTimeline(src, clips).cues.map((c) => [c.start, c.end])).toEqual(tl.map((c) => [c.start, c.end]));
  });

  it('dòng bắt đầu / kết thúc đúng tại điểm cắt (lệch vài ms do làm tròn): bắt đầu thuộc đoạn sau, kết thúc thuộc đoạn trước', () => {
    const b = clips[1].start; // the cut between the first and the second clip on the timeline
    const src = timelineCuesToSource(
      [
        { start: b, end: b + 0.8, text: 'ngay tại điểm cắt' },
        { start: b - 0.004, end: b + 0.8, text: 'sớm 4 ms' },
        { start: b - 0.9, end: b + 0.003, text: 'kết thúc trễ 3 ms' },
      ],
      clips,
    );
    const by = (t: string) => src.find((c) => c.text === t)!;
    expect(by('ngay tại điểm cắt').start).toBeCloseTo(clips[1].sourceStart, 3);
    expect(by('sớm 4 ms').start).toBeCloseTo(clips[1].sourceStart, 3);
    expect(by('kết thúc trễ 3 ms').end).toBeCloseTo(clips[0].sourceEnd, 3);
  });
});

describe('Bước 2 đầy đủ (hàm thuần): sửa bản duyệt → cắt → phụ đề sau cắt khớp lời nói', () => {
  it('"à" và "ừm?" đã xóa không còn trong video lẫn phụ đề; mỗi dòng SRT bắt đầu đúng lúc từ đầu dòng được nói (≤ 0,1 s)', () => {
    const i = input();
    const e = env(words, VOICE);
    const base = renderReview(proposalDoc(i), header(i));
    const edited = base.replace('ơn {ừm? 0,3s} các', 'ơn các').replace('là à giữ', 'là giữ');
    const r = cutsFromReview(readReview(edited, i), i, DEFAULT_CLEANUP);
    const pseudo = r.keptVoice.map((v) => ({ text: '~', start: v.start, end: v.end }));
    const cuts = refineCuts(r.cuts, [...r.words, ...pseudo], DUR, DEFAULT_CLEANUP, e);
    const d0 = withMainClips({ ...newProject(), source: { name: 'x', size: 1, duration: DUR, hash1mb: 'x', width: 640, height: 360, fps: 30, videoCodec: 'avc1', audioCodec: 'mp4a', hasAudio: true } }, [makeClip(0, DUR)]);
    const after = mainClips(applyCuts(d0, cuts).doc);
    const tw = mapWordsToTimeline(r.words, after);
    expect(tw.map((w) => w.text)).not.toContain('à');
    expect(tw.map((w) => w.text)).not.toContain('ừm');
    const srt = cuesToSrtText(wordsToCues(tw));
    expect(srt.split(/\s+/)).not.toContain('à');
    expect(srt).toContain('là giữ ấm cho trẻ.');
    // the level curve of the edit: every cue starts where a kept word starts
    for (const b of parseSrtBlocks(srt)) {
      const firstWord = b.text.split(/\s+/)[0];
      const w = r.words.find((x) => x.text === firstWord && !cuts.some((c) => (x.start + x.end) / 2 >= c.start && (x.start + x.end) / 2 < c.end))!;
      const src = timelineCuesToSource([{ start: b.start, end: b.end, text: '' }], after)[0];
      expect(Math.abs(src.start - w.start)).toBeLessThanOrEqual(0.1);
    }
    // nothing of the untranscribed sound is left on the timeline
    const left = after.reduce((n, c) => n + Math.max(0, Math.min(c.sourceEnd, 16.22) - Math.max(c.sourceStart, 15.95)), 0);
    expect(left).toBeLessThan(0.02);
  });
});

describe('Kịch bản duyệt lưu cùng dự án (ngoài lịch sử Hoàn tác)', () => {
  it('ghi vào file dự án, đọc lại đúng; không lẫn vào tài liệu dự án; dữ liệu hỏng thì bỏ qua', () => {
    const i = input();
    const text = renderReview(proposalDoc(i), header(i));
    const draft = {
      createdAt: '2026-12-05T10:00:00.000Z',
      source: 'provider giả lập',
      topic: 'Giữ ấm cho trẻ',
      sections: [{ start: 1, title: 'Mở đầu' }],
      cuts: i.cuts.map(({ clipId: _c, ...c }) => c),
      voice: VOICE,
      voiceMin: 0.15,
      original: text,
      text: text.replace('là à giữ', 'là giữ'),
      baseSig: '0.000-19.000',
    };
    const d0 = withMainClips(newProject(), [makeClip(0, DUR)]);
    const f = parseProject(serializeProject(d0, undefined, undefined, draft));
    expect(f.review).toEqual(draft);
    expect('review' in docFromFile(f)).toBe(false);
    const bad = JSON.parse(serializeProject(d0, undefined, undefined, draft));
    bad.review = { text: 1 };
    expect(parseProject(JSON.stringify(bad)).review).toBeUndefined();
  });
});
