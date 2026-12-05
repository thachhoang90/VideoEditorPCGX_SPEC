// 2.4 "AI edit Video" có duyệt: the review script ("Kịch bản duyệt") between
// "Bước 1 · Chép lời + AI đề xuất" and "Bước 2 · Duyệt và cắt".
//
// Step 1 never touches the timeline: it renders the words (source time) of
// the main track with the proposed cuts, in the layout of a hand-written
// cutting script (tomtat1.txt):
//
//   [ĐOẠN 1 – Mở đầu | Nguồn: 00:01.00 - 00:30.20]
//   (Đề xuất cắt: 2 chỗ trong câu, 1 khoảng lặng)
//   Xin chào [-ừm-] quý vị phụ huynh. [-…0,8s-]
//   Có một số phụ huynh {ừm? 0,3s} hỏi bác sĩ rằng:
//   --------------------------------------------------------------------
//   [CẮT BỎ – Hậu trường / ngoài lề | Nguồn: 00:31.20 - 01:06.05 | 34,8 s]
//     “cắt lại nhé anh ơi…”
//   --------------------------------------------------------------------
//
// [-…-] marks a proposed cut (words, or a pause "…0,8s"); removing the
// brackets keeps it. Deleting words cuts them. {ừm? 0,3s} is speech heard
// between two words without any word (often an untranscribed ừm / ờ): it is
// kept unless deleted. Changing a word (not deleting it) only fixes the
// subtitle text. [CẮT BỎ …] → [GIỮ …] keeps a whole block, the "Nguồn"
// times of a part can be widened / narrowed.
//
// Step 2 reads the edited text back, aligns it with the word timings and
// returns the cut list (source time) that the caller refines (quietest
// point), applies, smooths and turns into subtitles. Pure functions.
import type { CleanupReason, Clip, TranscriptWord } from './types';
import { REASON_LABEL, fillerKind, mergeCuts, normWord, speechThreshold, type CleanupCut, type CleanupOptions, type EnergyEnvelope } from './speechCleanup';
import { align, fmtT, parseT, SCRIPT_RULE, SCRIPT_SEP } from './cutScript';
import { clipEnd, isImageClip } from './timeline';
import { byteToDb } from './audioAnalysis';

export interface VoiceGap {
  /** Source time (s). */
  start: number;
  end: number;
}

export interface ReviewInput {
  name: string;
  topic?: string;
  /** Where the transcript / proposal came from. */
  sourceLabel?: string;
  sourceDuration: number;
  /** Main-track clips (the review covers the source ranges they show). */
  clips: Clip[];
  /** Transcript words (source time). */
  words: TranscriptWord[];
  /** Proposed cuts (source time, merged). */
  cuts: CleanupCut[];
  /** Speech without words (source time). */
  voice: VoiceGap[];
  sections?: Array<{ start: number; title: string }>;
}

export type ReviewUnit =
  | { kind: 'w'; w: TranscriptWord; cut: boolean; text: string }
  /** A pause (or another cut without words). `auto`: its mark was deleted, the silence rule decides. */
  | { kind: 'p'; start: number; end: number; cut: boolean; reason: CleanupReason; auto?: boolean }
  | { kind: 'v'; start: number; end: number; cut: boolean };

export interface ReviewPart {
  kind: 'part';
  a: number;
  b: number;
  head: string;
  units: ReviewUnit[];
}

export interface ReviewBlock {
  kind: 'block';
  a: number;
  b: number;
  head: string;
  quote?: string;
}

export type ReviewSeg = ReviewPart | ReviewBlock;

export class ReviewError extends Error {}

const PRI: Record<CleanupReason, number> = { manual: 7, offscript: 6, retake: 5, stumble: 4, repeat: 3, filler: 2, silence: 1 };
const MAJOR_REASONS: CleanupReason[] = ['retake', 'offscript', 'manual'];
const r3 = (v: number) => Math.round(v * 1000) / 1000;
const mid = (w: { start: number; end: number }) => (w.start + w.end) / 2;
const sec = (v: number) => `${Math.max(0.1, v).toFixed(1).replace('.', ',')}s`;

/** Words with a duration and some text, by start time (the same objects). */
export function prepWords(words: TranscriptWord[]): TranscriptWord[] {
  return words.filter((w) => w.end > w.start && normWord(w.text)).sort((a, b) => a.start - b.start);
}

/** Source ranges shown by the video clips of the main track (merged). */
export function coverage(clips: Clip[]): Array<[number, number]> {
  const r = clips
    .filter((c) => !isImageClip(c))
    .map((c) => [c.sourceStart, c.sourceEnd] as [number, number])
    .sort((x, y) => x[0] - y[0]);
  const out: Array<[number, number]> = [];
  for (const [a, b] of r) {
    const last = out[out.length - 1];
    if (last && a <= last[1] + 0.02) last[1] = Math.max(last[1], b);
    else out.push([a, b]);
  }
  return out;
}

const inCov = (t: number, cov: Array<[number, number]>) => cov.some(([a, b]) => t >= a && t < b);

/** "Signature" of the main track, to know whether the timeline changed after step 1. */
export function clipsSignature(clips: Clip[]): string {
  return clips.map((c) => (isImageClip(c) ? 'img' : `${c.sourceStart.toFixed(3)}-${c.sourceEnd.toFixed(3)}`)).join('|');
}

function reasonFor(a: number, b: number, cuts: CleanupCut[]): { reason: CleanupReason | null; text: string } {
  let best: CleanupReason | null = null;
  const texts: string[] = [];
  for (const c of cuts) {
    if (c.end <= a + 0.01 || c.start >= b - 0.01) continue;
    if (!best || PRI[c.reason] > PRI[best]) best = c.reason;
    if (c.text) texts.push(c.text);
  }
  return { reason: best, text: texts.join(' ').slice(0, 240) };
}

// ---------------- layout of the proposal ----------------

interface Span {
  kind: 'part' | 'block';
  a: number;
  b: number;
  title?: string;
}

/**
 * Parts kept and blocks removed: a run of touching cuts becomes a block
 * ([CẮT BỎ …]) when it is long (≥ 3 s) or a retake / off-script piece of
 * ≥ 1,5 s; smaller cuts stay inside the sentences.
 */
