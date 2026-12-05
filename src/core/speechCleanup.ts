// "Tối ưu video có thoại" / "AI edit Video": find what to cut in a talking
// video from its word-level transcript (source time) — long silences, filler
// sounds (ừm, ờ…), immediate word repeats / stutters, and retakes (the same
// sentence said again: the LAST take is kept, it is usually the cleanest) —
// then remove those ranges from the main track. 2.3.8: cut edges are moved to
// the quietest point of the audio (word timings are never exact), useless
// tiny cuts are skipped, speech-free slivers between two cuts are removed and
// the jump cuts that remain can be smoothed (morph cut, dissolve, alternate
// framing). Pure functions; Gemini suggestions are merged in by the caller
// (state/cleanupActions.ts).
import type { CleanupReason, Clip, ProjectDoc, SmoothKind, TranscriptWord } from './types';
import { clipDuration, clipEnd, isImageClip, mainClips, splitFx, uid, withMainClips } from './timeline';

export { splitFx };
import { byteToDb } from './audioAnalysis';

export type CutReason = CleanupReason;

export interface CleanupCut {
  /** Source time (s). */
  start: number;
  end: number;
  reason: CutReason;
  /** The words removed (empty for silences). */
  text?: string;
  /** Who found it: the local rules, Gemini, or the editor (edited cut script / subtitles). */
  by?: 'local' | 'gemini' | 'user';
  /** Only cut inside this clip (cuts made on the timeline); otherwise every clip showing that source time. */
  clipId?: string;
}

export interface CleanupOptions {
  silence: boolean;
  fillers: boolean;
  repeats: boolean;
  retakes: boolean;
  /** Off-script talk found by Gemini (behind the scenes, "cắt", counting in…). */
  offscript: boolean;
  /** Pauses longer than this (s) are shortened. */
  maxPause: number;
  /** Breathing room kept on each side of speech when a pause is cut (s). */
  pad: number;
  /** Silences shorter than this are left alone: a jump cut for 0,2 s gains nothing (s). */
  minCut: number;
  /** A speech-free sliver shorter than this between two cuts is cut too (s). */
  minKeep: number;
  smooth: SmoothKind;
  smoothDur: number;
  /** Rebuild the subtitles from the words that remain. */
  regenSubs: boolean;
  /** 2.4: review the proposal before cutting (Bước 1 / Bước 2). */
  review: boolean;
  /** 2.4: shortest speech without words looked for (s). */
  voiceMin: number;
}

export const DEFAULT_CLEANUP: CleanupOptions = {
  silence: true,
  fillers: true,
  repeats: true,
  retakes: true,
  offscript: true,
  maxPause: 0.6,
  pad: 0.15,
  minCut: 0.3,
  minKeep: 0.35,
  smooth: 'morph',
  smoothDur: 0.24,
  regenSubs: true,
  review: true,
  voiceMin: 0.15,
};

export const REASON_LABEL: Record<CutReason, string> = {
  silence: 'Khoảng lặng',
  filler: 'À / ừ / ừm',
  repeat: 'Lặp từ',
  retake: 'Nói lại (giữ lần sau)',
  stumble: 'Nói vấp',
  offscript: 'Hậu trường / ngoài lề',
  manual: 'Cắt theo bản sửa',
};

export const SMOOTH_LABEL: Record<SmoothKind, string> = {
  morph: 'Morph cut (khuyên dùng)',
  dissolve: 'Hòa trộn nhanh',
  'zoom-alt': 'Đổi cỡ khung xen kẽ',
  none: 'Không làm mượt',
};

