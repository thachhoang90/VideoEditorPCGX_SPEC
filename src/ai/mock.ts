// Fake AI provider for automated tests and demos without API keys.
// Enabled with ?mockAI=1 (or localStorage "pcgx.mockAI" = "1").
// ?mockAI=bad makes the fake Gemini return broken JSON (error-path test).
import type { Interval, SceneInfo, Transcript, TranscriptWord } from '../core/types';

export function mockMode(): '' | 'ok' | 'bad' {
  if (typeof window === 'undefined') return '';
  const q = new URLSearchParams(window.location.search).get('mockAI');
  const v = q ?? (() => {
    try {
      return localStorage.getItem('pcgx.mockAI');
    } catch {
      return null;
    }
  })();
  if (v === 'bad') return 'bad';
  return v === '1' || v === 'true' ? 'ok' : '';
}

/** Words every 0.35 s in the non-silent parts of the audio. */
export function mockTranscript(duration: number, silences: Interval[]): Transcript {
  const words: TranscriptWord[] = [];
  let si = 0;
  let n = 0;
  for (let t = 0.1; t + 0.3 < duration; t += 0.35) {
    while (si < silences.length && silences[si].end < t) si++;
    const s = silences[si];
    if (s && t + 0.3 > s.start && t < s.end) continue;
    n++;
    words.push({ text: n % 8 === 0 ? `từ${n}.` : `từ${n}`, start: round3(t), end: round3(t + 0.28), speaker: n % 50 < 25 ? 'speaker_0' : 'speaker_1' });
  }
  return { provider: 'mock', language: 'vi', approximate: false, createdAt: new Date().toISOString(), words };
}

/** Deterministic fake answer in the fixed schema, with a few deliberate errors. */
export function mockOptionsJson(duration: number, target: number, count: number, scenes: SceneInfo[]): string {
  const sc = scenes.length ? scenes : [{ start: 0, end: duration, motion: 0, energy: 0 }];
  const titles = ['Khoảnh khắc đáng nhớ nhất', 'Ba điều bạn chưa biết', 'Câu chuyện trong 30 giây'];
  const options = [];
  for (let k = 0; k < count; k++) {
    const segs = [];
    let total = 0;
    let i = k % sc.length;
    let guard = 0;
    while (total < target && guard++ < 50) {
      const s = sc[i % sc.length];
      const len = Math.min(target / 3 + 1, s.end - s.start - 1);
      const start = s.start + 1 + k * 2;
      if (len > 1 && start + len < s.end) {
        segs.push({ start: round3(start), end: round3(start + len), reason: `Ý chính của cảnh ${(i % sc.length) + 1}` });
        total += len;
      }
      i++;
    }
    // deliberate problems the post-processing must fix:
    segs.push({ start: duration + 5, end: duration + 9, reason: 'mốc ngoài video' });
    if (segs.length > 1) segs.push({ start: segs[0].start + 0.5, end: segs[0].end - 0.5, reason: 'trùng lặp' });
    options.push({
      title: titles[k % titles.length],
      hook: k === 0 ? 'Bạn sẽ bất ngờ với điều xảy ra ngay sau đây!' : 'Đừng bỏ lỡ đoạn này',
      reason: 'Phương án giả lập để kiểm thử (provider giả).',
      score: 90 - k * 12,
      segments: segs,
    });
  }
  return JSON.stringify({ options });
}

function round3(v: number): number {
  return Math.round(v * 1000) / 1000;
}

/**
 * A talking-head transcript with things to clean (2.3.6 "Tối ưu video có
 * thoại" tests): a filler, a stutter, a false start then the full take, long
 * pauses and a long silent tail.
 */
export function mockSpeechTranscript(): Transcript {
  const spec: Array<[string, number]> = [
    ['Xin', 1.0], ['chào', 1.3], ['các', 1.6], ['bạn.', 1.9],
    ['ừm', 3.6],
    ['hôm', 4.3], ['nay', 4.6], ['hôm', 4.9], ['nay', 5.2], ['chúng', 5.5], ['ta', 5.8], ['học.', 6.1],
    ['Bài', 8.0], ['học', 8.3], ['đầu', 8.6], ['tiên', 8.9],
    ['Bài', 10.5], ['học', 10.8], ['đầu', 11.1], ['tiên', 11.4], ['là', 11.7], ['giữ', 12.0], ['ấm', 12.3], ['cho', 12.6], ['trẻ.', 12.9],
    ['Cảm', 15.0], ['ơn', 15.3], ['các', 15.6], ['bạn', 15.9], ['đã', 16.2], ['xem.', 16.5],
  ];
  const words: TranscriptWord[] = (mockSpeechVariant() === 'review' ? REVIEW_SPEC : spec).map(([text, s]) => ({ text, start: round3(s), end: round3(s + 0.26), speaker: 'speaker_0' }));
  return { provider: 'mock', language: 'vi', approximate: false, createdAt: new Date().toISOString(), words };
}

/**
 * 2.4.x "AI edit Video có duyệt" (&mockSpeech=review, with the fixture
 * speech_review.mp4 whose tones sit on these words): an "à" right against the
 * words, and an "ừm" the transcript left out (sound at 15,95–16,22 s between
 * "ơn" and "các", no word there).
 */
const REVIEW_SPEC: Array<[string, number]> = [
  ['Xin', 1.0], ['chào', 1.3], ['các', 1.6], ['bạn.', 1.9],
  ['ừm', 3.6],
  ['hôm', 4.3], ['nay', 4.6], ['hôm', 4.9], ['nay', 5.2], ['chúng', 5.5], ['ta', 5.8], ['học.', 6.1],
  ['Bài', 8.0], ['học', 8.3], ['đầu', 8.6], ['tiên', 8.9],
  ['Bài', 10.5], ['học', 10.8], ['đầu', 11.1], ['tiên', 11.4], ['là', 11.7], ['à', 12.0], ['giữ', 12.3], ['ấm', 12.6], ['cho', 12.9], ['trẻ.', 13.2],
  ['Cảm', 15.3], ['ơn', 15.6], ['các', 16.3], ['bạn', 16.6], ['đã', 16.9], ['xem.', 17.2],
];

export function mockSpeechVariant(): string {
  if (typeof window === 'undefined') return '';
  return new URLSearchParams(window.location.search).get('mockSpeech') ?? '';
}
