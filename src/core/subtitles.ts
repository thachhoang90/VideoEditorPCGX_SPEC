// Subtitles: SRT parse/serialize, words → cues segmentation, line wrapping,
// and mapping a source-time transcript onto the edited timeline.
import type { Clip, SubtitleCue, TranscriptWord } from './types';

export interface CueInput {
  start: number;
  end: number;
  text: string;
}

// ---------------- SRT ----------------

function srtTime(t: number): string {
  const ms = Math.max(0, Math.round(t * 1000));
  const h = Math.floor(ms / 3600000);
  const m = Math.floor((ms % 3600000) / 60000);
  const s = Math.floor((ms % 60000) / 1000);
  const r = ms % 1000;
  const p = (n: number, w = 2) => String(n).padStart(w, '0');
  return `${p(h)}:${p(m)}:${p(s)},${p(r, 3)}`;
}

export function toSrt(cues: Array<Pick<SubtitleCue, 'start' | 'end' | 'text'>>): string {
  return (
    cues
      .slice()
      .sort((a, b) => a.start - b.start)
      .map((c, i) => `${i + 1}\r\n${srtTime(c.start)} --> ${srtTime(c.end)}\r\n${c.text.replace(/\r?\n/g, '\r\n')}\r\n`)
      .join('\r\n') + (cues.length ? '\r\n' : '')
  );
}

const TIME_RE = /(\d{1,2}):(\d{2}):(\d{2})[,.](\d{1,3})/;

function parseSrtTime(s: string): number | null {
  const m = TIME_RE.exec(s);
  if (!m) return null;
  return Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]) + Number(m[4].padEnd(3, '0')) / 1000;
}

export class SrtError extends Error {}

/** Parse SRT (also tolerant of WebVTT-style "." milliseconds and missing indices). */
export function parseSrt(text: string): CueInput[] {
  const src = text.replace(/^﻿/, '').replace(/\r\n?/g, '\n');
  const blocks = src.split(/\n\s*\n/);
  const out: CueInput[] = [];
  for (const b of blocks) {
    const lines = b.split('\n').filter((l, i, arr) => !(l.trim() === '' && (i === 0 || i === arr.length - 1)));
    const ti = lines.findIndex((l) => l.includes('-->'));
    if (ti < 0) continue;
    const [a, z] = lines[ti].split('-->');
    const start = parseSrtTime(a);
    const end = parseSrtTime(z);
    if (start === null || end === null || end <= start) continue;
    const body = lines
      .slice(ti + 1)
      .join('\n')
      .replace(/<[^>]+>/g, '') // strip <i>, <b>, <font>…
      .trim();
    out.push({ start, end, text: body });
  }
  if (!out.length && src.trim()) throw new SrtError('File không đúng định dạng SRT (không tìm thấy dòng thời gian "00:00:01,000 --> 00:00:03,000").');
  return out.sort((x, y) => x.start - y.start);
}

// ---------------- words → cues ----------------

export interface SegmentOptions {
  maxCharsPerLine: number;
  maxLines: number;
  maxDuration: number;
  minDuration: number;
  /** Pause (s) that always starts a new cue. */
  pause: number;
}

export const DEFAULT_SEGMENT: SegmentOptions = { maxCharsPerLine: 32, maxLines: 2, maxDuration: 5, minDuration: 0.8, pause: 0.6 };

const SENTENCE_END = /[.!?…。！？]$/;
const CLAUSE_END = /[,;:，、]$/;

/** Split words (timeline time) into readable cues of ≤ maxLines lines. */
export function wordsToCues(words: TranscriptWord[], o: Partial<SegmentOptions> = {}): CueInput[] {
  const opt = { ...DEFAULT_SEGMENT, ...o };
  const maxChars = opt.maxCharsPerLine * opt.maxLines;
  const cues: CueInput[] = [];
  let cur: TranscriptWord[] = [];
  const flush = () => {
    if (!cur.length) return;
    const text = cur.map((w) => w.text).join(' ').replace(/\s+([,.!?…;:])/g, '$1');
    cues.push({ start: cur[0].start, end: cur[cur.length - 1].end, text: wrapLines(text, opt.maxCharsPerLine, opt.maxLines) });
    cur = [];
  };
  for (const w of words) {
    const prev = cur[cur.length - 1];
    if (prev) {
      const nextText = [...cur, w].map((x) => x.text).join(' ');
      const tooLong = nextText.length > maxChars;
      const tooSlow = w.end - cur[0].start > opt.maxDuration;
      const gap = w.start - prev.end > opt.pause;
      const speaker = !!(w.speaker && prev.speaker && w.speaker !== prev.speaker);
      const clauseBreak = CLAUSE_END.test(prev.text) && nextText.length > maxChars * 0.6;
      if (tooLong || tooSlow || gap || speaker || clauseBreak) flush();
    }
    cur.push(w);
    if (SENTENCE_END.test(w.text)) flush();
  }
  flush();
  // minimum display time, never overlapping the next cue
  for (let i = 0; i < cues.length; i++) {
    const next = cues[i + 1];
    const want = cues[i].start + opt.minDuration;
    if (cues[i].end < want) cues[i].end = Math.min(want, next ? next.start : want);
    cues[i].start = r3(cues[i].start);
    cues[i].end = r3(Math.max(cues[i].end, cues[i].start + 0.2));
  }
  return cues;
}

/** Break text into at most maxLines balanced lines of ≈ maxChars characters. */
export function wrapLines(text: string, maxChars: number, maxLines = 2): string {
  const words = text.replace(/\s*\n\s*/g, ' ').split(/\s+/).filter(Boolean);
  if (text.length <= maxChars || maxLines < 2) return words.join(' ');
  // choose the split point that best balances two lines
  let best = -1;
  let bestScore = Infinity;
  for (let i = 1; i < words.length; i++) {
    const a = words.slice(0, i).join(' ');
    const b = words.slice(i).join(' ');
    const over = Math.max(0, a.length - maxChars) + Math.max(0, b.length - maxChars);
    const score = over * 10 + Math.abs(a.length - b.length);
    if (score < bestScore) {
      bestScore = score;
      best = i;
    }
  }
  if (best < 0) return words.join(' ');
  return `${words.slice(0, best).join(' ')}\n${words.slice(best).join(' ')}`;
}

/**
 * Map a transcript in SOURCE time onto the edited timeline: keep the words
 * inside each clip, shift by the clip position and divide by its speed.
 */
export function mapWordsToTimeline(words: TranscriptWord[], clips: Clip[]): TranscriptWord[] {
  const out: TranscriptWord[] = [];
  for (const c of clips) {
    if (c.kind === 'image') continue;
    // the words are heard where the clip's audio is (it may be dragged away from the picture)
    const acc = c.start + (c.audioOffset ?? 0);
    const sp = c.speed || 1;
    for (const w of words) {
      const mid = (w.start + w.end) / 2;
      if (mid < c.sourceStart || mid >= c.sourceEnd) continue;
      const s = Math.max(w.start, c.sourceStart);
      const e = Math.min(w.end, c.sourceEnd);
      out.push({ ...w, start: r3(acc + (s - c.sourceStart) / sp), end: r3(acc + (e - c.sourceStart) / sp) });
    }
  }
  return out.sort((x, y) => x.start - y.start);
}

function r3(v: number): number {
  return Math.round(v * 1000) / 1000;
}
