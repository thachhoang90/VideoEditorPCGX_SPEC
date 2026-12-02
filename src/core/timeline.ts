// Pure timeline operations on ProjectDoc (immutable updates).
import type { Clip, ClipCrop, ProjectDoc, VideoTrack } from './types';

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

export const MIN_SPEED = 0.25;
export const MAX_SPEED = 4;

export function clampSpeed(v: number): number {
  return Number.isFinite(v) && v > 0 ? Math.min(MAX_SPEED, Math.max(MIN_SPEED, v)) : 1;
}

/** Timeline duration of a clip (source length divided by speed). */
export function clipDuration(c: Clip): number {
  return Math.max(0, c.sourceEnd - c.sourceStart) / (c.speed || 1);
}

export function mainTrack(doc: ProjectDoc): VideoTrack {
  const t = doc.tracks.find((tr): tr is VideoTrack => tr.kind === 'video');
  if (!t) throw new Error('Dự án không có track video chính');
  return t;
}

export function mainClips(doc: ProjectDoc): Clip[] {
  return mainTrack(doc).clips;
}

/** Re-pack magnetic tracks so clip.start values are contiguous. */
export function packTrack<T extends { kind: string; magnetic?: boolean; clips: unknown[] }>(track: T): T {
  if (track.kind !== 'video' || !track.magnetic) return track;
  const vt = track as unknown as VideoTrack;
  let t = 0;
  let changed = false;
  const clips = vt.clips.map((c) => {
    if (Math.abs(c.start - t) > EPS) changed = true;
    const nc = Math.abs(c.start - t) > EPS ? { ...c, start: t } : c;
    t += clipDuration(c);
    return nc;
  });
  return changed ? ({ ...vt, clips } as unknown as T) : track;
}

export function withMainClips(doc: ProjectDoc, clips: Clip[]): ProjectDoc {
  return {
    ...doc,
    tracks: doc.tracks.map((tr) => (tr.kind === 'video' && tr === mainTrack(doc) ? packTrack({ ...tr, clips } as VideoTrack) : tr)),
  };
}

export function timelineDuration(doc: ProjectDoc): number {
  return mainClips(doc).reduce((s, c) => s + clipDuration(c), 0);
}

export interface Located {
  index: number;
  clip: Clip;
  /** Source time corresponding to the timeline time. */
  sourceTime: number;
  /** Offset inside the clip. */
  offset: number;
}

/** Find the clip under timeline time t. Times past the end map to the last frame. */
export function locate(doc: ProjectDoc, t: number): Located | null {
  const clips = mainClips(doc);
  if (clips.length === 0) return null;
  let acc = 0;
  for (let i = 0; i < clips.length; i++) {
    const c = clips[i];
    const d = clipDuration(c);
    if (t < acc + d - EPS || i === clips.length - 1) {
      const offset = Math.min(Math.max(0, t - acc), d);
      return { index: i, clip: c, sourceTime: Math.min(c.sourceEnd, c.sourceStart + offset * (c.speed || 1)), offset };
    }
    acc += d;
  }
  return null;
}

export function clipTimelineStart(doc: ProjectDoc, index: number): number {
  const clips = mainClips(doc);
  let acc = 0;
  for (let i = 0; i < index && i < clips.length; i++) acc += clipDuration(clips[i]);
  return acc;
}

