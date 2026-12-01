import { describe, expect, it } from 'vitest';
import { AiJsonError, parseAiResponse, postprocessAll, postprocessOption, type PostContext } from '../../src/core/aiPostprocess';
import { formatSentences, parseTimestamp, segmentsToWords, wordsPerMinute, wordsToSentences } from '../../src/core/transcript';
import { normaliseElevenLabsWords } from '../../src/ai/elevenlabs';
import { extractText } from '../../src/ai/gemini';
import type { TranscriptWord } from '../../src/core/types';

/** One word every 0.5 s (0.4 s long), sentences end every 10 words. */
function words(dur: number): TranscriptWord[] {
  const out: TranscriptWord[] = [];
  let i = 0;
  for (let t = 0; t + 0.4 <= dur; t += 0.5) {
    out.push({ text: (i + 1) % 10 === 0 ? `w${i}.` : `w${i}`, start: Math.round(t * 1000) / 1000, end: Math.round((t + 0.4) * 1000) / 1000, speaker: 'speaker_0' });
    i++;
  }
  return out;
}

const ctx = (over: Partial<PostContext> = {}): PostContext => ({ duration: 120, target: 20, keepOrder: true, words: words(120), ...over });

describe('parseAiResponse', () => {
  it('parses plain JSON, fenced JSON and tolerant timestamp formats', () => {
    const j = { options: [{ title: 'A', hook: 'h', reason: 'r', score: 0.8, segments: [{ start: '00:10', end: 15.5, reason: 'x' }] }] };
    const a = parseAiResponse(JSON.stringify(j));
    expect(a[0].segments[0].start).toBe(10);
    expect(a[0].score).toBe(80);
    const b = parseAiResponse('Đây là kết quả:\n```json\n' + JSON.stringify(j) + '\n```');
    expect(b[0].title).toBe('A');
  });

  it('throws on broken JSON or missing options', () => {
    expect(() => parseAiResponse('{"options": [')).toThrow(AiJsonError);
    expect(() => parseAiResponse('{"foo": 1}')).toThrow(AiJsonError);
    expect(() => parseAiResponse('{"options": [{"title": "x", "segments": [{"start": "abc", "end": 3}]}]}')).toThrow(AiJsonError);
  });
});