function layoutSpans(input: ReviewInput, pw: TranscriptWord[]): Span[] {
  const cov = coverage(input.clips);
  const cuts = input.cuts.slice().sort((x, y) => x.start - y.start);
  const out: Span[] = [];
  for (const [ra, rb] of cov) {
    const runs: Array<{ a: number; b: number; cuts: CleanupCut[] }> = [];
    for (const c0 of cuts) {
      const c = { ...c0, start: Math.max(ra, c0.start), end: Math.min(rb, c0.end) };
      if (c.end - c.start < 0.04) continue;
      const last = runs[runs.length - 1];
      if (last && c.start - last.b <= 0.05) {
        last.b = Math.max(last.b, c.end);
        last.cuts.push(c);
      } else runs.push({ a: c.start, b: c.end, cuts: [c] });
    }
    const major = runs.filter((r) => {
      const len = r.b - r.a;
      const best = r.cuts.reduce<CleanupReason | null>((m, c) => (!m || PRI[c.reason] > PRI[m] ? c.reason : m), null);
      return len >= 3 || (len >= 1.5 && !!best && MAJOR_REASONS.includes(best));
    });
    const local: Span[] = [];
    let pos = ra;
    for (const m of major) {
      if (m.a - pos > 0.01) local.push({ kind: 'part', a: pos, b: m.a });
      local.push({ kind: 'block', a: m.a, b: m.b });
      pos = m.b;
    }
    if (rb - pos > 0.01) local.push({ kind: 'part', a: pos, b: rb });
    // a short part without any word between two blocks (or at an edge) joins the removal
    for (let i = 0; i < local.length; i++) {
      const s = local[i];
      if (s.kind !== 'part' || s.b - s.a >= 0.6) continue;
      if (pw.some((w) => mid(w) >= s.a && mid(w) < s.b)) continue;
      const prevBlock = local[i - 1]?.kind === 'block';
      const nextBlock = local[i + 1]?.kind === 'block';
      if ((prevBlock || i === 0) && (nextBlock || i === local.length - 1) && (prevBlock || nextBlock)) s.kind = 'block';
    }
    for (const s of local) {
      const last = out[out.length - 1];
      if (s.kind === 'block' && last?.kind === 'block' && Math.abs(last.b - s.a) < 0.02) last.b = s.b;
      else out.push({ ...s });
    }
  }
  // section titles (Gemini): the last one that began before a part, then a new piece at each one inside it
  const sections = (input.sections ?? []).slice().sort((x, y) => x.start - y.start);
  let si = 0;
  let title: string | undefined;
  const final: Span[] = [];
  for (const s of out) {
    if (s.kind === 'block') {
      final.push(s);
      continue;
    }
    while (si < sections.length && sections[si].start <= s.a + 0.5) title = sections[si++].title;
    let a = s.a;
    let t = title;
    title = undefined;
    while (si < sections.length && sections[si].start < s.b - 0.5) {
      const sc = sections[si++];
      const w = pw.find((x) => x.start >= sc.start - 0.05 && x.start < s.b);
      const at = w ? w.start : sc.start;
      // a piece without any word before the title (a pause) stays with it
      if (at - a >= 1 && pw.some((x) => mid(x) >= a && mid(x) < at)) {
        final.push({ kind: 'part', a, b: at, title: t });
        a = at;
      }
      t = sc.title;
    }
    final.push({ kind: 'part', a, b: s.b, title: t });
  }
  return final;
}

/** Words that sat in a removed block of the proposal (not written in any line). */
function blockedWords(input: ReviewInput, pw: TranscriptWord[]): Set<TranscriptWord> {
  const blocks = layoutSpans(input, pw).filter((s) => s.kind === 'block');
  return new Set(pw.filter((w) => blocks.some((b) => mid(w) >= b.a && mid(w) < b.b)));
}

/** The units of a part as proposed (every unit in its proposed state). */
function proposedUnits(a: number, b: number, input: ReviewInput, pw: TranscriptWord[], cov: Array<[number, number]>, skip: Set<TranscriptWord>): ReviewUnit[] {
  const cuts = input.cuts;
  const units: ReviewUnit[] = [];
  const words = pw.filter((w) => mid(w) >= a && mid(w) < b && inCov(mid(w), cov) && !skip.has(w));
  for (const w of words) units.push({ kind: 'w', w, cut: cuts.some((c) => mid(w) >= c.start && mid(w) < c.end), text: w.text });
  for (const c of cuts) {
    if (c.start < a - 1e-3 || c.start >= b || c.end - c.start < 0.04) continue;
    if (pw.some((w) => mid(w) >= c.start && mid(w) < c.end)) continue;
    units.push({ kind: 'p', start: c.start, end: Math.min(c.end, b), cut: true, reason: c.reason });
  }
  for (const v of input.voice) {
    const m = mid(v);
    if (m < a || m >= b || !inCov(m, cov)) continue;
    if (cuts.some((c) => m >= c.start && m < c.end)) continue;
    units.push({ kind: 'v', start: v.start, end: v.end, cut: false });
  }
  return sortUnits(units);
}

function uStart(u: ReviewUnit): number {
  return u.kind === 'w' ? u.w.start : u.start;
}

function sortUnits(units: ReviewUnit[]): ReviewUnit[] {
  return units.sort((x, y) => uStart(x) - uStart(y));
}

/** The review as proposed by step 1. */
export function proposalDoc(input: ReviewInput): ReviewSeg[] {
  const pw = prepWords(input.words);
  const cov = coverage(input.clips);
  const segs: ReviewSeg[] = [];
  let n = 0;
  for (const s of layoutSpans(input, pw)) {
    if (s.kind === 'block') {
      const r = reasonFor(s.a, s.b, input.cuts);
      const said = pw.filter((w) => mid(w) >= s.a && mid(w) < s.b).map((w) => w.text);
      const quote = said.length ? joinWords(said).slice(0, 240) : r.text;
      segs.push({ kind: 'block', a: s.a, b: s.b, head: `CẮT BỎ – ${r.reason ? REASON_LABEL[r.reason] : 'Đã cắt'}`, quote: quote || undefined });
    } else {
      n++;
      segs.push({ kind: 'part', a: s.a, b: s.b, head: `ĐOẠN ${n}${s.title ? ` – ${s.title.replace(/[|\]\[]/g, ' ').trim()}` : ''}`, units: proposedUnits(s.a, s.b, input, pw, cov, new Set()) });
    }
  }
  return segs;
}

// ---------------- text ----------------

function joinWords(ws: string[]): string {
  return ws.filter(Boolean).join(' ').replace(/\s+([,.!?…;:])/g, '$1');
}

