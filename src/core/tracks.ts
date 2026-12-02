// Operations on the free-position tracks: added audio ("music"), image
// overlays and subtitles. All immutable.
import type { AudioClip, ImageClip, MediaAsset, ProjectDoc, SubtitleCue, SubtitleStyle, Track, TrackKind, TrackOf } from './types';
import { clamp, clampSpeed, uid } from './timeline';

export type FreeKind = 'music' | 'image' | 'subtitle';
export type FreeItem = AudioClip | ImageClip | SubtitleCue;
export interface FreeItemMap {
  music: AudioClip;
  image: ImageClip;
  subtitle: SubtitleCue;
}

export const DEFAULT_SUBTITLE_STYLE: SubtitleStyle = {
  size: 0.05,
  posY: 0.78,
  color: '#ffffff',
  outline: true,
  box: false,
  maxCharsPerLine: 32,
};

export function defaultTracks(): Track[] {
  return [
    { id: 'v1', kind: 'video', name: 'Video chính', magnetic: true, clips: [] },
    { id: 'a1', kind: 'audio', name: 'Âm thanh gốc', linkedTrackId: 'v1', clips: [] },
    { id: 'm1', kind: 'music', name: 'Âm thanh thêm', clips: [] },
    { id: 'i1', kind: 'image', name: 'Ảnh', clips: [] },
    { id: 's1', kind: 'subtitle', name: 'Phụ đề', clips: [], style: { ...DEFAULT_SUBTITLE_STYLE } },
  ];
}

/** Make sure every track kind exists once (older projects lack the new ones). */
export function ensureTracks(tracks: Track[]): Track[] {
  const out = tracks.slice();
  for (const t of defaultTracks()) if (!out.some((x) => x.kind === t.kind)) out.push(t);
  const order: TrackKind[] = ['video', 'audio', 'music', 'image', 'subtitle'];
  return out.sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind));
}

export function getTrack<K extends TrackKind>(doc: ProjectDoc, kind: K): TrackOf<K> | undefined {
  return doc.tracks.find((t): t is TrackOf<K> => t.kind === kind);
}

export function items<K extends FreeKind>(doc: ProjectDoc, kind: K): FreeItemMap[K][] {
  const t = getTrack(doc, kind) as { clips: FreeItemMap[K][] } | undefined;
  return t?.clips ?? [];
}

export function withTrack<K extends TrackKind>(doc: ProjectDoc, kind: K, fn: (t: TrackOf<K>) => TrackOf<K>): ProjectDoc {
  let found = false;
  const tracks = doc.tracks.map((t) => {
    if (t.kind !== kind) return t;
    found = true;
    return fn(t as TrackOf<K>);
  });
  if (!found) {
    const t = defaultTracks().find((x) => x.kind === kind) as TrackOf<K>;
    return { ...doc, tracks: ensureTracks([...doc.tracks, fn(t)]) };
  }
  return { ...doc, tracks };
}

function sortByStart<T extends { start: number }>(a: T[]): T[] {
  return a.slice().sort((x, y) => x.start - y.start);
}

// ---------- timing helpers ----------

export function itemStart(it: FreeItem): number {
  return it.start;
}

export function itemEnd(it: FreeItem): number {
  if ('duration' in it) return it.start + it.duration;
  if ('assetId' in it && 'sourceEnd' in it) return it.start + (it.sourceEnd - it.sourceStart) / (it.speed || 1);
  return (it as SubtitleCue).end;
}

export function audioClipDuration(c: AudioClip): number {
  return (c.sourceEnd - c.sourceStart) / (c.speed || 1);
}

// ---------- generic free-item operations ----------

export function removeItems(doc: ProjectDoc, kind: FreeKind, ids: string[]): ProjectDoc {
  const set = new Set(ids);
  return withTrack(doc, kind, (t) => ({ ...t, clips: (t.clips as FreeItem[]).filter((c) => !set.has(c.id)) }) as typeof t);
}

/** Shift items in time by `delta` seconds (never before 0). */
export function moveItems(doc: ProjectDoc, kind: FreeKind, ids: string[], delta: number): ProjectDoc {
  const set = new Set(ids);
  const list = items(doc, kind) as FreeItem[];
  const minStart = Math.min(...list.filter((c) => set.has(c.id)).map((c) => c.start));
  const d = Math.max(delta, -minStart);
  return withTrack(doc, kind, (t) => ({
    ...t,
    clips: sortByStart(
      (t.clips as FreeItem[]).map((c) => {
        if (!set.has(c.id)) return c;
        if ('end' in c && !('duration' in c) && !('assetId' in c)) return { ...c, start: c.start + d, end: (c as SubtitleCue).end + d };
        return { ...c, start: c.start + d };
      }),
    ),
  }) as typeof t);
}

/** Copy items and place each copy right after the end of the whole selection. */
export function duplicateItems(doc: ProjectDoc, kind: FreeKind, ids: string[]): { doc: ProjectDoc; newIds: string[] } {
  const set = new Set(ids);
  const list = items(doc, kind) as FreeItem[];
  const picked = list.filter((c) => set.has(c.id));
  if (!picked.length) return { doc, newIds: [] };
  const from = Math.min(...picked.map(itemStart));
  const to = Math.max(...picked.map(itemEnd));
  const shift = to - from;
  const copies = picked.map((c) => {
    const n = { ...c, id: uid(kind[0]), start: c.start + shift } as FreeItem;
    if (kind === 'subtitle') (n as SubtitleCue).end = (c as SubtitleCue).end + shift;
    return n;
  });
  return {
    doc: withTrack(doc, kind, (t) => ({ ...t, clips: sortByStart([...(t.clips as FreeItem[]), ...copies]) }) as typeof t),
    newIds: copies.map((c) => c.id),
  };
}

