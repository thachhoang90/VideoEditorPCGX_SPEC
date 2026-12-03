// Pure timeline operations on ProjectDoc (immutable updates).
//
// The main video track holds video clips (ranges of the source) and, since
// 2.3.6, image clips. Clips are always kept sorted by `start` and never
// overlap. With "Hút dính" (track.magnetic) on they are packed back to back;
// off (the default since 2.3.6) gaps are allowed and moving a clip onto
// another pushes the later ones to the right.
import type { Clip, ClipCrop, ClipMotionFx, ProjectDoc, VideoTrack } from './types';

export const MIN_CLIP = 0.1; // seconds
const EPS = 1e-6;

let idCounter = 0;
export function uid(prefix = 'c'): string {
  idCounter = (idCounter + 1) % 1e6;
  const rnd = Math.random().toString(36).slice(2, 8);
  return `${prefix}_${Date.now().toString(36)}${idCounter.toString(36)}${rnd}`;
}

export function defaultCrop(): ClipCrop {
  return { mode: 'track', zoom: 1, keyframes: [] };
}

export function makeClip(sourceStart: number, sourceEnd: number, extra: Partial<Clip> = {}): Clip {
  return {
    id: extra.id ?? uid(),
    sourceStart,
    sourceEnd,
    start: 0,
    volume: 1,
    speed: 1,
    crop: defaultCrop(),
    origin: 'user',
    ...extra,
  };
}

/** A still picture on the main track (shown full frame, "fit + blurred background" by default). */
export function makeImageMainClip(assetId: string, duration: number, extra: Partial<Clip> = {}): Clip {
  return makeClip(0, Math.max(MIN_CLIP, duration), { kind: 'image', assetId, crop: { mode: 'fit-blur', zoom: 1, keyframes: [] }, volume: 0, ...extra, speed: 1 });
}

export function isImageClip(c: Clip): boolean {
  return c.kind === 'image';
}

export const MIN_SPEED = 0.25;
export const MAX_SPEED = 4;

export function clampSpeed(v: number): number {
  return Number.isFinite(v) && v > 0 ? Math.min(MAX_SPEED, Math.max(MIN_SPEED, v)) : 1;
}

/** Timeline duration of a clip (source length divided by speed). */
export function clipDuration(c: Clip): number {
  return Math.max(0, c.sourceEnd - c.sourceStart) / (c.speed || 1);
}

export function clipEnd(c: Clip): number {
  return c.start + clipDuration(c);
}

export function mainTrack(doc: ProjectDoc): VideoTrack {
  const t = doc.tracks.find((tr): tr is VideoTrack => tr.kind === 'video');
  if (!t) throw new Error('Dự án không có track video chính');
  return t;
}

export function mainClips(doc: ProjectDoc): Clip[] {
  return mainTrack(doc).clips;
}

export function isMagnetic(doc: ProjectDoc): boolean {
  return !!mainTrack(doc).magnetic;
}

/**
 * Bring a clip list into a valid state.
 * - magnetic: pack back to back in list order;
 * - free: sort by start (start ≥ 0) and remove overlaps. Clips in `fixed`
 *   (the ones the user just moved or inserted) keep their place; any other
 *   clip that would overlap is pushed to the right.
 */
export function normalizeClips(clips: Clip[], magnetic: boolean, fixed?: Set<string>): Clip[] {
  if (magnetic) {
    let t = 0;
    let changed = false;
    const out = clips.map((c) => {
      const moved = Math.abs(c.start - t) > EPS;
      if (moved) changed = true;
      const nc = moved ? { ...c, start: t } : c;
      t += clipDuration(c);
      return nc;
    });
    return changed ? out : clips;
  }
  const order = new Map(clips.map((c, i) => [c.id, i]));
  const byStart = (a: Clip, b: Clip) => a.start - b.start || order.get(a.id)! - order.get(b.id)!;
  const pinned = clips.filter((c) => fixed?.has(c.id)).sort(byStart);
  const minPinned = pinned.length ? Math.min(...pinned.map((c) => c.start)) : 0;
  const shift = minPinned < 0 ? -minPinned : 0;
  const placed: Clip[] = pinned.map((c) => (shift ? { ...c, start: c.start + shift } : c));
  const rest = clips.filter((c) => !fixed?.has(c.id)).sort(byStart);
  for (const c of rest) {
    let s = Math.max(0, c.start);
    const d = clipDuration(c);
    // push right until it fits (placed clips never overlap each other)
    for (let guard = 0; guard < placed.length + 1; guard++) {
      const hit = placed.find((p) => s < clipEnd(p) - EPS && p.start < s + d - EPS);
      if (!hit) break;
      s = clipEnd(hit);
    }
    placed.push(Math.abs(s - c.start) > EPS ? { ...c, start: s } : c);
  }
  const out = placed.sort(byStart);
  return out.length === clips.length && out.every((c, i) => c === clips[i]) ? clips : out;
}

