// Operations on the free-position tracks: added audio ("music"), image
// overlays and subtitles. All immutable.
import type { AudioClip, GraphicClip, ImageClip, MediaAsset, OverlayClip, ProjectDoc, SfxClip, SubtitleCue, SubtitleStyle, Track, TrackKind, TrackOf } from './types';
import { resolveOverlayRows, MAX_OVERLAY_ROWS } from './overlay';
import { clamp, clampSpeed, uid } from './timeline';

export type FreeKind = 'music' | 'image' | 'subtitle' | 'overlay' | 'graphic' | 'sfx';
export type FreeItem = AudioClip | ImageClip | SubtitleCue | OverlayClip | GraphicClip | SfxClip;
export interface FreeItemMap {
  music: AudioClip;
  image: ImageClip;
  subtitle: SubtitleCue;
  overlay: OverlayClip;
  graphic: GraphicClip;
  sfx: SfxClip;
}
/** Lanes made of layers (rows) of items with start + duration. */
export type RowKind = 'image' | 'graphic' | 'sfx';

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
    // "Hút dính" off by default (2.3.6): clips can be dragged apart, gaps allowed
    { id: 'v1', kind: 'video', name: 'Video chính', magnetic: false, clips: [] },
    { id: 'a1', kind: 'audio', name: 'Âm thanh gốc', linkedTrackId: 'v1', clips: [] },
    { id: 'm1', kind: 'music', name: 'Âm thanh thêm', clips: [] },
    // 2.4 D: sound effects (generated or the user's own), several rows
    { id: 'x1', kind: 'sfx', name: 'Tiếng hiệu ứng', clips: [] },
    // 2.4: second videos / pictures in a card over the main video
    { id: 'o1', kind: 'overlay', name: 'Video phủ', clips: [] },
    { id: 'i1', kind: 'image', name: 'Ảnh', clips: [] },
    // 2.4 B: HTML motion graphics (text, cards…), drawn above everything
    { id: 'g1', kind: 'graphic', name: 'Đồ họa', clips: [] },
    { id: 's1', kind: 'subtitle', name: 'Phụ đề', clips: [], style: { ...DEFAULT_SUBTITLE_STYLE } },
  ];
}

/** Make sure every track kind exists once (older projects lack the new ones). */
export function ensureTracks(tracks: Track[]): Track[] {
  const out = tracks.slice();
  for (const t of defaultTracks()) if (!out.some((x) => x.kind === t.kind)) out.push(t);
  const order: TrackKind[] = ['video', 'audio', 'music', 'sfx', 'overlay', 'image', 'graphic', 'subtitle'];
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
  const newIds = copies.map((c) => c.id);
  let next = withTrack(doc, kind, (t) => ({ ...t, clips: sortByStart([...(t.clips as FreeItem[]), ...copies]) }) as typeof t);
  if (kind === 'image' || kind === 'graphic' || kind === 'sfx') next = resolveRows(next, kind, newIds);
  if (kind === 'overlay') next = withOverlayRows(next, newIds);
  return { doc: next, newIds };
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
  return { id: uid('i'), assetId: asset.id, start: Math.max(0, start), duration: Math.max(0.2, duration), x: 0.5, y: 0.5, w: 0.4, opacity: 1, row: 0, ...extra };
}

/** Add an image; if its row is busy at that time it goes to the nearest free row. */
export function addImageClip(doc: ProjectDoc, clip: ImageClip): ProjectDoc {
  const d = withTrack(doc, 'image', (t) => ({ ...t, clips: sortByStart([...t.clips, clip]) }));
  return resolveRows(d, 'image', [clip.id]);
}

// ---------- rows (layers) of the image and graphics lanes ----------

/** Rows of the image lane (layers). Row 0 is the bottom layer. */
export const MAX_IMAGE_ROWS = 8;
/** 2.4 B: rows of the "Đồ họa" lane. */
export const MAX_GRAPHIC_ROWS = 8;
/** 2.4 D: rows of the "Tiếng hiệu ứng" lane. */
export const MAX_SFX_ROWS = 6;
const ROW_EPS = 1e-3;

type RowItem = { id: string; start: number; duration: number; row: number };

function maxRows(kind: RowKind): number {
  return kind === 'graphic' ? MAX_GRAPHIC_ROWS : kind === 'sfx' ? MAX_SFX_ROWS : MAX_IMAGE_ROWS;
}

function clampRowOf(r: number, max: number): number {
  return Math.min(max - 1, Math.max(0, Math.round(Number.isFinite(r) ? r : 0)));
}

