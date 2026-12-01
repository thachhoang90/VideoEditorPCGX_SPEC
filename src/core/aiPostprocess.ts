// Local post-processing of Gemini's answer (SPEC §6.6). AI timestamps are
// never trusted as-is: validate, snap, merge, drop, then fit the duration.
import type { AiOption, AiSegment, Interval, TranscriptWord } from './types';
import { parseTimestamp } from './transcript';
import { snapEnd, snapStart, type SnapContext } from './snap';

export interface RawOption {
  title: string;
  hook: string;
  reason: string;
  score: number;
  segments: AiSegment[];
}

export class AiJsonError extends Error {}

/** Parse Gemini's text into raw options. Throws AiJsonError when unusable. */
export function parseAiResponse(text: string): RawOption[] {
  let t = text.trim();
  const fence = t.match(/```(?:json)?\s*([\s\S]*?)```/);
  if (fence) t = fence[1].trim();
  if (!t.startsWith('{') && !t.startsWith('[')) {
    const i = t.indexOf('{');
    const j = t.lastIndexOf('}');
    if (i >= 0 && j > i) t = t.slice(i, j + 1);
  }
  let j: unknown;
  try {
    j = JSON.parse(t);
  } catch {
    throw new AiJsonError('JSON không hợp lệ');
  }
  const opts = Array.isArray(j) ? j : (j as { options?: unknown })?.options;
  if (!Array.isArray(opts)) throw new AiJsonError('Thiếu mảng "options"');
  const out: RawOption[] = [];
  for (const o of opts) {
    if (!o || typeof o !== 'object') continue;
    const r = o as Record<string, unknown>;
    const segs = Array.isArray(r.segments) ? r.segments : [];
    const segments: AiSegment[] = [];
    for (const s of segs) {
      if (!s || typeof s !== 'object') continue;
      const start = parseTimestamp((s as Record<string, unknown>).start);
      const end = parseTimestamp((s as Record<string, unknown>).end);
      if (start === null || end === null) continue;
      segments.push({ start, end, reason: String((s as Record<string, unknown>).reason ?? '') });
    }
    if (!segments.length) continue;
    out.push({
      title: String(r.title ?? 'Phương án'),
      hook: String(r.hook ?? ''),
      reason: String(r.reason ?? ''),
      score: clampScore(Number(r.score)),
      segments,
    });
  }
  if (!out.length) throw new AiJsonError('Không có phương án hợp lệ');
  return out;
}

function clampScore(v: number): number {
  if (!Number.isFinite(v)) return 0;
  // accept 0..1 or 0..10 scales too
  if (v <= 1) v *= 100;
  else if (v <= 10) v *= 10;
  return Math.max(0, Math.min(100, Math.round(v)));
}

export interface PostContext {
  duration: number;
  target: number;
  keepOrder: boolean;
  words?: TranscriptWord[];
  silences?: Interval[];
  quiet?: number[];
  /** Local quality score of a source range (energy / motion); higher = better. */
  segScore?: (a: number, b: number) => number;
  pad?: number;
}

const MERGE_GAP = 0.3;
const MIN_SEG = 1;

interface Seg {
  start: number;
  end: number;
  reason: string;
}

export function postprocessOption(raw: RawOption, ctx: PostContext): AiOption | null {
  const snapCtx: SnapContext = { words: ctx.words, silences: ctx.silences, quiet: ctx.quiet };
  const snapOpts = { maxShift: 1.5, pad: ctx.pad ?? 0.15 };
  const D = ctx.duration;

  // 1. validate & clamp
  let segs: Seg[] = [];
  for (const s of raw.segments) {
    if (!Number.isFinite(s.start) || !Number.isFinite(s.end)) continue;
    let a = Math.max(0, s.start);
    let b = s.end;
    if (b > D) {
      if (b - D > 2) b = D; // way out of range → clamp anyway, drop if empty below
      else b = D;
    }
    if (a >= D || b - a < 0.2) continue;
    segs.push({ start: a, end: b, reason: s.reason });
    a = b;
  }
  if (!segs.length) return null;

  // 2-3. order & remove overlaps
  if (ctx.keepOrder) segs.sort((x, y) => x.start - y.start);
  segs = removeOverlaps(segs, ctx.keepOrder);

  // 4. snap to word boundaries / silences
  segs = segs.map((s) => {
    const a = snapStart(s.start, snapCtx, snapOpts);
    const b = snapEnd(s.end, snapCtx, snapOpts, D);
    return b - a >= 0.3 ? { ...s, start: a, end: b } : s;
  });
  segs = removeOverlaps(segs, ctx.keepOrder);

  // 5. merge segments separated by < 0.3 s (only when they follow in time)
  const merged: Seg[] = [];
  for (const s of segs) {
    const p = merged[merged.length - 1];
    if (p && s.start >= p.end - 1e-6 && s.start - p.end < MERGE_GAP) {
      p.end = s.end;
      if (s.reason && s.reason !== p.reason) p.reason = p.reason ? `${p.reason}; ${s.reason}` : s.reason;
    } else merged.push({ ...s });
  }
  // 6. drop segments shorter than 1 s
  segs = merged.filter((s) => s.end - s.start >= MIN_SEG);
  if (!segs.length) return null;

  // 7. fit the total duration into target ±10 %
  segs = fitDuration(segs, ctx, snapCtx, snapOpts);
  if (!segs.length) return null;

  const duration = segs.reduce((acc, s) => acc + s.end - s.start, 0);
  return {
    id: '',
    title: raw.title,
    hook: raw.hook,
    reason: raw.reason,
    score: raw.score,
    segments: segs.map((s) => ({ start: r3(s.start), end: r3(s.end), reason: s.reason })),
    duration: r3(duration),
  };
}