/** Re-pack magnetic tracks so clip.start values are contiguous. */
export function packTrack<T extends { kind: string; magnetic?: boolean; clips: unknown[] }>(track: T): T {
  if (track.kind !== 'video') return track;
  const vt = track as unknown as VideoTrack;
  const clips = normalizeClips(vt.clips, !!vt.magnetic);
  return clips === vt.clips ? track : ({ ...vt, clips } as unknown as T);
}

export function withMainClips(doc: ProjectDoc, clips: Clip[], fixed?: Set<string>): ProjectDoc {
  const main = mainTrack(doc);
  return {
    ...doc,
    tracks: doc.tracks.map((tr) => (tr === main ? { ...main, clips: normalizeClips(clips, !!main.magnetic, fixed) } : tr)),
  };
}

/** "Hút dính": on = pack the main track now and keep it packed. */
export function setMagnetic(doc: ProjectDoc, on: boolean): ProjectDoc {
  const main = mainTrack(doc);
  if (!!main.magnetic === on) return doc;
  return { ...doc, tracks: doc.tracks.map((tr) => (tr === main ? { ...main, magnetic: on, clips: normalizeClips(main.clips, on) } : tr)) };
}

/** End of the last clip (gaps included). */
export function timelineDuration(doc: ProjectDoc): number {
  return mainClips(doc).reduce((m, c) => Math.max(m, clipEnd(c)), 0);
}

export interface Located {
  index: number;
  clip: Clip;
  /** Source time corresponding to the timeline time. */
  sourceTime: number;
  /** Offset inside the clip. */
  offset: number;
}

/**
 * The clip under timeline time t, or null when t falls in a gap. Times past
 * the end map to the last frame of the last clip.
 */
export function locate(doc: ProjectDoc, t: number): Located | null {
  const clips = mainClips(doc);
  if (clips.length === 0) return null;
  const last = clips.length - 1;
  for (let i = 0; i < clips.length; i++) {
    const c = clips[i];
    const d = clipDuration(c);
    const inside = t >= c.start - EPS && (t < c.start + d - EPS || (i === last && t >= c.start));
    if (inside) {
      const offset = Math.min(Math.max(0, t - c.start), d);
      return { index: i, clip: c, sourceTime: Math.min(c.sourceEnd, c.sourceStart + offset * (c.speed || 1)), offset };
    }
  }
  return null;
}

/** Next clip starting at or after t (gaps: what comes next). */
export function nextClipIndex(doc: ProjectDoc, t: number): number {
  const clips = mainClips(doc);
  return clips.findIndex((c) => c.start >= t - EPS);
}

export function clipTimelineStart(doc: ProjectDoc, index: number): number {
  return mainClips(doc)[index]?.start ?? 0;
}

/** Split the clip under timeline time t. Returns doc unchanged if t is on an edge or in a gap. */
export function splitAt(doc: ProjectDoc, t: number): { doc: ProjectDoc; newId?: string } {
  const loc = locate(doc, t);
  if (!loc) return { doc };
  const { clip, offset, index } = loc;
  if (offset < MIN_CLIP - EPS || clipDuration(clip) - offset < MIN_CLIP - EPS) return { doc };
  const [left, right] = splitClipAt(clip, clip.sourceStart + offset * (clip.speed || 1));
  const clips = mainClips(doc).slice();
  clips.splice(index, 1, left, right);
  return { doc: withMainClips(doc, clips), newId: right.id };
}

