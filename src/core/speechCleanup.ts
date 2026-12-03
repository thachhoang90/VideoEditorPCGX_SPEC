// "Tối ưu video có thoại": find what to cut in a talking video from its
// word-level transcript (source time) — long silences, filler sounds (ừm, ờ…),
// immediate word repeats / stutters, and retakes (the same sentence said again:
// the LAST take is kept, it is usually the cleanest) — then remove those
// ranges from the main track. Pure functions; Gemini suggestions are merged in
// by the caller (state/cleanupActions.ts).
import type { Clip, ProjectDoc, TranscriptWord } from './types';
import { clipDuration, isImageClip, mainClips, uid, withMainClips } from './timeline';

export type CutReason = 'silence' | 'filler' | 'repeat' | 'retake' | 'stumble';

export interface CleanupCut {
  /** Source time (s). */
  start: number;
  end: number;
  reason: CutReason;
  /** The words removed (empty for silences). */
  text?: string;
  /** Who found it: the local rules or Gemini. */
  by?: 'local' | 'gemini';
}

export interface CleanupOptions {
  silence: boolean;
  fillers: boolean;
  repeats: boolean;
  retakes: boolean;
  /** Pauses longer than this (s) are shortened. */
  maxPause: number;
  /** Breathing room kept on each side of speech when a pause is cut (s). */
  pad: number;
}

export const DEFAULT_CLEANUP: CleanupOptions = { silence: true, fillers: true, repeats: true, retakes: true, maxPause: 0.6, pad: 0.15 };

export const REASON_LABEL: Record<CutReason, string> = {
  silence: 'Khoảng lặng',
  filler: 'À / ừ / ừm',
  repeat: 'Lặp từ',
  retake: 'Nói lại (giữ lần sau)',
  stumble: 'Nói vấp',
};

/** Filler sounds that are never real words (Vietnamese + English). */
const FILLERS = new Set(['ừ', 'ừm', 'ừmm', 'ừ ừ', 'ờ', 'ờm', 'ơ', 'ơm', 'ưm', 'ừa', 'hừm', 'hừ', 'hmm', 'hm', 'mm', 'mhm', 'ừhm', 'uhm', 'um', 'umm', 'uh', 'uhh', 'ah', 'ahh', 'er', 'erm', 'eh']);
/** Sounds that are fillers only when they stand alone between pauses ("à", "á" are also real particles). */
const SOFT_FILLERS = new Set(['à', 'á', 'a', 'ạ', 'thì', 'là', 'kiểu', 'nói chung']);

