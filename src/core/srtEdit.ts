// 2.3.8 "Phụ đề sau cắt": the subtitles of the edit as SRT text the user can
// change and apply back. A deleted block cuts its speech out of the video, a
// block whose words were only deleted cuts those words (when the word timings
// are known), any other change of text or time just updates the subtitle.
// Pure functions; the timeline edit itself is done by the caller.
import type { SubtitleCue, TranscriptWord } from './types';
import { diffWords } from './cutScript';
import { uid } from './timeline';

export interface SrtBlock {
  /** The number line of the block (null when missing). */
  index: number | null;
  start: number;
  end: number;
  text: string;
}

function srtTime(t: number): string {
  const ms = Math.max(0, Math.round(t * 1000));
  const p = (n: number, w = 2) => String(n).padStart(w, '0');
  return `${p(Math.floor(ms / 3600000))}:${p(Math.floor((ms % 3600000) / 60000))}:${p(Math.floor((ms % 60000) / 1000))},${p(ms % 1000, 3)}`;
}

const TIME_RE = /(\d{1,2}):(\d{2}):(\d{2})[,.](\d{1,3})/;

function parseTime(s: string): number | null {
  const m = TIME_RE.exec(s);
  if (!m) return null;
  return Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]) + Number(m[4].padEnd(3, '0')) / 1000;
}

/** Cues as SRT text (numbered from 1, "\n" line ends). */
export function cuesToSrtText(cues: Array<Pick<SubtitleCue, 'start' | 'end' | 'text'>>): string {
  return cues
    .slice()
    .sort((a, b) => a.start - b.start)
    .map((c, i) => `${i + 1}\n${srtTime(c.start)} --> ${srtTime(c.end)}\n${c.text}\n`)
    .join('\n');
}

export class SrtEditError extends Error {}

/** SRT text → blocks, keeping the number of each block. */
export function parseSrtBlocks(text: string): SrtBlock[] {
  const blocks = text.replace(/^﻿/, '').replace(/\r\n?/g, '\n').split(/\n\s*\n/);
  const out: SrtBlock[] = [];
  blocks.forEach((b) => {
    const lines = b.split('\n').filter((l, i, arr) => !(l.trim() === '' && (i === 0 || i === arr.length - 1)));
    if (!lines.length) return;
    const ti = lines.findIndex((l) => l.includes('-->'));
    if (ti < 0) {
      if (lines.some((l) => l.trim())) throw new SrtEditError(`Không đọc được khối phụ đề "${lines.join(' ').slice(0, 60)}": thiếu dòng thời gian "00:00:01,000 --> 00:00:03,000".`);
      return;
    }
    const [a, z] = lines[ti].split('-->');
    const start = parseTime(a);
    const end = parseTime(z);
    if (start === null || end === null) throw new SrtEditError(`Dòng thời gian không hợp lệ: "${lines[ti].trim()}".`);
    if (end <= start) throw new SrtEditError(`Thời gian kết thúc phải sau thời gian bắt đầu: "${lines[ti].trim()}".`);
    const idx = ti > 0 && /^\d+$/.test(lines[ti - 1].trim()) ? Number(lines[ti - 1].trim()) : null;
    out.push({ index: idx, start, end, text: lines.slice(ti + 1).join('\n').trim() });
  });
  return out;
}

export interface SrtEditPlan {
  /** Subtitles after the edit, still on the CURRENT timeline (before any cut). */
  cues: SubtitleCue[];
  /** Timeline ranges whose speech must be cut out of the video. */
  cutRanges: Array<{ start: number; end: number; text: string }>;
  stats: { deleted: number; edited: number; retimed: number; added: number; wordCuts: number };
  changed: boolean;
}

/**
 * Compare the edited blocks with the current cues (sorted by start). Blocks
 * are matched by their number; `words` are the transcript words mapped onto
 * the timeline (null when there is no transcript: then a deleted block cuts
 * its whole time range and word deletions only change the text).
 */
export function planSrtEdit(orig: SubtitleCue[], edited: SrtBlock[], words: TranscriptWord[] | null): SrtEditPlan {
  const cues = orig.slice().sort((a, b) => a.start - b.start);
  const stats = { deleted: 0, edited: 0, retimed: 0, added: 0, wordCuts: 0 };
  const byIndex = new Map<number, SrtBlock>();
  const extra: SrtBlock[] = [];
  for (const b of edited) {
    if (b.index !== null && b.index >= 1 && b.index <= cues.length && !byIndex.has(b.index)) byIndex.set(b.index, b);
    else extra.push(b);
  }
  const ws = (words ?? []).filter((w) => w.end > w.start).sort((a, b) => a.start - b.start);
  const inCue = (c: Pick<SubtitleCue, 'start' | 'end'>) => ws.filter((w) => (w.start + w.end) / 2 >= c.start && (w.start + w.end) / 2 < c.end);
  const out: SubtitleCue[] = [];
  const cutRanges: SrtEditPlan['cutRanges'] = [];
  cues.forEach((c, i) => {
    const b = byIndex.get(i + 1);
    if (!b) {
      stats.deleted++;
      const cw = inCue(c);
      if (cw.length) {
        const after = ws.find((w) => w.start >= cw[cw.length - 1].end - 1e-6 && !cw.includes(w));
        const end = after ? Math.min(after.start, cw[cw.length - 1].end + 0.3) : cw[cw.length - 1].end + 0.1;
        cutRanges.push({ start: Math.max(0, cw[0].start - 0.04), end, text: c.text.replace(/\n/g, ' ') });
      } else cutRanges.push({ start: c.start, end: c.end, text: c.text.replace(/\n/g, ' ') });
      return;
    }
    const retimed = Math.abs(b.start - c.start) > 0.005 || Math.abs(b.end - c.end) > 0.005;
    const textChanged = b.text.replace(/\s+/g, ' ').trim() !== c.text.replace(/\s+/g, ' ').trim();
    if (retimed) stats.retimed++;
    if (textChanged) {
      stats.edited++;
      const cw = inCue(c);
      if (cw.length) {
        const d = diffWords(cw, [b.text]);
        for (const r of d.cuts) cutRanges.push(r);
        stats.wordCuts += d.cuts.length;
      }
    }
    out.push({ ...c, start: b.start, end: b.end, text: b.text });
  });
  for (const b of extra) {
    stats.added++;
    out.push({ id: uid('s'), start: b.start, end: b.end, text: b.text });
  }
  out.sort((a, b) => a.start - b.start);
  const changed = stats.deleted + stats.edited + stats.retimed + stats.added > 0;
  return { cues: out, cutRanges: cutRanges.sort((a, b) => a.start - b.start), stats, changed };
}