/** Split one clip at a source time: [left, right] (right gets a new id, the transition stays on the left part). */
export function splitClipAt(clip: Clip, cut: number): [Clip, Clip] {
  const u = (cut - clip.sourceStart) / Math.max(1e-6, clip.sourceEnd - clip.sourceStart);
  const left: Clip = { ...clip, sourceEnd: cut, crop: splitCrop(clip.crop, clip.sourceStart, cut), fx: splitFx(clip.fx, 0, u) };
  const right: Clip = {
    ...clip,
    id: uid(),
    sourceStart: cut,
    start: clip.start + (cut - clip.sourceStart) / (clip.speed || 1),
    crop: splitCrop(clip.crop, cut, clip.sourceEnd),
    fx: splitFx(clip.fx, u, 1),
  };
  delete right.transitionIn;
  if (!left.fx) delete left.fx;
  if (!right.fx) delete right.fx;
  return [left, right];
}

/** The part u0..u1 (0..1 of the clip) of a clip's zoom animation (2.3.8). */
export function splitFx(fx: ClipMotionFx | undefined, u0: number, u1: number): ClipMotionFx | undefined {
  if (!fx) return undefined;
  const z = (u: number) => fx.zoomFrom + (fx.zoomTo - fx.zoomFrom) * Math.min(1, Math.max(0, u));
  const r = (v: number) => Math.round(v * 1000) / 1000;
  return { ...fx, zoomFrom: r(z(u0)), zoomTo: r(z(u1)) };
}

/** Keep manual keyframes relevant to [a, b] plus the neighbours needed for interpolation. */
function splitCrop(crop: ClipCrop, a: number, b: number): ClipCrop {
  if (crop.keyframes.length === 0) return crop;
  const kfs = crop.keyframes;
  const inside = kfs.filter((k) => k.t >= a && k.t <= b);
  const before = kfs.filter((k) => k.t < a).pop();
  const after = kfs.find((k) => k.t > b);
  const out = [...(before ? [before] : []), ...inside, ...(after ? [after] : [])];
  return { ...crop, keyframes: out };
}

/** Delete clips. Magnetic: later clips close the gap; free: the gap stays. */
export function deleteClips(doc: ProjectDoc, ids: string[]): ProjectDoc {
  const set = new Set(ids);
  return withMainClips(
    doc,
    mainClips(doc).filter((c) => !set.has(c.id)),
  );
}

/**
 * Trim a clip edge. `sourceTime` is the requested new source in/out point.
 * Clamped to the source duration and a minimum length; on a free track the
 * clip cannot grow over its neighbours (the opposite edge stays in place).
 */
export function trimClip(doc: ProjectDoc, id: string, edge: 'start' | 'end', sourceTime: number): ProjectDoc {
  const all = mainClips(doc);
  const i = all.findIndex((c) => c.id === id);
  if (i < 0) return doc;
  const c = all[i];
  const sp = c.speed || 1;
  const magnetic = isMagnetic(doc);
  const prevEnd = magnetic || i === 0 ? 0 : clipEnd(all[i - 1]);
  const nextStart = magnetic || i === all.length - 1 ? Infinity : all[i + 1].start;
  const image = isImageClip(c);
  const maxT = image ? Infinity : doc.source?.duration ?? Infinity;
  let next: Clip;
  if (edge === 'start') {
    const minS = image ? -Infinity : 0;
    const s = clamp(sourceTime, minS, c.sourceEnd - MIN_CLIP * sp);
    // Free track: the left edge moves on the timeline but stops at 0 / the
    // previous clip; beyond that the clip grows to the right instead.
    const start = magnetic ? c.start : Math.max(prevEnd, c.start + (s - c.sourceStart) / sp);
    next = image ? { ...c, start, sourceStart: 0, sourceEnd: c.sourceEnd - s } : { ...c, sourceStart: s, start };
  } else {
    let e = clamp(sourceTime, c.sourceStart + MIN_CLIP * sp, maxT);
    if (c.start + (e - c.sourceStart) / sp > nextStart) e = c.sourceStart + (nextStart - c.start) * sp;
    next = { ...c, sourceEnd: e };
  }
  const clips = all.slice();
  clips[i] = next;
  return withMainClips(doc, clips, new Set([id]));
}