/** Filler sounds that are never real words (Vietnamese + English). */
const FILLERS = new Set(['ừ', 'ừm', 'ừmm', 'ừ ừ', 'ờ', 'ờm', 'ơ', 'ơm', 'ưm', 'ừa', 'hừm', 'hừ', 'hmm', 'hm', 'mm', 'mhm', 'ừhm', 'uhm', 'um', 'umm', 'uh', 'uhh', 'ah', 'ahh', 'er', 'erm', 'eh']);
/** Sounds that are fillers only when they stand alone between pauses ("à", "á" are also real particles). */
const SOFT_FILLERS = new Set(['à', 'á', 'a', 'ạ', 'thì', 'là', 'kiểu', 'nói chung']);

/**
 * 2.4 (duyệt kịch bản): is this word a filler? 'hard' = never a real word
 * (ừm, ờ…), 'soft' = often a filler but also a real word or particle (à, ạ,
 * thì…): listed by "Rà từ đệm còn sót", never cut without the user.
 */
export function fillerKind(text: string): 'hard' | 'soft' | null {
  const t = normWord(text);
  if (!t) return null;
  if (FILLERS.has(t)) return 'hard';
  if (SCAN_SOFT.has(t)) return 'soft';
  return null;
}
const SCAN_SOFT = new Set(['à', 'á', 'a', 'ạ', 'ơ', 'thì', 'ha', 'hả']);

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
export type RuleOptions = Pick<CleanupOptions, 'silence' | 'fillers' | 'repeats' | 'retakes' | 'maxPause' | 'pad'>;

export function detectCuts(words: TranscriptWord[], duration: number, o: RuleOptions = DEFAULT_CLEANUP): CleanupCut[] {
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

const PRIORITY: Record<CutReason, number> = { manual: 7, offscript: 6, retake: 5, stumble: 4, repeat: 3, filler: 2, silence: 1 };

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
      if (cut.clipId && cut.clipId !== c.id) continue;
      if (cut.end <= s || cut.start >= c.sourceEnd) continue;
      if (cut.start > s) pieces.push([s, Math.min(cut.start, c.sourceEnd)]);
      s = Math.max(s, cut.end);
      if (s >= c.sourceEnd) break;
    }
    if (s < c.sourceEnd) pieces.push([s, c.sourceEnd]);
    const kept = pieces.filter(([a, b]) => b - a >= 0.08);
    let t = start;
    const span = c.sourceEnd - c.sourceStart;
    kept.forEach(([a, b], k) => {
      const piece: Clip = {
        ...c,
        id: k === 0 ? c.id : uid(),
        sourceStart: a,
        sourceEnd: b,
        start: t,
        crop: { ...c.crop, keyframes: [...c.crop.keyframes] },
        fx: splitFx(c.fx, (a - c.sourceStart) / span, (b - c.sourceStart) / span),
      };
      // the clip's own transition belongs to its first piece only
      if (k > 0 || a > c.sourceStart + 1e-6) delete piece.transitionIn;
      if (!piece.fx) delete piece.fx;
      out.push(piece);
      t += (b - a) / sp;
    });
    const before = clipDuration(c);
    const after = kept.reduce((acc, [a, b]) => acc + (b - a) / sp, 0);
    shift += before - after;
    removedTotal += before - after;
  }
  return { doc: withMainClips(doc, out), removed: r3(removedTotal) };
}

/**
 * Timeline ranges → cuts inside the video clips they cover (source time, one
 * cut per clip piece, tagged with the clip id so a duplicated moment elsewhere
 * on the track is not touched).
 */
export function timelineRangesToCuts(clips: Clip[], ranges: Array<{ start: number; end: number; text?: string }>, reason: CutReason = 'manual'): CleanupCut[] {
  const out: CleanupCut[] = [];
  for (const r of ranges) {
    for (const c of clips) {
      if (isImageClip(c)) continue;
      const a = Math.max(r.start, c.start);
      const b = Math.min(r.end, clipEnd(c));
      if (b - a < 0.02) continue;
      const sp = c.speed || 1;
      out.push({ start: r3(c.sourceStart + (a - c.start) * sp), end: r3(c.sourceStart + (b - c.start) * sp), reason, text: r.text, by: 'user', clipId: c.id });
    }
  }
  return out;
}

