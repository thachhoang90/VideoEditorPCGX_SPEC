// 2.3.8 "Tóm tắt kịch bản cắt": a plain-text outline of the edit on the main
// track (like a cutting script an editor writes by hand), which the user can
// edit and apply back:
//   [ĐOẠN 2 – Tiêu đề | Nguồn: 01:06.0 - 01:24.0]   kept source range
//     - Cắt 01:07.2-01:07.6 · khoảng lặng          small cut inside it
//   Câu lời nói được giữ…                            the words that stay
//   [CẮT BỎ | Nguồn: 01:24.0 - 01:43.0 | Hậu trường] big removed block
//   [ẢNH 1: logo.png · 3,0 s]                         picture on the main track
// Editing rules (also printed at the top of the script): delete a line of
// speech (or some of its words) to cut it, change "Nguồn" to widen / narrow a
// part, delete a "- Cắt" line to keep that piece, write [GIỮ …] instead of
// [CẮT BỎ …] to bring a removed block back, delete an [ẢNH …] line to remove
// the picture. Changing words (not only deleting) corrects the subtitle text.
// Pure functions.
import type { CleanupLog, CleanupReason, Clip, TranscriptWord } from './types';
import { REASON_LABEL, normWord } from './speechCleanup';
import { clipDuration, isImageClip, makeClip, MIN_CLIP } from './timeline';

export const SCRIPT_RULE = '====================================================================';
export const SCRIPT_SEP = '--------------------------------------------------------------------';

/** A cut of this length or with these reasons splits the outline into parts. */
const MAJOR_SECONDS = 1.5;
const MAJOR_REASONS: CleanupReason[] = ['retake', 'offscript', 'manual'];