/** One part as lines of text: kept words plain, proposed cuts in [- -]. */
export function unitLines(units: ReviewUnit[]): string[] {
  const lines: string[] = [];
  let cur: string[] = [];
  let words = 0;
  const flush = () => {
    if (cur.length) lines.push(cur.join(' ').replace(/\s+([,.!?…;:])/g, '$1'));
    cur = [];
    words = 0;
  };
  const breakAfter = (text: string) => /[.!?…]$/.test(text) || (words >= 10 && /[,;:]$/.test(text)) || words >= 16;
  for (let i = 0; i < units.length; i++) {
    const u = units[i];
    if (u.kind === 'w' && u.cut) {
      // a run of cut words in one marker; cut pauses inside the run are implied
      const texts: string[] = [];
      let j = i;
      let lastText = '';
      for (; j < units.length; j++) {
        const x = units[j];
        if (x.kind === 'w' && x.cut) {
          texts.push(x.text);
          lastText = x.text;
          continue;
        }
        if (x.kind === 'p' && x.auto) continue;
        if (x.kind !== 'w' && x.cut) {
          const more = units.slice(j + 1).find((y) => !(y.kind !== 'w' && (y.cut || (y.kind === 'p' && y.auto))));
          if (more && more.kind === 'w' && more.cut) continue;
        }
        break;
      }
      cur.push(`[-${joinWords(texts)}-]`);
      words += texts.length;
      i = j - 1;
      if (breakAfter(lastText)) flush();
      continue;
    }
    if (u.kind === 'w') {
      cur.push(u.text);
      words++;
      if (breakAfter(u.text)) flush();
      continue;
    }
    if (u.kind === 'p' && u.auto) continue;
    const d = sec(u.end - u.start);
    const mark = u.kind === 'p' ? (u.cut ? `[-…${d}-]` : `…${d}`) : u.cut ? `[-{ừm? ${d}}-]` : `{ừm? ${d}}`;
    // a pause right after a sentence stays on that sentence's line
    if (u.kind === 'p' && !cur.length && lines.length) lines[lines.length - 1] += ` ${mark}`;
    else {
      cur.push(mark);
      if (u.kind === 'p' && u.end - u.start >= 0.7 && cur.length > 1) flush();
    }
  }
  flush();
  return lines;
}

function partNote(lines: string[]): string | null {
  const text = lines.join(' ');
  const marks = [...text.matchAll(/\[-([\s\S]*?)-\]/g)].map((m) => m[1].trim());
  const pauses = marks.filter((m) => /^(?:…|\.{2,})\d/.test(m)).length;
  const voiceCut = marks.filter((m) => m.startsWith('{')).length;
  const runs = marks.length - pauses - voiceCut;
  const voice = (text.match(/\{ừm\?/g) ?? []).length - voiceCut;
  const bits = [runs ? `${runs} chỗ trong câu` : '', pauses ? `${pauses} khoảng lặng` : '', voiceCut ? `${voiceCut} chỗ có tiếng không có chữ` : ''].filter(Boolean);
  const parts = [bits.length ? `Đề xuất cắt: ${bits.join(', ')}` : '', voice > 0 ? `${voice} chỗ có tiếng nhưng không có chữ {ừm?}` : ''].filter(Boolean);
  return parts.length ? `(${parts.join('; ')})` : null;
}

export interface ReviewHeader {
  name: string;
  topic?: string;
  sourceLabel?: string;
  sourceDuration: number;
}

export const REVIEW_HELP = [
  'Cách duyệt: [-…-] là chỗ AI đề xuất cắt: bỏ dấu [- -] (giữ chữ bên trong) để giữ lại; xóa chữ để cắt thêm; sửa chữ (không xóa) chỉ sửa phụ đề.',
  '{ừm? 0,3s} là tiếng nói không có chữ (thường là ừm, ờ): xóa đi để cắt. …0,8s là khoảng lặng. Đổi [CẮT BỎ …] thành [GIỮ …] để giữ cả khối; sửa mốc "Nguồn" để nới / thu một đoạn.',
];

/** The full review text. */
export function renderReview(segs: ReviewSeg[], h: ReviewHeader, cutCount?: { n: number; summary: string }): string {
  const lines: string[] = [];
  lines.push(`KỊCH BẢN DUYỆT: ${h.name}`);
  if (h.topic) lines.push(`Chủ đề: ${h.topic}`);
  if (h.sourceLabel) lines.push(`Chép lời và đề xuất: ${h.sourceLabel}`);
  const kept = keptSeconds(segs);
  lines.push(`Bản gốc ${fmtT(h.sourceDuration)} · lời giữ lại dự kiến ${fmtT(kept)}${cutCount ? ` · AI đề xuất cắt ${cutCount.n} chỗ${cutCount.summary ? ` (${cutCount.summary})` : ''}` : ''}`);
  lines.push(...REVIEW_HELP);
  lines.push(SCRIPT_RULE);
  for (const s of segs) {
    if (s.kind === 'block') {
      lines.push('', SCRIPT_SEP, `[${s.head} | Nguồn: ${fmtT(s.a)} - ${fmtT(s.b)} | ${(s.b - s.a).toFixed(1).replace('.', ',')} s]`);
      if (s.quote) lines.push(`  “${s.quote.replace(/[“”]/g, '"')}”`);
      lines.push(SCRIPT_SEP);
      continue;
    }
    lines.push('', `[${s.head} | Nguồn: ${fmtT(s.a)} - ${fmtT(s.b)}]`);
    const text = unitLines(s.units);
    const note = partNote(text);
    if (note) lines.push(note);
    lines.push(...(text.length ? text : ['(không có lời nói)']));
  }
  return lines.join('\n') + '\n';
}

/** Seconds kept by the review (parts minus their cut units), before refining. */
export function keptSeconds(segs: ReviewSeg[]): number {
  let t = 0;
  for (const s of segs) {
    if (s.kind !== 'part') continue;
    t += s.b - s.a;
    for (const u of s.units) {
      if (!u.cut) continue;
      t -= u.kind === 'w' ? u.w.end - u.w.start : u.end - u.start;
    }
  }
  return Math.max(0, t);
}

// ---------------- reading the edited text ----------------

export type ParsedItem =
  | { kind: 'keep'; a: number; b: number; head: string; lines: string[]; keepAll: boolean; line: number }
  | { kind: 'removed'; a: number; b: number; head: string; line: number };

const SRC_RE = /Nguồn\s*:\s*([\d:.,]+)\s*[-–—]\s*([\d:.,]+)/i;
// tomtat1.txt style: "[CẮT BỎ HẬU TRƯỜNG: 00:31 - 01:06]"
const ALT_RE = /:\s*([\d:.,]+)\s*[-–—]\s*([\d:.,]+)\s*\]\s*$/;