// ---------------- 2.3.8: cut edges on the audio ----------------

/** Audio level of the source: `energy[i]` = RMS (dB mapped -80..0 → 0..255) of the window i / rate. */
export interface EnergyEnvelope {
  rate: number;
  energy: Uint8Array;
}

function envDb(env: EnergyEnvelope, t: number): number {
  const i = Math.floor(t * env.rate);
  return i >= 0 && i < env.energy.length ? byteToDb(env.energy[i]) : -80;
}

/** "Speech" level: noise floor (10th percentile) + 10 dB, kept between -62 and -32 dB. */
export function speechThreshold(env: EnergyEnvelope): number {
  if (!env.energy.length) return -40;
  const sorted = Array.from(env.energy).sort((a, b) => a - b);
  const floor = byteToDb(sorted[Math.floor(sorted.length * 0.1)]);
  return Math.min(-32, Math.max(-62, floor + 10));
}

/** From t, walk forward (dir 1) or back (dir -1) while the audio is above `thr`; where it drops. */
export function speechEdge(env: EnergyEnvelope, t: number, dir: 1 | -1, thr: number, maxDur = 0.35): number {
  const n = env.energy.length;
  let i = Math.floor(t * env.rate);
  if (i < 0 || i >= n || envDb(env, t) <= thr) return t;
  const limit = Math.ceil(maxDur * env.rate);
  let k = 0;
  while (i >= 0 && i < n && byteToDb(env.energy[i]) > thr && k < limit) {
    i += dir;
    k++;
  }
  return dir > 0 ? i / env.rate : (i + 1) / env.rate;
}

/** The quietest moment in [a, b] (ties: closest to `pref`). */
export function quietest(env: EnergyEnvelope, a: number, b: number, pref: number): number {
  if (!(b > a)) return pref;
  const i0 = Math.max(0, Math.floor(a * env.rate));
  const i1 = Math.min(env.energy.length - 1, Math.ceil(b * env.rate) - 1);
  if (i1 < i0) return pref;
  let best = -1;
  let bestV = Infinity;
  let bestD = Infinity;
  for (let i = i0; i <= i1; i++) {
    const v = env.energy[i];
    const t = (i + 0.5) / env.rate;
    const d = Math.abs(t - pref);
    if (v < bestV - 1 || (Math.abs(v - bestV) <= 1 && d < bestD)) {
      best = i;
      bestV = v;
      bestD = d;
    }
  }
  if (best < 0) return pref;
  return Math.min(b, Math.max(a, (best + 0.5) / env.rate));
}

/**
 * 2.3.8 clean-up of a cut list (source time, sorted, not overlapping):
 * 1. with the audio level: a silence cut never eats the tail / onset of a
 *    word the transcript timed too short, other cut edges move to the
 *    quietest point nearby (never into a word that stays);
 * 2. silences shorter than `minCut` are not cut (a jump cut for nothing);
 * 3. a speech-free sliver shorter than `minKeep` between two cuts is cut too
 *    (it would flash on screen between two jump cuts).
 */