function timeOverlap(a: { start: number; duration: number }, b: { start: number; duration: number }): boolean {
  return a.start < b.start + b.duration - ROW_EPS && b.start < a.start + a.duration - ROW_EPS;
}

/** Number of rows in use (at least 1). */
export function usedImageRows(clips: Array<Pick<RowItem, 'row'>>): number {
  return clips.reduce((m, c) => Math.max(m, (c.row ?? 0) + 1), 1);
}
export const usedRows = usedImageRows;

/** Bottom layer first: the order in which images / graphics are drawn. */
export function imagesInDrawOrder<T extends Pick<ImageClip, 'row' | 'start'>>(clips: T[]): T[] {
  return clips.slice().sort((a, b) => (a.row ?? 0) - (b.row ?? 0) || a.start - b.start);
}
export const rowsInDrawOrder = imagesInDrawOrder;

function rowFree(placed: RowItem[], row: number, c: RowItem): boolean {
  return !placed.some((p) => p.row === row && timeOverlap(p, c));
}

/**
 * Nearest row (from `c.row`) where `c` does not overlap `placed`. Searches in
 * the preferred direction first, then the other way. Falls back to c.row.
 */
function nearestFreeRow(placed: RowItem[], c: RowItem, prefer: 'up' | 'down', max: number): number {
  const r0 = clampRowOf(c.row, max);
  if (rowFree(placed, r0, c)) return r0;
  const up: number[] = [];
  const down: number[] = [];
  for (let r = r0 + 1; r < max; r++) up.push(r);
  for (let r = r0 - 1; r >= 0; r--) down.push(r);
  for (const r of prefer === 'up' ? [...up, ...down] : [...down, ...up]) if (rowFree(placed, r, c)) return r;
  return r0;
}

/**
 * Move the given items out of overlaps: each one that shares its row with
 * another item at the same time goes to the nearest free row.
 */
export function resolveRows(doc: ProjectDoc, kind: RowKind, ids: string[], prefer: 'up' | 'down' = 'up'): ProjectDoc {
  const set = new Set(ids);
  const max = maxRows(kind);
  const list = items(doc, kind) as RowItem[];
  const moving = imagesInDrawOrder(list.filter((c) => set.has(c.id)));
  if (!moving.length) return doc;
  const placed = list.filter((c) => !set.has(c.id)).map((c) => ({ ...c, row: clampRowOf(c.row, max) }));
  const rows = new Map<string, number>();
  for (const c of moving) {
    const r = nearestFreeRow(placed, { ...c, row: clampRowOf(c.row, max) }, prefer, max);
    rows.set(c.id, r);
    placed.push({ ...c, row: r });
  }
  if (moving.every((c) => c.row === rows.get(c.id))) return doc;
  return withTrack(doc, kind, (t) => ({ ...t, clips: (t.clips as RowItem[]).map((c) => (rows.has(c.id) && rows.get(c.id) !== c.row ? { ...c, row: rows.get(c.id)! } : c)) }) as typeof t);
}

export function resolveImageRows(doc: ProjectDoc, ids: string[], prefer: 'up' | 'down' = 'up'): ProjectDoc {
  return resolveRows(doc, 'image', ids, prefer);
}

/** Give rows to items of an older project (all on one row): overlapping ones are stacked, later ones on top. */
export function assignImageRows<T extends RowItem>(clips: T[], max = MAX_IMAGE_ROWS): T[] {
  const placed: T[] = [];
  for (const c of clips.slice().sort((a, b) => a.start - b.start)) {
    let r = 0;
    while (r < max - 1 && !rowFree(placed, r, c)) r++;
    placed.push({ ...c, row: r });
  }
  const byId = new Map(placed.map((c) => [c.id, c]));
  return clips.map((c) => byId.get(c.id)!);
}

/** Move items in time (dt, s) and across rows (dRow); collisions go to free rows. */
export function moveRowItems(doc: ProjectDoc, kind: RowKind, ids: string[], dt: number, dRow: number): ProjectDoc {
  let d = dt ? moveItems(doc, kind, ids, dt) : doc;
  if (dRow) {
    const set = new Set(ids);
    const sel = (items(d, kind) as RowItem[]).filter((c) => set.has(c.id));
    if (!sel.length) return d;
    const lo = Math.min(...sel.map((c) => c.row));
    const hi = Math.max(...sel.map((c) => c.row));
    const dr = Math.max(-lo, Math.min(maxRows(kind) - 1 - hi, Math.round(dRow)));
    if (dr) d = updateItems(d, kind, ids, ((c: RowItem) => ({ ...c, row: c.row + dr })) as never);
  }
  return resolveRows(d, kind, ids, dRow < 0 ? 'down' : 'up');
}