/** Read the edited review. Lines outside a part (title, help, separators) are ignored. */
export function parseReviewScript(text: string): ParsedItem[] {
  const out: ParsedItem[] = [];
  let cur: Extract<ParsedItem, { kind: 'keep' }> | null = null;
  const lines = text.replace(/^﻿/, '').replace(/\r\n?/g, '\n').split('\n');
  lines.forEach((raw, i) => {
    const line = raw.trim();
    if (!line) return;
    if (/^[=\-–—]{6,}$/.test(line)) {
      cur = null;
      return;
    }
    if (line.startsWith('[') && !line.startsWith('[-')) {
      const inner = line.slice(1).trim();
      const up = inner.toUpperCase();
      const m = SRC_RE.exec(line) ?? ALT_RE.exec(line);
      if (!m) {
        if (/^(CHÈN|CHEN|GHI CHÚ|GHI CHU)/.test(up)) return; // editor notes ("[CHÈN THẺ CÂU HỎI 1]: …")
        throw new ReviewError(`Dòng ${i + 1}: thiếu mốc "Nguồn: mm:ss - mm:ss" ("${line.slice(0, 60)}").`);
      }
      const a = parseT(m[1]);
      const b = parseT(m[2]);
      if (a === null || b === null) throw new ReviewError(`Dòng ${i + 1}: mốc thời gian không đọc được.`);
      if (b <= a) throw new ReviewError(`Dòng ${i + 1}: mốc cuối phải lớn hơn mốc đầu.`);
      const head = inner.split('|')[0].replace(ALT_RE, '').replace(/\]\s*$/, '').trim().replace(/:$/, '').trim();
      if (/^(CẮT|CAT)/.test(up)) {
        out.push({ kind: 'removed', a, b, head, line: i + 1 });
        cur = null;
      } else {
        cur = { kind: 'keep', a, b, head, lines: [], keepAll: /^(GIỮ|GIU)/.test(up), line: i + 1 };
        out.push(cur);
      }
      return;
    }
    if (!cur) return;
    if (line.startsWith('“') || line.startsWith('"') || /^\(.*\)$/.test(line)) return; // quotes of removed text, notes
    cur.lines.push(line);
  });
  return out;
}

type Tok = { kind: 'w'; text: string; key: string; cut: boolean } | { kind: 'p' | 'v'; cut: boolean };

const TOK_RE = /\[-([\s\S]*?)-\]|\{([^{}]*)\}|(\S+)/g;
const PAUSE_IN = /^\s*(?:…|\.{2,})\s*\d/;
const PAUSE_TOKEN = /^(?:…|\.{2,})\d+(?:[.,]\d+)?s?[,.;]?$/;

function clean(t: string): string {
  return t.replace(/\[-|-\]|[{}]/g, '').trim();
}

/** Tokens of the lines of a part: words (cut when in [- -]), pauses, speech without words. */
export function tokenize(lines: string[]): Tok[] {
  const out: Tok[] = [];
  const src = lines.join(' ');
  for (const m of src.matchAll(TOK_RE)) {
    if (m[1] !== undefined) {
      const c = m[1].trim();
      if (/^\{[^{}]*\}$/.test(c)) out.push({ kind: 'v', cut: true });
      else if (PAUSE_IN.test(c)) out.push({ kind: 'p', cut: true });
      else
        for (const t of c.split(/\s+/)) {
          const x = clean(t);
          if (normWord(x)) out.push({ kind: 'w', text: x, key: normWord(x), cut: true });
        }
    } else if (m[2] !== undefined) out.push({ kind: 'v', cut: false });
    else {
      const t = m[3];
      if (PAUSE_TOKEN.test(t)) {
        out.push({ kind: 'p', cut: false });
        continue;
      }
      const x = clean(t);
      if (normWord(x)) out.push({ kind: 'w', text: x, key: normWord(x), cut: false });
    }
  }
  return out;
}

/** Without accents, for "is this typed word a fix of that word". */
function bare(s: string): string {
  return normWord(s)
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/đ/g, 'd');
}

function similarity(a: string, b: string): number {
  const x = bare(a);
  const y = bare(b);
  if (!x || !y) return 0;
  if (x === y) return 1;
  const dp = Array.from({ length: x.length + 1 }, (_, i) => [i, ...new Array<number>(y.length).fill(0)]);
  for (let j = 1; j <= y.length; j++) dp[0][j] = j;
  for (let i = 1; i <= x.length; i++)
    for (let j = 1; j <= y.length; j++) dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + (x[i - 1] === y[j - 1] ? 0 : 1));
  return 1 - dp[x.length][y.length] / Math.max(x.length, y.length);
}

/**
 * Assign each typed token of a gap to one removed word (in order) so the
 * total similarity is the largest; returns, per removed word, the token index
 * or -1 (that word was deleted).
 */
function bestAssign(removed: TranscriptWord[], typed: Array<Extract<Tok, { kind: 'w' }>>): number[] {
  const n = removed.length;
  const m = typed.length;
  const score = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(-Infinity));
  const pick = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(0));
  score[0][0] = 0;
  for (let i = 0; i <= n; i++)
    for (let j = 0; j <= m; j++) {
      if (score[i][j] === -Infinity) continue;
      // removed word i deleted
      if (i < n && score[i][j] > score[i + 1][j]) {
        score[i + 1][j] = score[i][j];
        pick[i + 1][j] = 0;
      }
      // removed word i takes token j
      if (i < n && j < m) {
        const v = score[i][j] + 0.01 + similarity(removed[i].text, typed[j].text);
        if (v > score[i + 1][j + 1]) {
          score[i + 1][j + 1] = v;
          pick[i + 1][j + 1] = 1;
        }
      }
    }
  const out = new Array<number>(n).fill(-1);
  let i = n;
  let j = m;
  while (i > 0) {
    if (pick[i][j] === 1) {
      out[i - 1] = j - 1;
      j--;
    }
    i--;
  }
  return out;
}

function anchorOf(u: ReviewUnit, words: TranscriptWord[]): number {
  const t = uStart(u);
  let k = -1;
  for (let i = 0; i < words.length; i++) if (words[i].start < t) k = i;
  return k;
}

/**
 * Apply the tokens of an edited part to its proposed units: the word
 * decisions (kept / cut / text fixed) come from the alignment of the words,
 * pauses and speech-without-words from where their marks sit between words.
 */