/** "01:06.45" (h:mm:ss.ss past one hour): centiseconds, so applying the script back never moves a cut. */
export function fmtT(t: number): string {
  const v = Math.max(0, Math.round(t * 100) / 100);
  const h = Math.floor(v / 3600);
  const m = Math.floor((v % 3600) / 60);
  const s = v - h * 3600 - m * 60;
  const ss = s.toFixed(2).padStart(5, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${String(m).padStart(2, '0')}:${ss}`;
}

/** Parse "1:06", "01:06.4", "01:06,4", "1:01:06.4", "66.4". */
export function parseT(s: string): number | null {
  const t = s.trim().replace(',', '.');
  if (!t) return null;
  const parts = t.split(':');
  if (parts.length > 3 || parts.some((p) => !/^\d+(\.\d+)?$/.test(p))) return null;
  let v = 0;
  for (const p of parts) v = v * 60 + Number(p);
  return Number.isFinite(v) ? v : null;
}

function joinWords(ws: TranscriptWord[]): string {
  return ws
    .map((w) => w.text)
    .filter(Boolean)
    .join(' ')
    .replace(/\s+([,.!?…;:])/g, '$1');
}

/** Sentences of a word list (one line each in the script). */
function sentenceLines(ws: TranscriptWord[], maxWords = 22): string[] {
  const out: string[] = [];
  let cur: TranscriptWord[] = [];
  for (let i = 0; i < ws.length; i++) {
    cur.push(ws[i]);
    const end = /[.!?…]$/.test(ws[i].text) || cur.length >= maxWords || (i + 1 < ws.length && ws[i + 1].start - ws[i].end > 0.7);
    if (end) {
      out.push(joinWords(cur));
      cur = [];
    }
  }
  if (cur.length) out.push(joinWords(cur));
  return out.filter((l) => l.trim());
}

type LogCut = CleanupLog['cuts'][number];

/** The most specific logged reason for a removed source range. */
function reasonFor(a: number, b: number, cuts: LogCut[]): { reason: CleanupReason | null; text: string } {
  const PRI: Record<CleanupReason, number> = { manual: 7, offscript: 6, retake: 5, stumble: 4, repeat: 3, filler: 2, silence: 1 };
  let best: CleanupReason | null = null;
  const texts: string[] = [];
  for (const c of cuts) {
    if (c.end <= a + 0.01 || c.start >= b - 0.01) continue;
    if (!best || PRI[c.reason] > PRI[best]) best = c.reason;
    if (c.text) texts.push(c.text);
  }
  return { reason: best, text: texts.join(' ').slice(0, 240) };
}

function isMajor(a: number, b: number, cuts: LogCut[]): boolean {
  if (b - a >= MAJOR_SECONDS * 2) return true;
  const r = reasonFor(a, b, cuts).reason;
  return b - a >= MAJOR_SECONDS && (!r || MAJOR_REASONS.includes(r));
}

export interface ScriptInput {
  name: string;
  topic?: string;
  sourceDuration: number;
  clips: Clip[];
  words: TranscriptWord[];
  log?: CleanupLog;
  /** Library names of pictures (asset id → name). */
  imageNames?: Record<string, string>;
}

interface Part {
  a: number;
  b: number;
  inner: Array<{ a: number; b: number }>;
}

/** Build the editable outline of the main track. */
export function buildCutScript(o: ScriptInput): string {
  const cuts = o.log?.cuts ?? [];
  const sections = (o.log?.sections ?? []).slice().sort((x, y) => x.start - y.start);
  const words = o.words.filter((w) => w.end > w.start).sort((a, b) => a.start - b.start);
  const lines: string[] = [];
  const vids = o.clips.filter((c) => !isImageClip(c));
  const kept = vids.reduce((n, c) => n + clipDuration(c), 0);
  lines.push(`TÓM TẮT KỊCH BẢN CẮT: ${o.name}`);
  if (o.topic) lines.push(`Chủ đề: ${o.topic}`);
  lines.push(`Bản gốc ${fmtT(o.sourceDuration)} → bản dựng ${fmtT(o.clips.reduce((n, c) => n + clipDuration(c), 0))} (lời nói giữ lại ${fmtT(kept)})${o.log ? ` · ${o.log.cuts.length} chỗ cắt` : ''}`);
  lines.push('Cách sửa: xóa một dòng lời (hoặc vài từ) để cắt bỏ chỗ đó; xóa cả một đoạn từ dòng [ĐOẠN …] để bỏ cả đoạn; sửa mốc "Nguồn" để nới / thu một đoạn;');
  lines.push('xóa dòng "- Cắt …" để giữ lại chỗ đó; đổi [CẮT BỎ …] thành [GIỮ …] để lấy lại cả đoạn; xóa dòng [ẢNH …] để bỏ ảnh; sửa chữ (không chỉ xóa) chỉ sửa phụ đề. Rồi bấm "Cập nhật".');
  lines.push(SCRIPT_RULE);

  const blockRemoved = (a: number, b: number) => {
    const r = reasonFor(a, b, cuts);
    lines.push('', SCRIPT_SEP, `[CẮT BỎ | Nguồn: ${fmtT(a)} - ${fmtT(b)} | ${r.reason ? REASON_LABEL[r.reason] : 'Đã cắt'} · ${(b - a).toFixed(1).replace('.', ',')} s]`);
    if (r.text) lines.push(`  “${r.text}”`);
    lines.push(SCRIPT_SEP);
  };
  let partNo = 0;
  let secIdx = 0;
  let title: string | undefined;
  const emitPart = (p: Part) => {
    // titles come from Gemini's sections: the last one that began before this
    // part, then a new piece at every section that begins inside it
    while (secIdx < sections.length && sections[secIdx].start <= p.a + 0.5) title = sections[secIdx++].title;
    const pieces: Array<{ a: number; b: number; title?: string }> = [];
    let a = p.a;
    let t = title;
    title = undefined;
    while (secIdx < sections.length && sections[secIdx].start < p.b - 0.5) {
      const s = sections[secIdx++];
      const w = words.find((x) => x.start >= s.start - 0.05 && x.start < p.b);
      const at = w ? w.start : s.start;
      if (at - a >= 1) {
        pieces.push({ a, b: at, title: t });
        a = at;
      }
      t = s.title;
    }
    pieces.push({ a, b: p.b, title: t });
    for (const pc of pieces) {
      partNo++;
      const inner = p.inner.filter((c) => c.a >= pc.a - 1e-6 && c.b <= pc.b + 1e-6);
      lines.push('', `[ĐOẠN ${partNo}${pc.title ? ` – ${pc.title.replace(/[|\]]/g, ' ')}` : ''} | Nguồn: ${fmtT(pc.a)} - ${fmtT(pc.b)}]`);
      for (const c of inner) {
        const r = reasonFor(c.a, c.b, cuts);
        lines.push(`  - Cắt ${fmtT(c.a)}-${fmtT(c.b)} · ${r.reason ? REASON_LABEL[r.reason].toLowerCase() : 'đã cắt'}${r.text ? ` “${r.text.slice(0, 60)}”` : ''}`);
      }
      const inside = words.filter((w) => {
        const m = (w.start + w.end) / 2;
        return m >= pc.a && m < pc.b && !inner.some((c) => m >= c.a && m < c.b);
      });
      const text = sentenceLines(inside);
      if (text.length) lines.push(...text);
      else lines.push('(không có lời nói)');
    }
  };

  // walk the main track in timeline order
  let cur: Part | null = null;
  let prevEnd: number | null = null;
  let imageNo = 0;
  const first = vids[0];
  if (first && first.sourceStart > 0.5) blockRemoved(0, first.sourceStart);
  for (const c of o.clips) {
    if (isImageClip(c)) {
      if (cur) emitPart(cur);
      cur = null;
      prevEnd = null;
      imageNo++;
      const name = (c.assetId && o.imageNames?.[c.assetId]) || 'ảnh';
      lines.push('', `[ẢNH ${imageNo}: ${name.replace(/[\]]/g, ' ')} · ${clipDuration(c).toFixed(1).replace('.', ',')} s]`);
      continue;
    }
    if (cur && prevEnd !== null && c.sourceStart >= prevEnd - 0.01) {
      const gapA = prevEnd;
      const gapB = c.sourceStart;
      if (gapB - gapA <= 0.01) {
        cur.b = c.sourceEnd;
      } else if (isMajor(gapA, gapB, cuts)) {
        emitPart(cur);
        blockRemoved(gapA, gapB);
        cur = { a: c.sourceStart, b: c.sourceEnd, inner: [] };
      } else {
        cur.inner.push({ a: gapA, b: gapB });
        cur.b = c.sourceEnd;
      }
    } else {
      if (cur) emitPart(cur);
      cur = { a: c.sourceStart, b: c.sourceEnd, inner: [] };
    }
    prevEnd = c.sourceEnd;
  }
  if (cur) emitPart(cur);
  const last = vids[vids.length - 1];
  if (last && o.sourceDuration - last.sourceEnd > 0.5) blockRemoved(last.sourceEnd, o.sourceDuration);
  return lines.join('\n') + '\n';
}

// ---------------- reading an edited script back ----------------

export type ScriptItem =
  | { kind: 'keep'; a: number; b: number; inner: Array<{ a: number; b: number }>; text: string[]; line: number }
  | { kind: 'removed'; a: number; b: number; line: number }
  | { kind: 'image'; n: number; line: number };

export class ScriptError extends Error {}

const SRC_RE = /Nguồn\s*:\s*([\d:.,]+)\s*[-–—]\s*([\d:.,]+)/i;
const INNER_RE = /^\s*[-•*]\s*Cắt\s+([\d:.,]+)\s*[-–—]\s*([\d:.,]+)/i;

/** Read an edited outline. Lines outside a part (title, rules, separators) are ignored. */
export function parseCutScript(text: string): ScriptItem[] {
  const out: ScriptItem[] = [];
  let cur: Extract<ScriptItem, { kind: 'keep' }> | null = null;
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  lines.forEach((raw, i) => {
    const line = raw.trim();
    if (!line) return;
    if (/^[=-]{6,}$/.test(line)) {
      cur = null;
      return;
    }
    if (line.startsWith('[')) {
      const head = line.slice(1).trim().toUpperCase();
      const img = /^ẢNH\s*(\d+)/i.exec(line.slice(1).trim());
      if (img) {
        out.push({ kind: 'image', n: Number(img[1]), line: i + 1 });
        cur = null;
        return;
      }
      const m = SRC_RE.exec(line);
      if (!m) throw new ScriptError(`Dòng ${i + 1}: thiếu "Nguồn: mm:ss - mm:ss".`);
      const a = parseT(m[1]);
      const b = parseT(m[2]);
      if (a === null || b === null) throw new ScriptError(`Dòng ${i + 1}: mốc thời gian không đọc được.`);
      if (b <= a) throw new ScriptError(`Dòng ${i + 1}: mốc cuối phải lớn hơn mốc đầu.`);
      if (head.startsWith('CẮT') || head.startsWith('CAT')) {
        out.push({ kind: 'removed', a, b, line: i + 1 });
        cur = null;
      } else {
        cur = { kind: 'keep', a, b, inner: [], text: [], line: i + 1 };
        out.push(cur);
      }
      return;
    }
    if (!cur) return;
    const im = INNER_RE.exec(line);
    if (im) {
      const a = parseT(im[1]);
      const b = parseT(im[2]);
      if (a !== null && b !== null && b > a) cur.inner.push({ a, b });
      return;
    }
    if (line.startsWith('“') || line.startsWith('"') || /^\(.*\)$/.test(line)) return; // quotes of removed text, notes
    cur.text.push(line);
  });
  return out;
}

function tokens(s: string): string[] {
  return s.split(/\s+/).filter(Boolean);
}

/** LCS alignment of normalised tokens: pairs (i in a, j in b) that match. */
export function align(a: string[], b: string[]): Array<[number, number]> {
  const n = a.length;
  const m = b.length;
  const dp = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
  const out: Array<[number, number]> = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) {
      out.push([i, j]);
      i++;
      j++;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) i++;
    else j++;
  }
  return out;
}

export interface WordEditResult {
  /** Source ranges of words the user deleted. */
  cuts: Array<{ start: number; end: number; text: string }>;
  /** New text per word index (subtitle corrections; '' = no text). */
  texts: Map<TranscriptWord, string>;
}

/**
 * Compare the words that stay in a part with the edited lines: words deleted
 * with nothing typed in their place are cut; words replaced by other words
 * only change the text (a transcription fix), typed-in extra words join the
 * word before them.
 */
export function diffWords(orig: TranscriptWord[], edited: string[]): WordEditResult {
  const et = tokens(edited.join(' '));
  const on = orig.map((w) => normWord(w.text));
  const en = et.map((t) => normWord(t));
  const pairs = align(on, en);
  const cuts: WordEditResult['cuts'] = [];
  const texts = new Map<TranscriptWord, string>();
  // walk the gaps between matched pairs
  let pi = 0;
  let pj = 0;
  const gaps: Array<{ i0: number; i1: number; j0: number; j1: number }> = [];
  for (const [i, j] of [...pairs, [orig.length, et.length] as [number, number]]) {
    if (i > pi || j > pj) gaps.push({ i0: pi, i1: i, j0: pj, j1: j });
    // a matched word keeps its timing; its spelling (case, punctuation) follows the edit
    if (i < orig.length && j < et.length && et[j] !== orig[i].text) texts.set(orig[i], et[j]);
    pi = i + 1;
    pj = j + 1;
  }
  for (const g of gaps) {
    const removed = orig.slice(g.i0, g.i1);
    const typed = et.slice(g.j0, g.j1);
    if (removed.length && !typed.length) {
      const next = orig[g.i1];
      const prev = orig[g.i0 - 1];
      const start = prev && removed[0].start - prev.end < 0.3 ? Math.max(prev.end, removed[0].start - 0.05) : removed[0].start - 0.03;
      const end = next && next.start - removed[removed.length - 1].end < 0.3 ? next.start : removed[removed.length - 1].end + 0.05;
      cuts.push({ start: Math.max(0, start), end, text: joinWords(removed) });
    } else if (removed.length && typed.length) {
      // replacement: share the typed words out over the removed ones
      removed.forEach((w, k) => {
        const from = Math.floor((k * typed.length) / removed.length);
        const to = Math.floor(((k + 1) * typed.length) / removed.length);
        texts.set(w, typed.slice(from, to).join(' '));
      });
    } else if (typed.length) {
      const host = orig[g.i0 - 1] ?? orig[g.i1];
      if (host) texts.set(host, g.i0 > 0 ? `${texts.get(host) ?? host.text} ${typed.join(' ')}` : `${typed.join(' ')} ${texts.get(host) ?? host.text}`);
    }
  }
  return { cuts, texts };
}

export interface ScriptPlan {
  /** New main-track clips (timeline order, back to back from `start`). */
  clips: Clip[];
  /** Corrected words (source time). */
  words: TranscriptWord[];
  /** Source ranges removed by deleting words in the text. */
  wordCuts: Array<{ start: number; end: number; text: string }>;
  /** Source ranges no longer kept that were kept before (for the log). */
  removedRanges: Array<{ start: number; end: number }>;
}

/**
 * Turn an edited outline into a new main track. Each kept part becomes the
 * clips of its source range minus its "- Cắt" lines and the deleted words;
 * a clip takes its settings (frame, speed, volume, colour…) from the current
 * clip that shows the same moment (or the nearest one).
 */
export function planFromScript(items: ScriptItem[], cur: Clip[], words: TranscriptWord[], sourceDuration: number): ScriptPlan {
  const vids = cur.filter((c) => !isImageClip(c));
  const images = cur.filter(isImageClip);
  const ws = words.filter((w) => w.end > w.start).sort((a, b) => a.start - b.start);
  const corrected = new Map<TranscriptWord, string>();
  const wordCuts: ScriptPlan['wordCuts'] = [];
  const out: Clip[] = [];
  const template = (a: number, b: number): Clip | undefined => {
    const m = (a + b) / 2;
    const inside = vids.find((c) => m >= c.sourceStart && m < c.sourceEnd);
    if (inside) return inside;
    let best: Clip | undefined;
    let bd = Infinity;
    for (const c of vids) {
      const d = m < c.sourceStart ? c.sourceStart - m : m - c.sourceEnd;
      if (d < bd) {
        bd = d;
        best = c;
      }
    }
    return best;
  };
  for (const it of items) {
    if (it.kind === 'image') {
      const img = images[it.n - 1];
      if (img) out.push({ ...img });
      continue;
    }
    if (it.kind === 'removed') continue;
    const a = Math.max(0, Math.min(sourceDuration, it.a));
    const b = Math.max(0, Math.min(sourceDuration, it.b));
    if (b - a < MIN_CLIP) continue;
    const inner = it.inner.map((c) => ({ a: Math.max(a, c.a), b: Math.min(b, c.b) })).filter((c) => c.b > c.a);
    const mid = (w: TranscriptWord) => (w.start + w.end) / 2;
    // only words that were on screen in the script can be deleted by the text: words brought back
    // (a deleted "- Cắt" line, a widened range, [GIỮ]) are not in the lines yet and must stay
    const shown = (w: TranscriptWord) => vids.some((c) => mid(w) >= c.sourceStart && mid(w) < c.sourceEnd);
    const partWords = ws.filter((w) => mid(w) >= a && mid(w) < b && !inner.some((c) => mid(w) >= c.a && mid(w) < c.b) && shown(w));
    // a part without any line of text (e.g. a block brought back with [GIỮ]) keeps all its words:
    // to drop a whole part, delete it from its [ĐOẠN …] line down
    const typed = it.text.filter((l) => l !== '(không có lời nói)');
    const d = typed.length ? diffWords(partWords, typed) : { cuts: [], texts: new Map<TranscriptWord, string>() };
    for (const [w, t] of d.texts) corrected.set(w, t);
    wordCuts.push(...d.cuts);
    const holes = [...inner.map((c) => ({ start: c.a, end: c.b })), ...d.cuts].sort((x, y) => x.start - y.start);
    let s = a;
    const ranges: Array<[number, number]> = [];
    for (const h of holes) {
      if (h.end <= s) continue;
      if (h.start > s) ranges.push([s, Math.min(h.start, b)]);
      s = Math.max(s, h.end);
      if (s >= b) break;
    }
    if (s < b) ranges.push([s, b]);
    for (const [ra, rb] of ranges) {
      if (rb - ra < MIN_CLIP) continue;
      const t = template(ra, rb);
      const base = makeClip(ra, rb, { origin: t?.origin ?? 'user' });
      const clip: Clip = t
        ? { ...base, speed: t.speed, volume: t.volume, crop: { ...t.crop, keyframes: [...t.crop.keyframes] }, flipH: t.flipH, adjust: t.adjust, reason: t.reason }
        : base;
      // a hand-set zoom / transition stays when the clip begins where it began before
      if (t?.fx && t.fx.auto !== 'cut') clip.fx = { ...t.fx };
      if (t?.transitionIn && !t.transitionIn.auto && Math.abs(t.sourceStart - ra) < 0.02) clip.transitionIn = { ...t.transitionIn };
      if (!clip.flipH) delete clip.flipH;
      if (!clip.adjust) delete clip.adjust;
      out.push(clip);
    }
  }
  // back to back from where the track started
  let t = cur.length ? Math.min(...cur.map((c) => c.start)) : 0;
  for (const c of out) {
    c.start = t;
    t += clipDuration(c);
  }
  // what used to be kept and is not any more
  const keptNow = out.filter((c) => !isImageClip(c)).map((c) => [c.sourceStart, c.sourceEnd] as [number, number]);
  const removedRanges: ScriptPlan['removedRanges'] = [];
  for (const c of vids) {
    let s = c.sourceStart;
    const covering = keptNow.filter(([x, y]) => y > c.sourceStart && x < c.sourceEnd).sort((p, q) => p[0] - q[0]);
    for (const [x, y] of covering) {
      if (x > s + 0.02) removedRanges.push({ start: s, end: x });
      s = Math.max(s, y);
    }
    if (c.sourceEnd > s + 0.02) removedRanges.push({ start: s, end: c.sourceEnd });
  }
  const newWords = ws.map((w) => (corrected.has(w) ? { ...w, text: corrected.get(w)! } : w));
  return { clips: out, words: newWords, wordCuts, removedRanges };
}