export function moveImages(doc: ProjectDoc, ids: string[], dt: number, dRow: number): ProjectDoc {
  return moveRowItems(doc, 'image', ids, dt, dRow);
}

/** "Đưa lên lớp trên" (+1) / "Đưa xuống lớp dưới" (-1). */
export function shiftImageRows(doc: ProjectDoc, ids: string[], delta: 1 | -1, kind: RowKind = 'image'): ProjectDoc {
  return moveRowItems(doc, kind, ids, 0, delta);
}

/** Free time range on the item's row around it (for edge trims that must not overlap a neighbour). */
export function rowTrimBounds(doc: ProjectDoc, kind: RowKind, id: string): { min: number; max: number } {
  const list = items(doc, kind) as RowItem[];
  const c = list.find((x) => x.id === id);
  if (!c) return { min: 0, max: Infinity };
  let min = 0;
  let max = Infinity;
  for (const o of list) {
    if (o.id === id || o.row !== c.row) continue;
    const oe = o.start + o.duration;
    if (oe <= c.start + ROW_EPS) min = Math.max(min, oe);
    if (o.start >= c.start + c.duration - ROW_EPS) max = Math.min(max, o.start);
  }
  return { min, max };
}

export function imageTrimBounds(doc: ProjectDoc, id: string): { min: number; max: number } {
  return rowTrimBounds(doc, 'image', id);
}

// ---------- graphics (2.4 B) ----------

/** Add a graphic; if its row is busy at that time it goes to the nearest free row. */
export function addGraphicClip(doc: ProjectDoc, clip: GraphicClip): ProjectDoc {
  const d = withTrack(doc, 'graphic', (t) => ({ ...t, clips: sortByStart([...t.clips, clip]) }));
  return resolveRows(d, 'graphic', [clip.id]);
}

/** Graphics shown at time t, bottom layer first. */
export function graphicsAt(doc: ProjectDoc, t: number): GraphicClip[] {
  return imagesInDrawOrder(items(doc, 'graphic').filter((c) => c.start <= t && t < c.start + c.duration));
}

// ---------- subtitles ----------

export function setCues(doc: ProjectDoc, cues: Array<Omit<SubtitleCue, 'id'> & { id?: string }>): ProjectDoc {
  return withTrack(doc, 'subtitle', (t) => ({
    ...t,
    clips: sortByStart(cues.map((c) => ({ id: c.id ?? uid('s'), start: c.start, end: Math.max(c.start + 0.1, c.end), text: c.text, ...(c.emph?.length ? { emph: c.emph } : {}) }))),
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
  d = withTrack(d, 'overlay', (t) => ({ ...t, clips: t.clips.filter((c) => c.assetId !== id) }));
  return d;
}

// ---------- overlays (2.4, "Video phủ") ----------

/** Give the given overlays free rows (no two overlays of a row at the same time). */
export function withOverlayRows(doc: ProjectDoc, ids: string[], prefer: 'up' | 'down' = 'up'): ProjectDoc {
  const list = items(doc, 'overlay');
  const next = resolveOverlayRows(list, ids, prefer);
  return next === list ? doc : withTrack(doc, 'overlay', (t) => ({ ...t, clips: next }));
}

export function addOverlayClip(doc: ProjectDoc, clip: OverlayClip): ProjectDoc {
  const d = withTrack(doc, 'overlay', (t) => ({ ...t, clips: sortByStart([...t.clips, clip]) }));
  return withOverlayRows(d, [clip.id]);
}

/** Move overlays in time (dt, s) and across rows (dRow); collisions go to free rows. */
export function moveOverlays(doc: ProjectDoc, ids: string[], dt: number, dRow: number): ProjectDoc {
  let d = dt ? moveItems(doc, 'overlay', ids, dt) : doc;
  if (dRow) {
    const set = new Set(ids);
    const sel = items(d, 'overlay').filter((c) => set.has(c.id));
    if (!sel.length) return d;
    const lo = Math.min(...sel.map((c) => c.row));
    const hi = Math.max(...sel.map((c) => c.row));
    const dr = Math.max(-lo, Math.min(MAX_OVERLAY_ROWS - 1 - hi, Math.round(dRow)));
    if (dr) d = updateItems(d, 'overlay', ids, (c: OverlayClip) => ({ ...c, row: c.row + dr }));
  }
  return withOverlayRows(d, ids, dRow < 0 ? 'down' : 'up');
}