export function alignPart(units: ReviewUnit[], lines: string[]): ReviewUnit[] {
  const toks = tokenize(lines);
  const wUnits = units.filter((u): u is Extract<ReviewUnit, { kind: 'w' }> => u.kind === 'w');
  const ws = wUnits.map((u) => u.w);
  const wToks = toks.map((t, j) => ({ t, j })).filter((x): x is { t: Extract<Tok, { kind: 'w' }>; j: number } => x.t.kind === 'w');
  const pairs = align(
    wUnits.map((u) => normWord(u.text)),
    wToks.map((x) => x.t.key),
  );
  const res = new Map<TranscriptWord, { cut: boolean; text: string }>();
  const tokOrig = new Map<number, number>(); // token index (in toks) → word index
  const setWord = (i: number, tok: Extract<Tok, { kind: 'w' }> | null, cut?: boolean) => {
    const u = wUnits[i];
    if (!tok) res.set(u.w, { cut: cut ?? true, text: u.text });
    else res.set(u.w, { cut: tok.cut, text: tok.cut ? u.text : tok.text });
  };
  let pi = 0;
  let pj = 0;
  let prefix = '';
  for (const [i, j] of [...pairs, [wUnits.length, wToks.length] as [number, number]]) {
    const removed = wUnits.slice(pi, i).map((u) => u.w);
    const typed = wToks.slice(pj, j);
    if (removed.length && !typed.length) removed.forEach((_, k) => setWord(pi + k, null, true));
    else if (removed.length && typed.length) {
      if (removed.length <= typed.length) {
        // more (or as many) words typed: shared out, all kept unless all marked
        removed.forEach((_, k) => {
          const from = Math.floor((k * typed.length) / removed.length);
          const to = Math.floor(((k + 1) * typed.length) / removed.length);
          const slice = typed.slice(from, to);
          const kept = slice.filter((x) => !x.t.cut);
          const u = wUnits[pi + k];
          res.set(u.w, kept.length ? { cut: false, text: kept.map((x) => x.t.text).join(' ') } : { cut: true, text: u.text });
          for (const x of slice) tokOrig.set(x.j, pi + k);
        });
      } else {
        const as = bestAssign(
          removed,
          typed.map((x) => x.t),
        );
        as.forEach((ti, k) => {
          if (ti < 0) setWord(pi + k, null, true);
          else {
            setWord(pi + k, typed[ti].t);
            tokOrig.set(typed[ti].j, pi + k);
          }
        });
      }
    } else if (typed.length) {
      // typed-in words with no word under them join the word before (or, at the start, the word after)
      const extra = typed.filter((x) => !x.t.cut).map((x) => x.t.text);
      if (extra.length && pi > 0) {
        const h = wUnits[pi - 1];
        const cur = res.get(h.w) ?? { cut: false, text: h.text };
        if (!cur.cut) res.set(h.w, { cut: false, text: `${cur.text} ${extra.join(' ')}` });
      } else if (extra.length) prefix = extra.join(' ');
    }
    if (i < wUnits.length && j < wToks.length) {
      setWord(i, wToks[j].t);
      const r = res.get(wUnits[i].w)!;
      if (prefix && !r.cut) res.set(wUnits[i].w, { cut: false, text: `${prefix} ${r.text}` });
      prefix = '';
      tokOrig.set(wToks[j].j, i);
    }
    pi = i + 1;
    pj = j + 1;
  }
  // pauses and speech-without-words: placed by the words around their mark
  const gapUnits = units.map((u, k) => ({ u, k, anchor: anchorOf(u, ws) })).filter((x) => x.u.kind !== 'w');
  const taken = new Set<number>();
  const gapRes = new Map<number, boolean>();
  toks.forEach((t, j) => {
    if (t.kind === 'w') return;
    let prev = -1;
    let next = ws.length;
    for (let x = j - 1; x >= 0; x--)
      if (tokOrig.has(x)) {
        prev = tokOrig.get(x)!;
        break;
      }
    for (let x = j + 1; x < toks.length; x++)
      if (tokOrig.has(x)) {
        next = tokOrig.get(x)!;
        break;
      }
    const cand = gapUnits.find((g) => !taken.has(g.k) && g.u.kind === t.kind && g.anchor >= prev && g.anchor <= Math.max(prev, next - 1));
    if (cand) {
      taken.add(cand.k);
      gapRes.set(cand.k, t.cut);
    }
  });
  return units.map((u, k) => {
    if (u.kind === 'w') {
      const r = res.get(u.w);
      return r ? { ...u, cut: r.cut, text: r.text } : { ...u, cut: true };
    }
    // speech without words whose mark was deleted is cut; a pause whose mark was deleted
    // (or that sat inside a run of cut words) follows the silence rule
    if (gapRes.has(k)) return u.kind === 'p' ? { ...u, cut: gapRes.get(k)!, auto: false } : { ...u, cut: gapRes.get(k)! };
    return u.kind === 'p' ? { ...u, cut: false, auto: true } : { ...u, cut: true };
  });
}

/** The edited text as a review (parts with their decided units, blocks). */
export function readReview(text: string, input: ReviewInput): ReviewSeg[] {
  const items = parseReviewScript(text);
  if (!items.some((i) => i.kind === 'keep')) throw new ReviewError('Kịch bản duyệt không còn đoạn nào được giữ (dòng [ĐOẠN … | Nguồn: …]).');
  const pw = prepWords(input.words);
  const cov = coverage(input.clips);
  const blocked = blockedWords(input, pw);
  const dur = input.sourceDuration;
  const segs: ReviewSeg[] = [];
  for (const it of items) {
    const a = Math.max(0, Math.min(dur, it.a));
    const b = Math.max(0, Math.min(dur, it.b));
    if (b - a < 0.02) continue;
    if (it.kind === 'removed') {
      segs.push({ kind: 'block', a, b, head: it.head });
      continue;
    }
    const typed = it.lines.filter((l) => l !== '(không có lời nói)');
    // words brought back (they were in a removed block: not in any line) are kept as they are
    const back: ReviewUnit[] = pw
      .filter((w) => mid(w) >= a && mid(w) < b && inCov(mid(w), cov) && blocked.has(w))
      .map((w) => ({ kind: 'w', w, cut: false, text: w.text }));
    let units = proposedUnits(a, b, input, pw, cov, blocked);
    if (it.keepAll) units = units.map((u) => ({ ...u, cut: false }));
    else if (typed.length) units = alignPart(units, typed);
    // a part without any line of text keeps its words (delete the part from its [ĐOẠN …] line to drop it)
    else units = units.map((u) => (u.kind === 'w' ? { ...u, cut: false } : u));
    segs.push({ kind: 'part', a, b, head: it.keepAll ? 'ĐOẠN (giữ lại)' : it.head, units: sortUnits([...units, ...back]) });
  }
  return segs;
}