/** Move one clip to another position in the order. */
export function moveClip(doc: ProjectDoc, id: string, toIndex: number): ProjectDoc {
  return moveClips(doc, [id], toIndex);
}

export function duplicateClip(doc: ProjectDoc, id: string): { doc: ProjectDoc; newId?: string } {
  const r = duplicateClips(doc, [id]);
  return { doc: r.doc, newId: r.newIds[0] };
}

export function updateClip(doc: ProjectDoc, id: string, patch: Partial<Clip>): ProjectDoc {
  return updateClips(doc, [id], patch);
}

/**
 * Magnetic track: move a group of clips (kept in their current order) so the
 * group starts at position `toIndex` among the remaining clips.
 */
export function moveClips(doc: ProjectDoc, ids: string[], toIndex: number): ProjectDoc {
  const set = new Set(ids);
  const all = mainClips(doc);
  const moving = all.filter((c) => set.has(c.id));
  if (!moving.length) return doc;
  const rest = all.filter((c) => !set.has(c.id));
  const idx = clamp(Math.round(toIndex), 0, rest.length);
  const next = [...rest.slice(0, idx), ...moving, ...rest.slice(idx)];
  if (next.every((c, i) => c === all[i])) return doc;
  if (isMagnetic(doc)) return withMainClips(doc, next);
  // Free track: the reordered stretch (from the first to the last position
  // that changed) is laid out back to back from where it began; clips after
  // it keep their places (pushed only if they would be covered).
  let lo = 0;
  while (lo < all.length && next[lo] === all[lo]) lo++;
  let hi = all.length - 1;
  while (hi > lo && next[hi] === all[hi]) hi--;
  let t = all[lo].start;
  const laid = next.map((c, i) => {
    if (i < lo || i > hi) return c;
    const nc = Math.abs(c.start - t) > EPS ? { ...c, start: t } : c;
    t += clipDuration(c);
    return nc;
  });
  return withMainClips(doc, laid, new Set(laid.slice(lo, hi + 1).map((c) => c.id)));
}

/** Free track: shift clips in time by dt (they keep their place, other clips are pushed). */
export function shiftClips(doc: ProjectDoc, ids: string[], dt: number): ProjectDoc {
  const set = new Set(ids);
  const all = mainClips(doc);
  const moving = all.filter((c) => set.has(c.id));
  if (!moving.length || Math.abs(dt) < EPS) return doc;
  const d = Math.max(dt, -Math.min(...moving.map((c) => c.start)));
  return withMainClips(
    doc,
    all.map((c) => (set.has(c.id) ? { ...c, start: c.start + d } : c)),
    set,
  );
}

/** Duplicate the given clips; the copies go right after the last selected clip (later clips are pushed). */
export function duplicateClips(doc: ProjectDoc, ids: string[]): { doc: ProjectDoc; newIds: string[] } {
  const set = new Set(ids);
  const all = mainClips(doc);
  const picked = all.filter((c) => set.has(c.id));
  if (!picked.length) return { doc, newIds: [] };
  const lastIdx = Math.max(...picked.map((c) => all.indexOf(c)));
  const from = Math.min(...picked.map((c) => c.start));
  const to = Math.max(...picked.map(clipEnd));
  const copies = picked.map((c) => ({ ...c, id: uid(), groupId: undefined, start: c.start - from + to, crop: { ...c.crop, keyframes: [...c.crop.keyframes] } }));
  const next = [...all.slice(0, lastIdx + 1), ...copies, ...all.slice(lastIdx + 1)];
  // later clips first move right by the copies' length so the gap pattern is kept
  const shift = to - from;
  const moved = next.map((c, i) => (i > lastIdx + copies.length && c.start >= to - EPS ? { ...c, start: c.start + shift } : c));
  return { doc: withMainClips(doc, moved, new Set(copies.map((c) => c.id))), newIds: copies.map((c) => c.id) };
}