/** Split the clip under timeline time t. Returns doc unchanged if t is on an edge. */
export function splitAt(doc: ProjectDoc, t: number): { doc: ProjectDoc; newId?: string } {
  const loc = locate(doc, t);
  if (!loc) return { doc };
  const { clip, offset, index } = loc;
  if (offset < MIN_CLIP - EPS || clipDuration(clip) - offset < MIN_CLIP - EPS) return { doc };
  const cut = clip.sourceStart + offset * (clip.speed || 1);
  const left: Clip = { ...clip, sourceEnd: cut, crop: splitCrop(clip.crop, clip.sourceStart, cut) };
  const right: Clip = {
    ...clip,
    id: uid(),
    sourceStart: cut,
    crop: splitCrop(clip.crop, cut, clip.sourceEnd),
  };
  const clips = mainClips(doc).slice();
  clips.splice(index, 1, left, right);
  return { doc: withMainClips(doc, clips), newId: right.id };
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

export function deleteClips(doc: ProjectDoc, ids: string[]): ProjectDoc {
  const set = new Set(ids);
  return withMainClips(
    doc,
    mainClips(doc).filter((c) => !set.has(c.id)),
  );
}

/**
 * Trim a clip edge. `sourceTime` is the requested new source in/out point.
 * The result is clamped to the source duration and a minimum clip length.
 */
export function trimClip(
  doc: ProjectDoc,
  id: string,
  edge: 'start' | 'end',
  sourceTime: number,
): ProjectDoc {
  const maxT = doc.source?.duration ?? Infinity;
  const clips = mainClips(doc).map((c) => {
    if (c.id !== id) return c;
    if (edge === 'start') {
      const s = clamp(sourceTime, 0, c.sourceEnd - MIN_CLIP);
      return { ...c, sourceStart: s };
    }
    const e = clamp(sourceTime, c.sourceStart + MIN_CLIP, maxT);
    return { ...c, sourceEnd: e };
  });
  return withMainClips(doc, clips);
}

export function moveClip(doc: ProjectDoc, id: string, toIndex: number): ProjectDoc {
  const clips = mainClips(doc).slice();
  const from = clips.findIndex((c) => c.id === id);
  if (from < 0) return doc;
  const [c] = clips.splice(from, 1);
  const idx = clamp(Math.round(toIndex), 0, clips.length);
  clips.splice(idx, 0, c);
  return withMainClips(doc, clips);
}

export function duplicateClip(doc: ProjectDoc, id: string): { doc: ProjectDoc; newId?: string } {
  const clips = mainClips(doc).slice();
  const i = clips.findIndex((c) => c.id === id);
  if (i < 0) return { doc };
  const copy: Clip = { ...clips[i], id: uid(), crop: { ...clips[i].crop, keyframes: [...clips[i].crop.keyframes] } };
  clips.splice(i + 1, 0, copy);
  return { doc: withMainClips(doc, clips), newId: copy.id };
}

export function updateClip(doc: ProjectDoc, id: string, patch: Partial<Clip>): ProjectDoc {
  return withMainClips(
    doc,
    mainClips(doc).map((c) => (c.id === id ? { ...c, ...patch } : c)),
  );
}

/** Move a group of clips (kept in their current order) so the group starts at
 * position `toIndex` among the remaining clips. */
export function moveClips(doc: ProjectDoc, ids: string[], toIndex: number): ProjectDoc {
  const set = new Set(ids);
  const all = mainClips(doc);
  const moving = all.filter((c) => set.has(c.id));
  if (!moving.length) return doc;
  const rest = all.filter((c) => !set.has(c.id));
  const idx = clamp(Math.round(toIndex), 0, rest.length);
  const next = [...rest.slice(0, idx), ...moving, ...rest.slice(idx)];
  if (next.every((c, i) => c === all[i])) return doc;
  return withMainClips(doc, next);
}

/** Duplicate the given clips; the copies (in order) go right after the last selected clip. */
export function duplicateClips(doc: ProjectDoc, ids: string[]): { doc: ProjectDoc; newIds: string[] } {
  const set = new Set(ids);
  const all = mainClips(doc);
  const picked = all.filter((c) => set.has(c.id));
  if (!picked.length) return { doc, newIds: [] };
  const lastIdx = Math.max(...picked.map((c) => all.indexOf(c)));
  const copies = picked.map((c) => ({ ...c, id: uid(), crop: { ...c.crop, keyframes: [...c.crop.keyframes] } }));
  const next = [...all.slice(0, lastIdx + 1), ...copies, ...all.slice(lastIdx + 1)];
  return { doc: withMainClips(doc, next), newIds: copies.map((c) => c.id) };
}

/** Apply a patch (or an updater) to several clips at once. */
export function updateClips(doc: ProjectDoc, ids: string[], patch: Partial<Clip> | ((c: Clip) => Clip)): ProjectDoc {
  const set = new Set(ids);
  return withMainClips(
    doc,
    mainClips(doc).map((c) => (set.has(c.id) ? (typeof patch === 'function' ? patch(c) : { ...c, ...patch }) : c)),
  );
}

export interface SegmentInput {
  start: number;
  end: number;
  reason?: string;
}

/** Replace the main track with the given source segments. */
export function replaceWithSegments(doc: ProjectDoc, segs: SegmentInput[], origin: Clip['origin']): ProjectDoc {
  const clips = segs
    .filter((s) => s.end - s.start >= MIN_CLIP)
    .map((s) => makeClip(s.start, s.end, { origin, reason: s.reason }));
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
  let acc = 0;
  for (const c of mainClips(doc)) {
    const d = clipDuration(c);
    if (c.id !== excludeId) out.push(acc, acc + d);
    acc += d;
  }
  return out;
}

export function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v));
}