export function normWord(t: string): string {
  return t
    .toLowerCase()
    .normalize('NFC')
    .replace(/[.,!?…;:"'“”‘’()[\]{}«»\-–—]/g, '')
    .trim();
}

function joinText(ws: TranscriptWord[]): string {
  return ws.map((w) => w.text).join(' ').replace(/\s+([,.!?…])/g, '$1');
}

interface Phrase {
  i0: number;
  i1: number; // inclusive word indices
  start: number;
  end: number;
  tokens: string[];
}

/** Phrases split at sentence punctuation or pauses ≥ 0.45 s. */
function phrases(words: TranscriptWord[]): Phrase[] {
  const out: Phrase[] = [];
  let i0 = 0;
  for (let i = 0; i < words.length; i++) {
    const last = i === words.length - 1;
    const endPunct = /[.!?…]$/.test(words[i].text);
    const pause = !last && words[i + 1].start - words[i].end >= 0.45;
    if (last || endPunct || pause) {
      const ws = words.slice(i0, i + 1);
      out.push({ i0, i1: i, start: ws[0].start, end: ws[ws.length - 1].end, tokens: ws.map((w) => normWord(w.text)).filter(Boolean) });
      i0 = i + 1;
    }
  }
  return out;
}

/** How much of the shorter phrase is contained in the longer one (0..1), word order kept. */
export function phraseOverlap(a: string[], b: string[]): number {
  if (!a.length || !b.length) return 0;
  // longest common subsequence / shorter length
  const n = a.length;
  const m = b.length;
  const dp = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(0));
  for (let i = 1; i <= n; i++) for (let j = 1; j <= m; j++) dp[i][j] = a[i - 1] === b[j - 1] ? dp[i - 1][j - 1] + 1 : Math.max(dp[i - 1][j], dp[i][j - 1]);
  return dp[n][m] / Math.min(n, m);
}

/**
 * Local rules. Returns cuts in source time, not overlapping, sorted.
 * `duration`: source length (leading / trailing silence is cut too).
 */
export function detectCuts(words: TranscriptWord[], duration: number, o: CleanupOptions = DEFAULT_CLEANUP): CleanupCut[] {
  const cuts: CleanupCut[] = [];
  const ws = words.filter((w) => w.end > w.start && normWord(w.text));
  if (!ws.length) return [];
  const removed = new Set<number>(); // word indices already cut

  // 1. retakes: a phrase that is said again (mostly the same words) within the
  //    next 3 phrases → drop the earlier take, from its start to the start of
  //    the next phrase. A false start (the earlier one is a prefix) counts too.
  if (o.retakes) {
    const ph = phrases(ws);
    for (let p = 0; p < ph.length; p++) {
      const a = ph[p];
      if (a.tokens.length < 2) continue;
      for (let q = p + 1; q <= Math.min(ph.length - 1, p + 3); q++) {
        const b = ph[q];
        if (b.tokens.length < 2) continue;
        const ov = phraseOverlap(a.tokens, b.tokens);
        const prefix = a.tokens.length <= b.tokens.length && a.tokens.every((t, k) => b.tokens[k] === t);
        if ((ov >= 0.75 && Math.min(a.tokens.length, b.tokens.length) >= 3) || (prefix && a.tokens.length >= 2)) {
          const next = ph[p + 1];
          cuts.push({ start: a.start, end: next.start, reason: 'retake', text: joinText(ws.slice(a.i0, next.i0)), by: 'local' });
          for (let k = a.i0; k < next.i0; k++) removed.add(k);
          break;
        }
      }
    }
  }

  // 2. fillers and 3. immediate repeats ("tôi tôi", "cái này cái này")
  for (let i = 0; i < ws.length; i++) {
    if (removed.has(i)) continue;
    const w = ws[i];
    const t = normWord(w.text);
    const gapBefore = i > 0 ? w.start - ws[i - 1].end : Infinity;
    const gapAfter = i < ws.length - 1 ? ws[i + 1].start - w.end : Infinity;
    if (o.fillers && (FILLERS.has(t) || (SOFT_FILLERS.has(t) && t.length <= 2 && gapBefore >= 0.25 && gapAfter >= 0.25))) {
      cuts.push({ start: w.start, end: w.end, reason: 'filler', text: w.text, by: 'local' });
      removed.add(i);
      continue;
    }
    if (o.repeats) {
      for (const n of [3, 2, 1]) {
        if (i + 2 * n > ws.length) continue;
        const a = ws.slice(i, i + n).map((x) => normWord(x.text));
        const b = ws.slice(i + n, i + 2 * n).map((x) => normWord(x.text));
        const gap = ws[i + n].start - ws[i + n - 1].end;
        if (a.join(' ') === b.join(' ') && gap < 0.6 && !(n === 1 && a[0].length > 12)) {
          cuts.push({ start: w.start, end: ws[i + n].start, reason: 'repeat', text: joinText(ws.slice(i, i + n)), by: 'local' });
          for (let k = i; k < i + n; k++) removed.add(k);
          i += n - 1;
          break;
        }
      }
    }
  }

  // 4. silences between the words that stay
  if (o.silence) {
    const kept = ws.filter((_, i) => !removed.has(i));
    const pad = Math.max(0, o.pad);
    let prevEnd = 0;
    for (let i = 0; i <= kept.length; i++) {
      const nextStart = i < kept.length ? kept[i].start : duration;
      const a = i === 0 ? 0 : prevEnd + pad;
      const b = i === kept.length ? duration : nextStart - pad;
      const gap = nextStart - (i === 0 ? 0 : prevEnd);
      if (gap > o.maxPause && b - a > 0.05) cuts.push({ start: a, end: b, reason: 'silence', by: 'local' });
      if (i < kept.length) prevEnd = kept[i].end;
    }
  }
  return mergeCuts(cuts, duration);
}

const PRIORITY: Record<CutReason, number> = { retake: 5, stumble: 4, repeat: 3, filler: 2, silence: 1 };

/**
 * Non-overlapping, sorted cut list for the log and the edit: more specific
 * reasons (retake > stumble > repeat > filler > silence) keep their ranges,
 * less specific ones only keep what is left around them (so a pause around an
 * "ừm" shows as silence + filler, not one big entry). Touching ranges with the
 * same reason are joined.
 */
export function mergeCuts(cuts: CleanupCut[], duration: number): CleanupCut[] {
  const list = cuts
    .map((c) => ({ ...c, start: Math.max(0, c.start), end: Math.min(duration, c.end) }))
    .filter((c) => c.end - c.start >= 0.04)
    .sort((a, b) => PRIORITY[b.reason] - PRIORITY[a.reason] || a.start - b.start);
  const taken: CleanupCut[] = [];
  for (const c of list) {
    let pieces: Array<[number, number]> = [[c.start, c.end]];
    for (const t of taken) {
      const next: Array<[number, number]> = [];
      for (const [a, b] of pieces) {
        if (t.end <= a || t.start >= b) next.push([a, b]);
        else {
          if (t.start > a) next.push([a, t.start]);
          if (t.end < b) next.push([t.end, b]);
        }
      }
      pieces = next;
    }
    for (const [a, b] of pieces) if (b - a >= 0.04) taken.push({ ...c, start: a, end: b });
  }
  const sorted = taken.sort((a, b) => a.start - b.start);
  const out: CleanupCut[] = [];
  for (const c of sorted) {
    const last = out[out.length - 1];
    if (last && last.reason === c.reason && c.start <= last.end + 0.03) {
      last.end = Math.max(last.end, c.end);
      if (c.text && c.text !== last.text) last.text = last.text ? `${last.text} ${c.text}` : c.text;
    } else out.push({ ...c });
  }
  return out.map((c) => ({ ...c, start: r3(c.start), end: r3(c.end) }));
}

/** Snap Gemini's ranges to word edges so no word is cut in half. */
export function snapToWords(cuts: CleanupCut[], words: TranscriptWord[]): CleanupCut[] {
  if (!words.length) return cuts;
  return cuts.map((c) => {
    const inside = words.filter((w) => (w.start + w.end) / 2 >= c.start && (w.start + w.end) / 2 < c.end);
    if (!inside.length) return c;
    const next = words.find((w) => w.start >= inside[inside.length - 1].end - 1e-6 && !inside.includes(w));
    return { ...c, start: Math.min(c.start, inside[0].start), end: next ? Math.min(Math.max(c.end, inside[inside.length - 1].end), next.start) : Math.max(c.end, inside[inside.length - 1].end) };
  });
}

/**
 * Remove the cut ranges (source time) from every video clip of the main
 * track. Each clip becomes the pieces that remain, placed back to back from
 * where it started; later clips move left by what was removed (gaps between
 * originally separate clips are kept). Returns the new doc and seconds removed.
 */
export function applyCuts(doc: ProjectDoc, cuts: CleanupCut[]): { doc: ProjectDoc; removed: number } {
  const sorted = cuts.slice().sort((a, b) => a.start - b.start);
  const out: Clip[] = [];
  let shift = 0;
  let removedTotal = 0;
  for (const c of mainClips(doc)) {
    const start = c.start - shift;
    if (isImageClip(c)) {
      out.push(shift ? { ...c, start } : c);
      continue;
    }
    const sp = c.speed || 1;
    const pieces: Array<[number, number]> = [];
    let s = c.sourceStart;
    for (const cut of sorted) {
      if (cut.end <= s || cut.start >= c.sourceEnd) continue;
      if (cut.start > s) pieces.push([s, Math.min(cut.start, c.sourceEnd)]);
      s = Math.max(s, cut.end);
      if (s >= c.sourceEnd) break;
    }
    if (s < c.sourceEnd) pieces.push([s, c.sourceEnd]);
    const kept = pieces.filter(([a, b]) => b - a >= 0.08);
    let t = start;
    kept.forEach(([a, b], k) => {
      out.push({ ...c, id: k === 0 ? c.id : uid(), sourceStart: a, sourceEnd: b, start: t, crop: { ...c.crop, keyframes: [...c.crop.keyframes] } });
      t += (b - a) / sp;
    });
    const before = clipDuration(c);
    const after = kept.reduce((acc, [a, b]) => acc + (b - a) / sp, 0);
    shift += before - after;
    removedTotal += before - after;
  }
  return { doc: withMainClips(doc, out), removed: r3(removedTotal) };
}

function r3(v: number): number {
  return Math.round(v * 1000) / 1000;
}