/**
 * Apply a patch (or an updater) to several clips at once. On a free track,
 * when a clip gets longer or shorter (speed), the clips stuck right after it
 * follow (a gap before a clip ends that chain).
 */
export function updateClips(doc: ProjectDoc, ids: string[], patch: Partial<Clip> | ((c: Clip) => Clip)): ProjectDoc {
  const set = new Set(ids);
  const all = mainClips(doc);
  const changed = all.map((c) => (set.has(c.id) ? (typeof patch === 'function' ? patch(c) : { ...c, ...patch }) : c));
  if (isMagnetic(doc)) return withMainClips(doc, changed);
  let shift = 0;
  const out = changed.map((c, i) => {
    const old = all[i];
    if (i > 0 && old.start - clipEnd(all[i - 1]) > 1e-3) shift = 0; // a gap: the chain stops here
    const nc = shift ? { ...c, start: c.start + shift } : c;
    shift += clipDuration(c) - clipDuration(old);
    return nc;
  });
  return withMainClips(doc, out);
}

/**
 * Insert a clip at timeline time t ("chèn vào giữa video"): on a clip, it
 * goes to the nearer edge of that clip; in a gap, exactly at t. Later clips
 * are pushed right to make room.
 */
export function insertClipAt(doc: ProjectDoc, clip: Clip, t: number): ProjectDoc {
  const all = mainClips(doc);
  let at = Math.max(0, t);
  let idx = all.findIndex((c) => c.start >= at - EPS);
  const loc = locate(doc, at);
  if (loc && at < timelineDuration(doc) - EPS) {
    const before = loc.offset < clipDuration(loc.clip) / 2;
    at = before ? loc.clip.start : clipEnd(loc.clip);
    idx = before ? loc.index : loc.index + 1;
  } else if (at >= timelineDuration(doc) - EPS) {
    if (isMagnetic(doc)) at = timelineDuration(doc);
    idx = all.length;
  }
  if (idx < 0) idx = all.length;
  const placed = { ...clip, start: at };
  if (isMagnetic(doc)) return withMainClips(doc, [...all.slice(0, idx), placed, ...all.slice(idx)]);
  // free track: the new clip keeps its place, clips it would cover are pushed right
  return withMainClips(doc, [...all, placed], new Set([clip.id]));
}

export interface SegmentInput {
  start: number;
  end: number;
  reason?: string;
}

/** Replace the main track with the given source segments (back to back). */
export function replaceWithSegments(doc: ProjectDoc, segs: SegmentInput[], origin: Clip['origin']): ProjectDoc {
  let t = 0;
  const clips = segs
    .filter((s) => s.end - s.start >= MIN_CLIP)
    .map((s) => {
      const c = makeClip(s.start, s.end, { origin, reason: s.reason, start: t });
      t += s.end - s.start;
      return c;
    });
  return withMainClips(doc, clips);
}

/**
 * Snap a timeline time to the closest candidate within `threshold` seconds.
 * Returns the original time when nothing is close enough.
 */
export function snapTime(t: number, candidates: number[], threshold: number): { t: number; snapped: boolean } {
  let best = t;
  let bestD = threshold;
  for (const c of candidates) {
    const d = Math.abs(c - t);
    if (d <= bestD) {
      bestD = d;
      best = c;
    }
  }
  return { t: best, snapped: best !== t };
}

/** Timeline-time edges of all clips (for snapping). */
export function clipEdges(doc: ProjectDoc, excludeId?: string): number[] {
  const out: number[] = [];
  for (const c of mainClips(doc)) {
    if (c.id !== excludeId) out.push(c.start, clipEnd(c));
  }
  return out;
}

/** Gaps (empty stretches) of the main track, up to its end. */
export function mainGaps(doc: ProjectDoc): Array<{ start: number; end: number }> {
  const out: Array<{ start: number; end: number }> = [];
  let t = 0;
  for (const c of mainClips(doc)) {
    if (c.start - t > EPS) out.push({ start: t, end: c.start });
    t = Math.max(t, clipEnd(c));
  }
  return out;
}

export function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v));
}