export function updateItems<K extends FreeKind>(
  doc: ProjectDoc,
  kind: K,
  ids: string[],
  patch: Partial<FreeItemMap[K]> | ((c: FreeItemMap[K]) => FreeItemMap[K]),
): ProjectDoc {
  const set = new Set(ids);
  const fn = (c: FreeItemMap[K]): FreeItemMap[K] => (typeof patch === 'function' ? patch(c) : { ...c, ...patch });
  return withTrack(doc, kind, (t) => {
    const list = (t as unknown as { clips: FreeItemMap[K][] }).clips;
    return { ...t, clips: sortByStart(list.map((c) => (set.has(c.id) ? fn(c) : c))) } as typeof t;
  });
}

// ---------- added audio ----------

export function makeAudioClip(asset: MediaAsset, start: number, extra: Partial<AudioClip> = {}): AudioClip {
  return {
    id: uid('m'),
    assetId: asset.id,
    sourceStart: 0,
    sourceEnd: asset.duration ?? 0,
    start: Math.max(0, start),
    volume: 1,
    speed: 1,
    fadeIn: 0,
    fadeOut: 0,
    ...extra,
  };
}

export function addAudioClip(doc: ProjectDoc, clip: AudioClip): ProjectDoc {
  return withTrack(doc, 'music', (t) => ({ ...t, clips: sortByStart([...t.clips, clip]) }));
}

/** Trim an added-audio clip edge (timeline-time delta applied through its speed). */
export function trimAudioClip(doc: ProjectDoc, id: string, edge: 'start' | 'end', sourceTime: number, assetDuration: number): ProjectDoc {
  return updateItems(doc, 'music', [id], (c: AudioClip) => {
    if (edge === 'start') {
      const s = clamp(sourceTime, 0, c.sourceEnd - 0.1);
      return { ...c, start: Math.max(0, c.start + (s - c.sourceStart) / c.speed), sourceStart: s };
    }
    return { ...c, sourceEnd: clamp(sourceTime, c.sourceStart + 0.1, assetDuration || Infinity) };
  });
}

export function setAudioSpeed(c: AudioClip, speed: number): AudioClip {
  return { ...c, speed: clampSpeed(speed) };
}

// ---------- images ----------

export function makeImageClip(asset: MediaAsset, start: number, duration: number, extra: Partial<ImageClip> = {}): ImageClip {
  return { id: uid('i'), assetId: asset.id, start: Math.max(0, start), duration: Math.max(0.2, duration), x: 0.5, y: 0.5, w: 0.4, opacity: 1, ...extra };
}

export function addImageClip(doc: ProjectDoc, clip: ImageClip): ProjectDoc {
  return withTrack(doc, 'image', (t) => ({ ...t, clips: sortByStart([...t.clips, clip]) }));
}

// ---------- subtitles ----------

export function setCues(doc: ProjectDoc, cues: Array<Omit<SubtitleCue, 'id'> & { id?: string }>): ProjectDoc {
  return withTrack(doc, 'subtitle', (t) => ({
    ...t,
    clips: sortByStart(cues.map((c) => ({ id: c.id ?? uid('s'), start: c.start, end: Math.max(c.start + 0.1, c.end), text: c.text }))),
  }));
}

export function addCue(doc: ProjectDoc, start: number, end: number, text: string): { doc: ProjectDoc; id: string } {
  const id = uid('s');
  return { doc: withTrack(doc, 'subtitle', (t) => ({ ...t, clips: sortByStart([...t.clips, { id, start, end, text }]) })), id };
}

export function subtitleStyle(doc: ProjectDoc): SubtitleStyle {
  return getTrack(doc, 'subtitle')?.style ?? DEFAULT_SUBTITLE_STYLE;
}

export function setSubtitleStyle(doc: ProjectDoc, patch: Partial<SubtitleStyle>): ProjectDoc {
  return withTrack(doc, 'subtitle', (t) => ({ ...t, style: { ...t.style, ...patch } }));
}

/** Cue visible at timeline time t (the last one that started). */
export function cueAt(cues: SubtitleCue[], t: number): SubtitleCue | null {
  let found: SubtitleCue | null = null;
  for (const c of cues) {
    if (c.start <= t && t < c.end) found = c;
    if (c.start > t) break;
  }
  return found;
}

// ---------- assets ----------

export function assetById(doc: ProjectDoc, id: string): MediaAsset | undefined {
  return doc.assets.find((a) => a.id === id);
}

export function addAsset(doc: ProjectDoc, asset: MediaAsset): ProjectDoc {
  if (doc.assets.some((a) => a.id === asset.id)) return doc;
  return { ...doc, assets: [...doc.assets, asset] };
}

/** Remove an asset and every clip that uses it. */
export function removeAsset(doc: ProjectDoc, id: string): ProjectDoc {
  let d: ProjectDoc = { ...doc, assets: doc.assets.filter((a) => a.id !== id) };
  d = withTrack(d, 'music', (t) => ({ ...t, clips: t.clips.filter((c) => c.assetId !== id) }));
  d = withTrack(d, 'image', (t) => ({ ...t, clips: t.clips.filter((c) => c.assetId !== id) }));
  return d;
}