function removeOverlaps(segs: Seg[], keepOrder: boolean): Seg[] {
  const out: Seg[] = [];
  if (keepOrder) {
    for (const s of segs) {
      const p = out[out.length - 1];
      if (p && s.start < p.end) {
        p.end = Math.max(p.end, s.end);
        if (s.reason && !p.reason.includes(s.reason)) p.reason = p.reason ? `${p.reason}; ${s.reason}` : s.reason;
      } else out.push({ ...s });
    }
    return out;
  }
  // reorder allowed: later items lose the parts already used by earlier ones
  for (const s of segs) {
    let pieces: Seg[] = [{ ...s }];
    for (const o of out) {
      pieces = pieces.flatMap((pc) => {
        if (pc.end <= o.start || pc.start >= o.end) return [pc];
        const res: Seg[] = [];
        if (pc.start < o.start) res.push({ ...pc, end: o.start });
        if (pc.end > o.end) res.push({ ...pc, start: o.end });
        return res;
      });
    }
    const best = pieces.sort((x, y) => y.end - y.start - (x.end - x.start))[0];
    if (best && best.end - best.start >= 0.2) out.push(best);
  }
  return out;
}

function fitDuration(segs: Seg[], ctx: PostContext, snapCtx: SnapContext, snapOpts: { maxShift: number; pad: number }): Seg[] {
  const T = ctx.target;
  const lo = 0.9 * T;
  const hi = 1.1 * T;
  const score = (s: Seg) => (ctx.segScore ? ctx.segScore(s.start, s.end) : 0);
  const total = () => segs.reduce((a, s) => a + s.end - s.start, 0);
  for (let iter = 0; iter < 60; iter++) {
    const tot = total();
    if (tot >= lo - 1e-6 && tot <= hi + 1e-6) break;
    // candidates: lowest score first; the first segment (hook) is protected when possible
    const order = segs.map((s, i) => ({ i, v: score(s) })).sort((a, b) => a.v - b.v || b.i - a.i);
    if (tot > hi) {
      const need = tot - T;
      const pick = order.find((o) => o.i !== 0 || segs.length === 1)!;
      const s = segs[pick.i];
      const len = s.end - s.start;
      if (len - need >= MIN_SEG) {
        const raw = s.end - need;
        let e = snapEnd(raw, snapCtx, { ...snapOpts, maxShift: 0.6 }, ctx.duration);
        if (e >= s.end - 0.05 || e - s.start < MIN_SEG || Math.abs(e - raw) > 0.6) e = raw;
        s.end = e;
      } else if (segs.length > 1) {
        segs.splice(pick.i, 1);
      } else {
        s.end = s.start + T;
      }
    } else {
      const need = T - tot;
      let done = false;
      for (const o of order) {
        const s = segs[o.i];
        const limit = roomAfter(segs, o.i, ctx.duration);
        if (limit - s.end < 0.2) continue;
        const raw = Math.min(limit, s.end + need);
        let e = snapEnd(raw, snapCtx, { ...snapOpts, maxShift: 0.6 }, ctx.duration);
        if (e > limit || e <= s.end) e = raw;
        s.end = e;
        done = true;
        break;
      }
      if (!done) break;
    }
  }
  return segs.filter((s) => s.end - s.start >= MIN_SEG - 1e-6);
}

/** How far a segment's end can grow without touching any other segment. */
function roomAfter(segs: Seg[], i: number, duration: number): number {
  const s = segs[i];
  let limit = duration;
  for (let k = 0; k < segs.length; k++) {
    if (k === i) continue;
    if (segs[k].start >= s.end - 1e-6) limit = Math.min(limit, segs[k].start - 0.05);
  }
  return limit;
}

export function postprocessAll(raws: RawOption[], ctx: PostContext): AiOption[] {
  const out: AiOption[] = [];
  raws.forEach((r, i) => {
    const o = postprocessOption(r, ctx);
    if (o) out.push({ ...o, id: `opt_${Date.now().toString(36)}_${i}` });
  });
  out.sort((a, b) => b.score - a.score);
  return out;
}

function r3(v: number): number {
  return Math.round(v * 1000) / 1000;
}