// ---------------- the cut list ----------------

export interface ReviewResult {
  /** Source time, merged, before refining. */
  cuts: CleanupCut[];
  /** Every word with the fixed spellings (same objects when unchanged). */
  words: TranscriptWord[];
  /** The words that stay (fixed spellings), source time. */
  keptWords: TranscriptWord[];
  /** Speech without words that stays (refining must not cut it). */
  keptVoice: VoiceGap[];
  stats: {
    /** Proposed cuts the user kept (places: a run of words / pauses brought back counts once). */
    kept: number;
    /** …as words and pauses. */
    keptUnits: number;
    /** Words cut that were not proposed. */
    added: number;
    addedText: string[];
    /** Speech without words cut. */
    voiceCut: number;
    /** Words whose text changed. */
    fixed: number;
  };
}

/**
 * Turn the reviewed parts into the cut list: everything outside the parts,
 * the runs of cut words (edges like a deleted word of the cut script), the cut
 * pauses and speech without words, and the silences between the sounds that
 * stay (a deleted sentence must not leave a long pause behind).
 */
export function cutsFromReview(segs: ReviewSeg[], input: ReviewInput, o: Pick<CleanupOptions, 'silence' | 'maxPause' | 'pad'>): ReviewResult {
  const dur = input.sourceDuration;
  const proposal = input.cuts;
  const cuts: CleanupCut[] = [];
  const parts = segs.filter((s): s is ReviewPart => s.kind === 'part').sort((x, y) => x.a - y.a);
  // 1. outside the parts
  let pos = 0;
  const keptRanges: Array<[number, number]> = [];
  for (const p of parts) {
    const last = keptRanges[keptRanges.length - 1];
    if (last && p.a <= last[1]) last[1] = Math.max(last[1], p.b);
    else keptRanges.push([p.a, p.b]);
  }
  for (const [a, b] of keptRanges) {
    if (a - pos > 0.02) {
      const r = reasonFor(pos, a, proposal);
      cuts.push({ start: pos, end: a, reason: r.reason ?? 'manual', text: r.text || undefined, by: r.reason ? 'local' : 'user' });
    }
    pos = Math.max(pos, b);
  }
  if (dur - pos > 0.02) {
    const r = reasonFor(pos, dur, proposal);
    cuts.push({ start: pos, end: dur, reason: r.reason ?? 'manual', text: r.text || undefined, by: r.reason ? 'local' : 'user' });
  }
  const stats = { kept: 0, keptUnits: 0, added: 0, addedText: [] as string[], voiceCut: 0, fixed: 0 };
  const fixed = new Map<TranscriptWord, string>();
  const keptWords: TranscriptWord[] = [];
  const keptVoice: VoiceGap[] = [];
  const proposedReason = (t: number): CleanupReason | null => {
    let best: CleanupReason | null = null;
    for (const c of proposal) if (t >= c.start && t < c.end && (!best || PRI[c.reason] > PRI[best])) best = c.reason;
    return best;
  };
  const blockedSet = blockedWords(input, prepWords(input.words));
  for (const p of parts) {
    const us = p.units;
    // proposed cuts the user kept, counted as places (a run of words / pauses brought back is one)
    let inKeptRun = false;
    const keptOne = (yes: boolean) => {
      if (yes && !inKeptRun) {
        stats.kept++;
        stats.keptUnits++;
      } else if (yes) stats.keptUnits++;
      inKeptRun = yes;
    };
    for (const u of us) {
      if (u.kind === 'p' && u.auto) continue;
      if (u.kind === 'w') {
        if (u.text !== u.w.text) fixed.set(u.w, u.text);
        if (!u.cut) keptWords.push(u.text !== u.w.text ? { ...u.w, text: u.text } : u.w);
        const was = proposedReason(mid(u.w)) !== null && !blockedSet.has(u.w);
        keptOne(was && !u.cut);
        if (!was && u.cut && !blockedSet.has(u.w)) {
          stats.added++;
          if (stats.addedText.length < 12) stats.addedText.push(u.w.text);
        }
      } else if (u.kind === 'v') {
        keptOne(false);
        if (u.cut) {
          stats.voiceCut++;
          cuts.push({ start: Math.max(p.a, u.start - 0.02), end: Math.min(p.b, u.end + 0.02), reason: 'filler', text: 'ừm? (tiếng không có chữ)', by: 'user' });
        } else keptVoice.push({ start: u.start, end: u.end });
      } else if (u.cut) {
        keptOne(false);
        cuts.push({ start: u.start, end: u.end, reason: u.reason, by: 'local' });
      } else keptOne(true);
    }
    // sounds that stay: words and speech without words
    const sounds = us
      .filter((u) => !u.cut && u.kind !== 'p')
      .map((u) => (u.kind === 'w' ? { start: u.w.start, end: u.w.end } : { start: u.start, end: u.end }))
      .sort((x, y) => x.start - y.start);
    const prevSound = (t: number) => {
      let r: { start: number; end: number } | undefined;
      for (const s of sounds) if (s.end <= t + 1e-6) r = s;
      return r;
    };
    const nextSound = (t: number) => sounds.find((s) => s.start >= t - 1e-6);
    // 2. runs of cut words
    for (let i = 0; i < us.length; i++) {
      const u = us[i];
      if (u.kind !== 'w' || !u.cut) continue;
      const run: TranscriptWord[] = [];
      let j = i;
      for (; j < us.length; j++) {
        const x = us[j];
        if (x.kind === 'w' && x.cut) run.push(x.w);
        else if (x.kind === 'p' && x.auto) continue;
        else if (x.kind === 'w' || !x.cut) break;
      }
      i = j - 1;
      const first = run[0];
      const last = run[run.length - 1];
      const prev = prevSound(first.start);
      const next = nextSound(last.end);
      const start = prev && first.start - prev.end < 0.3 ? Math.max(prev.end, first.start - 0.05) : first.start - 0.03;
      const end = next && next.start - last.end < 0.3 ? next.start : last.end + 0.05;
      // the AI's reason when every word of the run was proposed, otherwise the user's edit
      const reasons = run.map((w) => proposedReason(mid(w)));
      const ai = reasons.every((r) => r) ? reasons.reduce((m, r) => (PRI[r!] > PRI[m!] ? r : m)) : null;
      cuts.push({ start: Math.max(p.a, start), end: Math.min(p.b, end), reason: ai ?? 'manual', text: joinWords(run.map((w) => w.text)), by: ai ? 'local' : 'user' });
    }
    // 3. silences between the sounds that stay (not where the user kept a pause)
    if (o.silence) {
      const keptPauses = us.filter((u): u is Extract<ReviewUnit, { kind: 'p' }> => u.kind === 'p' && !u.cut && !u.auto);
      const pad = Math.max(0, o.pad);
      const edges = [{ start: p.a, end: p.a }, ...sounds, { start: p.b, end: p.b }];
      for (let k = 0; k + 1 < edges.length; k++) {
        const x = edges[k];
        const y = edges[k + 1];
        if (y.start - x.end <= o.maxPause) continue;
        const a = k === 0 ? p.a : x.end + pad;
        const b = k + 1 === edges.length - 1 ? p.b : y.start - pad;
        if (b - a <= 0.05) continue;
        if (keptPauses.some((kp) => kp.end > a && kp.start < b)) continue;
        cuts.push({ start: a, end: b, reason: 'silence', by: 'local' });
      }
    }
  }
  const words = input.words.map((w) => (fixed.has(w) ? { ...w, text: fixed.get(w)! } : w));
  stats.fixed = fixed.size;
  return {
    cuts: mergeCuts(cuts.filter((c) => c.end - c.start >= 0.02), dur),
    words,
    keptWords: keptWords.sort((x, y) => x.start - y.start),
    keptVoice,
    stats,
  };
}