describe('postprocessOption', () => {
  const opt = (segments: Array<[number, number]>, score = 70) => ({ title: 't', hook: 'h', reason: 'r', score, segments: segments.map(([start, end]) => ({ start, end, reason: 's' })) });

  it('drops / clamps out-of-range timestamps and merges overlaps', () => {
    const o = postprocessOption(opt([[-5, 6.2], [5, 12.1], [200, 210], [118, 140]]), ctx({ target: 18 }))!;
    expect(o).not.toBeNull();
    for (const s of o.segments) {
      expect(s.start).toBeGreaterThanOrEqual(0);
      expect(s.end).toBeLessThanOrEqual(120);
    }
    // [-5,6.2] and [5,12.1] overlap → merged into one segment starting at 0
    expect(o.segments[0].start).toBe(0);
    expect(o.segments.some((s) => s.start >= 200)).toBe(false);
  });

  it('snaps cut points to word boundaries with padding', () => {
    const o = postprocessOption(opt([[10.23, 19.77], [40.1, 50.3]]), ctx())!;
    const w = words(120);
    for (const s of o.segments) {
      // start is 0.1 s before a word start (padding clipped by the previous word end)
      expect(w.some((x) => Math.abs(x.start - s.start) <= 0.15 + 1e-6)).toBe(true);
      expect(w.some((x) => Math.abs(x.end - s.end) <= 0.15 + 1e-6)).toBe(true);
    }
  });

  it('merges segments closer than 0.3 s and drops segments under 1 s', () => {
    const o = postprocessOption(opt([[10, 15], [15.1, 20], [30, 30.6], [40, 45]]), ctx({ target: 15, words: undefined }))!;
    const segs = o.segments.map((s) => [s.start, s.end]);
    expect(segs).toEqual([
      [10, 20],
      [40, 45],
    ]);
  });

  it('fits a too-long option into target ±10 % by trimming the lowest-score segment', () => {
    const segScore = (a: number) => (a > 50 ? 0.1 : 0.9);
    const o = postprocessOption(opt([[0, 10], [20, 30], [60, 75]]), ctx({ target: 20, segScore }))!;
    expect(o.duration).toBeGreaterThanOrEqual(18 - 1e-6);
    expect(o.duration).toBeLessThanOrEqual(22 + 1e-6);
    // the hook segment (first) is untouched
    expect(o.segments[0].start).toBe(0);
  });

  it('extends a too-short option at the edge of the lowest-score segment', () => {
    const o = postprocessOption(opt([[0, 5], [30, 36]]), ctx({ target: 20, segScore: (a) => (a > 20 ? 0.1 : 0.9) }))!;
    expect(o.duration).toBeGreaterThanOrEqual(18 - 1e-6);
    expect(o.duration).toBeLessThanOrEqual(22 + 1e-6);
  });

  it('removes reused ranges when reordering is allowed', () => {
    const o = postprocessOption(opt([[50, 60], [55, 70], [10, 16]]), ctx({ keepOrder: false, target: 26, words: undefined }))!;
    expect(o.segments[0].start).toBe(50);
    const ranges = o.segments.map((s) => [s.start, s.end]);
    for (let i = 0; i < ranges.length; i++)
      for (let j = i + 1; j < ranges.length; j++) expect(ranges[i][1] <= ranges[j][0] || ranges[j][1] <= ranges[i][0]).toBe(true);
  });

  it('returns null when nothing usable remains, and sorts options by score', () => {
    expect(postprocessOption(opt([[500, 510]]), ctx())).toBeNull();
    const all = postprocessAll([opt([[0, 20]], 40), opt([[30, 50]], 90), opt([[300, 400]], 99)], ctx());
    expect(all.map((o) => o.score)).toEqual([90, 40]);
  });
});

describe('transcript helpers', () => {
  it('groups words into sentences and formats them for the prompt', () => {
    const s = wordsToSentences(words(10));
    expect(s.length).toBe(2);
    expect(s[0].text.endsWith('.')).toBe(true);
    expect(formatSentences(s).split('\n')[0]).toMatch(/^\[0\.00-4\.90\] S1: w0/);
    expect(wordsPerMinute(words(60), 60)).toBe(120);
  });
  it('turns Gemini segments into approximate words', () => {
    const w = segmentsToWords([{ start: 0, end: 2, text: 'xin chào các bạn' }]);
    expect(w.length).toBe(4);
    expect(w[0].start).toBe(0);
    expect(w[3].end).toBeLessThanOrEqual(2);
    expect(parseTimestamp('1:02.5')).toBe(62.5);
    expect(parseTimestamp('x')).toBeNull();
  });
  it('keeps only real words from ElevenLabs output', () => {
    const w = normaliseElevenLabsWords([
      { text: 'Xin', start: 0, end: 0.3, type: 'word', speaker_id: 'speaker_0' },
      { text: ' ', start: 0.3, end: 0.35, type: 'spacing' },
      { text: '(cười)', start: 0.4, end: 1, type: 'audio_event' },
      { text: 'chào', start: 0.35, end: 0.7, type: 'word', speaker_id: 'speaker_0' },
    ]);
    expect(w.map((x) => x.text)).toEqual(['Xin', 'chào']);
  });
  it('extracts Gemini text and skips thought parts', () => {
    expect(extractText({ candidates: [{ content: { parts: [{ text: 'thinking', thought: true }, { text: '{"a":1}' }] }, finishReason: 'STOP' }] })).toBe('{"a":1}');
    expect(() => extractText({ promptFeedback: { blockReason: 'SAFETY' } })).toThrow(/SAFETY/);
  });
});
