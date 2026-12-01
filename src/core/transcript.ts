// Transcript helpers: words → sentences, words per minute, and turning
// Gemini's segment-level transcription into approximate word timings.
import type { TranscriptWord } from './types';

export interface Sentence {
  start: number;
  end: number;
  speaker?: string;
  text: string;
}

const END_PUNCT = /[.!?…。！？]$/;

export function wordsToSentences(words: TranscriptWord[], opts: { maxWords?: number; pause?: number } = {}): Sentence[] {
  const maxWords = opts.maxWords ?? 30;
  const pause = opts.pause ?? 0.8;
  const out: Sentence[] = [];
  let cur: TranscriptWord[] = [];
  const flush = () => {
    if (!cur.length) return;
    out.push({
      start: cur[0].start,
      end: cur[cur.length - 1].end,
      speaker: cur[0].speaker,
      text: cur.map((w) => w.text).join(' ').replace(/\s+([,.!?…])/g, '$1'),
    });
    cur = [];
  };
  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    const prev = cur[cur.length - 1];
    if (prev && (w.start - prev.end > pause || (w.speaker && prev.speaker && w.speaker !== prev.speaker))) flush();
    cur.push(w);
    if (END_PUNCT.test(w.text) || cur.length >= maxWords) flush();
  }
  flush();
  return out;
}

export function wordsPerMinute(words: TranscriptWord[], duration: number): number {
  if (duration <= 0) return 0;
  return words.length / (duration / 60);
}

/** Compact transcript lines for the prompt: "[12.34-15.67] S1: text". */
export function formatSentences(sentences: Sentence[]): string {
  const sp = new Map<string, string>();
  return sentences
    .map((s) => {
      let label = '';
      if (s.speaker) {
        if (!sp.has(s.speaker)) sp.set(s.speaker, `S${sp.size + 1}`);
        label = `${sp.get(s.speaker)}: `;
      }
      return `[${s.start.toFixed(2)}-${s.end.toFixed(2)}] ${label}${s.text}`;
    })
    .join('\n');
}

/** Parse "MM:SS", "H:MM:SS(.mmm)" or plain seconds. */
export function parseTimestamp(v: unknown): number | null {
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  if (typeof v !== 'string') return null;
  const s = v.trim().replace(',', '.');
  if (/^\d+(\.\d+)?$/.test(s)) return Number(s);
  const parts = s.split(':');
  if (parts.length < 2 || parts.length > 3 || parts.some((p) => !/^\d+(\.\d+)?$/.test(p))) return null;
  return parts.reduce((acc, p) => acc * 60 + Number(p), 0);
}

/** Spread a segment's duration over its words, proportional to word length. */
export function segmentsToWords(segments: Array<{ start: number; end: number; speaker?: string; text: string }>): TranscriptWord[] {
  const out: TranscriptWord[] = [];
  for (const seg of segments) {
    const tokens = seg.text.split(/\s+/).filter(Boolean);
    if (!tokens.length || !(seg.end > seg.start)) continue;
    const weights = tokens.map((t) => Math.max(1, t.length));
    const total = weights.reduce((a, b) => a + b, 0);
    let t = seg.start;
    const span = seg.end - seg.start;
    tokens.forEach((tok, i) => {
      const d = (span * weights[i]) / total;
      out.push({ text: tok, start: round3(t), end: round3(t + d * 0.92), speaker: seg.speaker });
      t += d;
    });
  }
  out.sort((a, b) => a.start - b.start);
  return out;
}

function round3(v: number): number {
  return Math.round(v * 1000) / 1000;
}