// ---------------- speech without words ----------------

export interface VoiceOptions {
  /** Shortest speech without words reported (s). */
  minDur: number;
}

/** "Speech" level for the search: above the noise floor and not far under the talk itself. */
export function voiceThreshold(env: EnergyEnvelope, words: TranscriptWord[]): number {
  const base = speechThreshold(env);
  const vals: number[] = [];
  for (const w of words) {
    const i0 = Math.floor((w.start + 0.03) * env.rate);
    const i1 = Math.ceil((w.end - 0.03) * env.rate);
    for (let i = i0; i < i1 && i < env.energy.length; i++) if (i >= 0) vals.push(byteToDb(env.energy[i]));
  }
  if (!vals.length) return base;
  vals.sort((a, b) => a - b);
  const talk = vals[Math.floor(vals.length * 0.5)];
  return Math.min(talk - 6, Math.max(base, talk - 22));
}

/**
 * Speech heard in the gap between two words without any word there (often an
 * ừm / ờ the transcript left out): runs of audio above the speech level,
 * away from the tail / onset of the words around (their timings are never
 * exact), at least `minDur` long. Source time.
 */
export function findUntranscribedSpeech(words: TranscriptWord[], env: EnergyEnvelope | null, duration: number, o: VoiceOptions = { minDur: 0.15 }): VoiceGap[] {
  if (!env || !env.energy.length) return [];
  const ws = prepWords(words);
  if (!ws.length) return [];
  const thr = voiceThreshold(env, ws);
  const loud = (i: number) => i >= 0 && i < env.energy.length && byteToDb(env.energy[i]) > thr;
  const out: VoiceGap[] = [];
  const gaps: Array<[number, number, boolean, boolean]> = [];
  gaps.push([0, ws[0].start, false, true]);
  for (let i = 0; i + 1 < ws.length; i++) gaps.push([ws[i].end, ws[i + 1].start, true, true]);
  gaps.push([ws[ws.length - 1].end, duration, true, false]);
  const rate = env.rate;
  for (const [g0, g1, hasPrev, hasNext] of gaps) {
    if (g1 - g0 < o.minDur + 0.06) continue;
    const i0 = Math.max(0, Math.floor(g0 * rate));
    const i1 = Math.min(env.energy.length, Math.ceil(g1 * rate));
    // runs above the level; dips shorter than 60 ms do not split a run
    const runs: Array<[number, number]> = [];
    let s = -1;
    let quiet = 0;
    for (let i = i0; i <= i1; i++) {
      if (i < i1 && loud(i)) {
        if (s < 0) s = i;
        quiet = 0;
      } else if (s >= 0) {
        quiet++;
        if (quiet * (1000 / rate) >= 60 || i === i1) {
          runs.push([s, i - quiet + 1]);
          s = -1;
          quiet = 0;
        }
      }
    }
    for (const [ra, rb] of runs) {
      let a = ra / rate;
      let b = rb / rate;
      // joined to the word before / after: its tail / onset, not a new sound
      if (hasPrev && a <= g0 + 0.03 && loud(Math.floor(g0 * rate) - 1)) a = Math.max(a, g0 + 0.12);
      if (hasNext && b >= g1 - 0.03 && loud(Math.ceil(g1 * rate))) b = Math.min(b, g1 - 0.06);
      a = Math.max(a, hasPrev ? g0 + 0.04 : g0);
      b = Math.min(b, hasNext ? g1 - 0.03 : g1);
      if (b - a >= o.minDur - 1e-6) out.push({ start: r3(a), end: r3(b) });
    }
  }
  return out;
}

// ---------------- "Rà từ đệm còn sót" ----------------

export interface FillerHit {
  kind: 'word' | 'voice';
  /** Source time. */
  start: number;
  end: number;
  /** The filler word, or "ừm?" for speech without words. */
  text: string;
  /** A few words around it, the hit in [ ]. */
  context: string;
  /** Hard filler (ừm, ờ…) or one that is also a real word (à, ạ, thì…). */
  strength: 'hard' | 'soft';
  word?: TranscriptWord;
}

function contextOf(ws: TranscriptWord[], t0: number, t1: number, hit: string): string {
  const before = ws.filter((w) => w.end <= t0 + 1e-3).slice(-4).map((w) => w.text);
  const after = ws.filter((w) => w.start >= t1 - 1e-3).slice(0, 4).map((w) => w.text);
  return `${before.length ? '… ' : ''}${joinWords(before)} [${hit}] ${joinWords(after)}${after.length ? ' …' : ''}`.replace(/\s+/g, ' ').trim();
}

/** Fillers among the words that stay, and speech without words, in time order. */
export function scanFillers(kept: TranscriptWord[], voice: VoiceGap[]): FillerHit[] {
  const ws = prepWords(kept);
  const out: FillerHit[] = [];
  for (const w of ws) {
    const k = fillerKind(w.text);
    if (k) out.push({ kind: 'word', start: w.start, end: w.end, text: w.text, context: contextOf(ws, w.start, w.end, w.text), strength: k, word: w });
  }
  for (const v of voice) out.push({ kind: 'voice', start: v.start, end: v.end, text: 'ừm?', context: contextOf(ws, v.start, v.end, `ừm? ${sec(v.end - v.start)}`), strength: 'soft' });
  return out.sort((a, b) => a.start - b.start);
}