export function refineCuts(cuts: CleanupCut[], words: TranscriptWord[], duration: number, o: CleanupOptions, env?: EnergyEnvelope | null): CleanupCut[] {
  const ws = words.filter((w) => w.end > w.start && normWord(w.text)).sort((a, b) => a.start - b.start);
  const mid = (w: TranscriptWord) => (w.start + w.end) / 2;
  const inCut = (t: number) => cuts.some((c) => t >= c.start && t < c.end);
  const kept = ws.filter((w) => !inCut(mid(w)));
  const thr = env ? speechThreshold(env) : -40;
  let out = cuts.map((c) => ({ ...c }));
  if (env && env.energy.length) {
    for (const c of out) {
      let prev: TranscriptWord | undefined;
      let next: TranscriptWord | undefined;
      for (const w of kept) {
        if (mid(w) < c.start) prev = w;
        else if (mid(w) >= c.end) {
          next = w;
          break;
        }
      }
      const lo = prev ? prev.end : 0;
      const hi = next ? next.start : duration;
      if (c.reason === 'silence') {
        if (prev) {
          const off = speechEdge(env, prev.end - 0.03, 1, thr);
          if (off + 0.04 > c.start) c.start = Math.min(c.end, off + 0.04);
        }
        if (next) {
          const on = speechEdge(env, next.start + 0.03, -1, thr);
          if (on - 0.04 < c.end) c.end = Math.max(c.start, on - 0.04);
        }
      } else {
        const s = quietest(env, Math.max(lo, c.start - 0.08), Math.min(c.start + 0.04, c.end - 0.03), c.start);
        const e = quietest(env, Math.max(c.end - 0.04, s + 0.03), Math.min(hi, c.end + 0.08), c.end);
        c.start = s;
        c.end = Math.max(e, s + 0.03);
      }
    }
  }
  out = out.filter((c) => (c.reason === 'silence' ? c.end - c.start >= o.minCut - 1e-6 : c.end - c.start >= 0.06)).sort((a, b) => a.start - b.start);
  for (let i = 0; i + 1 < out.length; i++) {
    const a = out[i];
    const b = out[i + 1];
    const gap = b.start - a.end;
    if (gap <= 0 || gap >= o.minKeep) continue;
    if (kept.some((w) => mid(w) > a.end && mid(w) < b.start)) continue;
    if (PRIORITY[a.reason] <= PRIORITY[b.reason]) a.end = b.start;
    else b.start = a.end;
  }
  return mergeCuts(out, duration);
}

// ---------------- 2.3.8: smoothing the jump cuts ----------------

/** Two video clips back to back on the timeline whose pictures do not continue (a cut was made between them). */
export function isJumpCut(prev: Clip, cur: Clip): boolean {
  if (isImageClip(prev) || isImageClip(cur)) return false;
  if (Math.abs(cur.start - clipEnd(prev)) > 0.02) return false;
  return Math.abs(cur.sourceStart - prev.sourceEnd) > 0.02;
}

export function jumpCutCount(clips: Clip[]): number {
  let n = 0;
  for (let i = 1; i < clips.length; i++) if (isJumpCut(clips[i - 1], clips[i])) n++;
  return n;
}

/** Framing used on every other piece by "Đổi cỡ khung xen kẽ". */
export const ALT_ZOOM = 1.12;

/**
 * Put the chosen smoothing on every jump cut of the main track. Smoothing set
 * earlier by this function (auto: 'cut') is replaced; transitions / zooms the
 * user (or the style) set by hand are left alone.
 */
export function smoothJumpCuts(clips: Clip[], kind: SmoothKind, dur: number): Clip[] {
  let alt = false;
  return clips.map((c, i) => {
    let nc = c;
    if (c.transitionIn?.auto === 'cut') {
      nc = { ...nc };
      delete nc.transitionIn;
    }
    if (c.fx?.auto === 'cut') {
      nc = { ...nc };
      delete nc.fx;
    }
    const prev = clips[i - 1];
    if (!prev || !isJumpCut(prev, c)) {
      alt = false;
      return nc;
    }
    if (kind === 'morph' || kind === 'dissolve') {
      const d = Math.min(dur, clipDuration(c) * 0.45, clipDuration(prev) * 0.6);
      if (d >= 0.06 && !nc.transitionIn) nc = { ...nc, transitionIn: { kind, dur: r3(d), auto: 'cut' } };
    } else if (kind === 'zoom-alt') {
      alt = !alt;
      if (alt && !nc.fx) nc = { ...nc, fx: { zoomFrom: ALT_ZOOM, zoomTo: ALT_ZOOM, auto: 'cut' } };
    }
    return nc;
  });
}

function r3(v: number): number {
  return Math.round(v * 1000) / 1000;
}