/** Mark hits as cut in a review (step 1 not applied yet): the words and the speech without words. */
export function markInReview(segs: ReviewSeg[], hits: Array<Pick<FillerHit, 'kind' | 'start' | 'end'>>): ReviewSeg[] {
  return segs.map((s) =>
    s.kind !== 'part'
      ? s
      : {
          ...s,
          units: s.units.map((u) => {
            const hit = hits.some((h) =>
              u.kind === 'w' ? h.kind === 'word' && Math.abs(h.start - u.w.start) < 1e-3 && Math.abs(h.end - u.w.end) < 1e-3 : u.kind === 'v' && h.kind === 'voice' && Math.abs(h.start - u.start) < 1e-3,
            );
            return hit ? { ...u, cut: true } : u;
          }),
        },
  );
}

/**
 * The review with another list of speech without words (the length looked for
 * changed): marks no longer found leave (the silence rule decides there), new
 * ones come in kept; everything else stays as the user left it.
 */
export function withVoice(segs: ReviewSeg[], voice: VoiceGap[]): ReviewSeg[] {
  const same = (u: { start: number }, v: VoiceGap) => Math.abs(u.start - v.start) < 1e-3;
  return segs.map((s) => {
    if (s.kind !== 'part') return s;
    const units = s.units.filter((u) => u.kind !== 'v' || voice.some((v) => same(u, v)));
    for (const v of voice) {
      const m = mid(v);
      if (m < s.a || m >= s.b || units.some((u) => u.kind === 'v' && same(u, v))) continue;
      // inside a cut word or a cut pause: goes with it
      if (units.some((u) => (u.kind === 'w' ? u.cut && m >= u.w.start && m < u.w.end : u.kind === 'p' && u.cut && m >= u.start && m < u.end))) continue;
      units.push({ kind: 'v', start: v.start, end: v.end, cut: false });
    }
    return { ...s, units: sortUnits(units) };
  });
}

/**
 * Cuts for hits chosen after the video was cut ("Rà từ đệm" sau cắt): a word
 * is cut up to the words beside it (when they are close), like a deleted word
 * of the review; speech without words a little wider than the sound. Source time.
 */
export function hitCuts(hits: Array<Pick<FillerHit, 'kind' | 'start' | 'end' | 'text'>>, kept: TranscriptWord[]): CleanupCut[] {
  const ws = prepWords(kept);
  const out: CleanupCut[] = [];
  for (const h of hits) {
    if (h.kind === 'voice') {
      out.push({ start: Math.max(0, h.start - 0.02), end: h.end + 0.02, reason: 'filler', text: 'ừm? (tiếng không có chữ)', by: 'user' });
      continue;
    }
    const prev = ws.filter((w) => w.end <= h.start + 1e-3 && !(w.start === h.start && w.end === h.end)).pop();
    const next = ws.find((w) => w.start >= h.end - 1e-3 && !(w.start === h.start && w.end === h.end));
    const start = prev && h.start - prev.end < 0.3 ? Math.max(prev.end, h.start - 0.05) : h.start - 0.03;
    const end = next && next.start - h.end < 0.3 ? next.start : h.end + 0.05;
    out.push({ start: Math.max(0, start), end, reason: 'filler', text: h.text, by: 'user' });
  }
  return out.sort((a, b) => a.start - b.start);
}

// ---------------- SRT time bases ----------------

export interface TimedText {
  start: number;
  end: number;
  text: string;
}

/**
 * Cues in source time (the original video) → timeline time: each cue goes to
 * where its speech is now; cues whose time was cut away entirely are dropped.
 */
export function sourceCuesToTimeline<T extends TimedText>(cues: T[], clips: Clip[]): { cues: T[]; dropped: number } {
  const vids = clips.filter((c) => !isImageClip(c)).sort((a, b) => a.start - b.start);
  const out: T[] = [];
  let dropped = 0;
  for (const q of cues) {
    const spans: Array<[number, number]> = [];
    for (const c of vids) {
      const s = Math.max(q.start, c.sourceStart);
      const e = Math.min(q.end, c.sourceEnd);
      if (e - s < 0.02) continue;
      const sp = c.speed || 1;
      spans.push([c.start + (s - c.sourceStart) / sp, c.start + (e - c.sourceStart) / sp]);
    }
    if (!spans.length) {
      dropped++;
      continue;
    }
    spans.sort((x, y) => x[0] - y[0]);
    // the first place it is shown (a duplicated moment later on the track is not stretched to)
    let [a, b] = spans[0];
    for (const [x, y] of spans.slice(1)) {
      if (x > b + 0.05) break;
      b = Math.max(b, y);
    }
    out.push({ ...q, start: r3(a), end: r3(b) });
  }
  return { cues: out, dropped };
}

/**
 * Timeline time → source time (the clip showing it; between clips: the next
 * clip's start). At a cut a start belongs to the clip after it and an end to
 * the clip before it (10 ms either way: times are rounded).
 */
export function timelineToSource(t: number, clips: Clip[], edge: 'start' | 'end' = 'start'): number | null {
  const vids = clips.filter((c) => !isImageClip(c)).sort((a, b) => a.start - b.start);
  if (!vids.length) return null;
  const at = (c: Clip) => r3(c.sourceStart + (Math.min(Math.max(t, c.start), clipEnd(c)) - c.start) * (c.speed || 1));
  const hit =
    edge === 'start'
      ? vids.find((c) => t >= c.start - 0.01 && t < clipEnd(c) - 0.01)
      : vids
          .slice()
          .reverse()
          .find((c) => t > c.start + 0.01 && t <= clipEnd(c) + 0.01);
  if (hit) return at(hit);
  const inside = vids.find((c) => t >= c.start - 1e-6 && t <= clipEnd(c) + 1e-6);
  if (inside) return at(inside);
  if (edge === 'start') {
    const next = vids.find((c) => c.start >= t);
    return next ? next.sourceStart : vids[vids.length - 1].sourceEnd;
  }
  const prev = vids.filter((c) => clipEnd(c) <= t).pop();
  return prev ? prev.sourceEnd : vids[0].sourceStart;
}

/** Cues in timeline time → source time (a cue over a cut spans the removed part too). */
export function timelineCuesToSource<T extends TimedText>(cues: T[], clips: Clip[]): T[] {
  const out: T[] = [];
  for (const q of cues) {
    const a = timelineToSource(q.start, clips, 'start');
    const b = timelineToSource(q.end, clips, 'end');
    if (a === null || b === null || b - a < 0.02) continue;
    out.push({ ...q, start: a, end: b });
  }
  return out.sort((x, y) => x.start - y.start);
}
