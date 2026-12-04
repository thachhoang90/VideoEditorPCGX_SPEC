// Selections that span several lanes, and groups (Ctrl+G): items with the
// same groupId are selected, moved and deleted together.
import type { ProjectDoc } from './types';
import { clipEnd, deleteClips, isMagnetic, mainClips, moveClips, shiftClips, uid, updateClips } from './timeline';
import { items, moveItems, moveOverlays, moveRowItems, removeItems, withTrack, type FreeKind } from './tracks';
import { syncSubtitles } from './subtitleSync';

/** Lanes that can hold a selection. "audio" = original audio of video clips (ids = video clip ids). */
export type LaneKind = 'video' | 'audio' | 'music' | 'image' | 'subtitle' | 'overlay' | 'graphic' | 'sfx';
export type SelMap = Partial<Record<LaneKind, string[]>>;

export const LANE_KINDS: LaneKind[] = ['video', 'audio', 'overlay', 'music', 'sfx', 'image', 'graphic', 'subtitle'];
const FREE: FreeKind[] = ['music', 'sfx', 'image', 'graphic', 'subtitle', 'overlay'];

export function selCount(m: SelMap): number {
  return LANE_KINDS.reduce((n, k) => n + (m[k]?.length ?? 0), 0);
}

/** groupId of an item of a lane (audio lane = its video clip). */
export function itemGroup(doc: ProjectDoc, kind: LaneKind, id: string): string | undefined {
  if (kind === 'video' || kind === 'audio') return mainClips(doc).find((c) => c.id === id)?.groupId;
  return (items(doc, kind) as Array<{ id: string; groupId?: string }>).find((c) => c.id === id)?.groupId;
}

/** All members of a group, by lane (video clips listed under "video"). */
export function groupMembers(doc: ProjectDoc, groupId: string): SelMap {
  const out: SelMap = {};
  const v = mainClips(doc).filter((c) => c.groupId === groupId).map((c) => c.id);
  if (v.length) out.video = v;
  for (const k of FREE) {
    const ids = (items(doc, k) as Array<{ id: string; groupId?: string }>).filter((c) => c.groupId === groupId).map((c) => c.id);
    if (ids.length) out[k] = ids;
  }
  return out;
}

/** Expand a selection with the other members of every group it touches. */
export function expandGroups(doc: ProjectDoc, m: SelMap): SelMap {
  const groups = new Set<string>();
  for (const k of LANE_KINDS) for (const id of m[k] ?? []) {
    const g = itemGroup(doc, k, id);
    if (g) groups.add(g);
  }
  if (!groups.size) return m;
  const out: SelMap = {};
  for (const k of LANE_KINDS) if (m[k]?.length) out[k] = [...m[k]!];
  for (const g of groups) {
    const gm = groupMembers(doc, g);
    for (const k of LANE_KINDS) {
      if (!gm[k]) continue;
      // video members selected from the audio lane stay on the audio lane
      const lane: LaneKind = k === 'video' && out.audio?.length && !out.video?.length ? 'audio' : k;
      out[lane] = Array.from(new Set([...(out[lane] ?? []), ...gm[k]!]));
    }
  }
  return out;
}

/** Video clip ids touched by a selection (picture or original audio). */
function videoIds(m: SelMap): string[] {
  return Array.from(new Set([...(m.video ?? []), ...(m.audio ?? [])]));
}

/**
 * Move every selected item by dt seconds (and image rows by dRow). Video clips
 * move only when "Hút dính" is off; subtitles over moved clips follow their
 * speech, other selected subtitles move by dt.
 */
export function moveSelectionInTime(base: ProjectDoc, m: SelMap, dt: number, dRow = 0): ProjectDoc {
  let d = base;
  let eff = dt;
  const vids = m.video ?? [];
  const movesVideo = vids.length > 0 && !isMagnetic(base);
  if (movesVideo) {
    const first = mainClips(base).find((c) => vids.includes(c.id))!;
    d = shiftClips(d, vids, dt);
    eff = (mainClips(d).find((c) => c.id === first.id)?.start ?? first.start) - first.start;
    d = syncSubtitles(base, d);
  } else if (vids.length) {
    eff = 0; // magnetic track: clips keep their slot (use the order drag instead)
  }
  if (Math.abs(eff) < 1e-9 && !dRow) return d;
  for (const k of FREE) {
    const ids = m[k];
    if (!ids?.length) continue;
    if (k === 'subtitle' && movesVideo) continue;
    if (k === 'image' || k === 'graphic') d = moveRowItems(d, k, ids, eff, dRow);
    else if (k === 'sfx') d = moveRowItems(d, k, ids, eff, 0);
    else if (k === 'overlay') d = moveOverlays(d, ids, eff, 0);
    else if (eff) d = moveItems(d, k, ids, eff);
  }
  return d;
}

/** "Hút dính" on: reorder the selected clips; selected free items follow the first clip's move. */
export function reorderSelection(base: ProjectDoc, m: SelMap, toIndex: number): ProjectDoc {
  const vids = m.video ?? [];
  if (!vids.length) return base;
  const first = mainClips(base).find((c) => vids.includes(c.id))!;
  let d = moveClips(base, vids, toIndex);
  d = syncSubtitles(base, d);
  const eff = (mainClips(d).find((c) => c.id === first.id)?.start ?? first.start) - first.start;
  if (Math.abs(eff) < 1e-9) return d;
  for (const k of FREE) {
    const ids = m[k];
    if (!ids?.length || k === 'subtitle') continue;
    d = k === 'image' || k === 'graphic' || k === 'sfx' ? moveRowItems(d, k, ids, eff, 0) : k === 'overlay' ? moveOverlays(d, ids, eff, 0) : moveItems(d, k, ids, eff);
  }
  return d;
}

/** Delete everything selected. Original audio (audio lane) is muted instead: it belongs to its picture. */
export function deleteSelection(doc: ProjectDoc, m: SelMap): ProjectDoc {
  let d = doc;
  if (m.audio?.length) {
    const set = new Set(m.audio.filter((id) => !(m.video ?? []).includes(id)));
    if (set.size) d = updateClips(d, [...set], { volume: 0 });
  }
  if (m.video?.length) d = deleteClips(d, m.video);
  for (const k of FREE) if (m[k]?.length) d = removeItems(d, k, m[k]!);
  return d;
}

function setGroup(doc: ProjectDoc, m: SelMap, gid: (old: string | undefined) => string | undefined): ProjectDoc {
  const vset = new Set(videoIds(m));
  let d: ProjectDoc = vset.size ? { ...doc, tracks: doc.tracks.map((t) => (t.kind === 'video' ? { ...t, clips: t.clips.map((c) => (vset.has(c.id) ? { ...c, groupId: gid(c.groupId) } : c)) } : t)) } : doc;
  for (const k of FREE) {
    const set = new Set(m[k] ?? []);
    if (!set.size) continue;
    d = withTrack(d, k, (t) => ({ ...t, clips: (t.clips as Array<{ id: string; groupId?: string }>).map((c) => (set.has(c.id) ? { ...c, groupId: gid(c.groupId) } : c)) }) as typeof t);
  }
  return d;
}

/** Ctrl+G: put the selected items (any lanes) in one new group. Needs ≥ 2 items. */
export function groupSelection(doc: ProjectDoc, m: SelMap): { doc: ProjectDoc; groupId?: string } {
  const n = videoIds(m).length + FREE.reduce((a, k) => a + (m[k]?.length ?? 0), 0);
  if (n < 2) return { doc };
  const g = uid('g');
  return { doc: setGroup(doc, m, () => g), groupId: g };
}

/** Ctrl+Shift+G: dissolve every group the selection touches. */
export function ungroupSelection(doc: ProjectDoc, m: SelMap): ProjectDoc {
  const groups = new Set<string>();
  for (const k of LANE_KINDS) for (const id of m[k] ?? []) {
    const g = itemGroup(doc, k, id);
    if (g) groups.add(g);
  }
  if (!groups.size) return doc;
  let all: SelMap = {};
  for (const g of groups) {
    const gm = groupMembers(doc, g);
    for (const k of LANE_KINDS) if (gm[k]) all[k] = [...(all[k] ?? []), ...gm[k]!];
  }
  return setGroup(doc, all, () => undefined);
}

/** Time span of a selection (for snapping a group drag). */
export function selectionSpan(doc: ProjectDoc, m: SelMap): { start: number; end: number } | null {
  let a = Infinity;
  let b = -Infinity;
  for (const c of mainClips(doc)) if ((m.video ?? []).includes(c.id)) {
    a = Math.min(a, c.start);
    b = Math.max(b, clipEnd(c));
  }
  for (const k of FREE) {
    const set = new Set(m[k] ?? []);
    for (const it of items(doc, k) as Array<{ id: string; start: number; end?: number; duration?: number; sourceStart?: number; sourceEnd?: number; speed?: number }>) {
      if (!set.has(it.id)) continue;
      const end = it.end ?? (it.duration !== undefined ? it.start + it.duration : it.start + ((it.sourceEnd ?? 0) - (it.sourceStart ?? 0)) / (it.speed || 1));
      a = Math.min(a, it.start);
      b = Math.max(b, end);
    }
  }
  return a <= b ? { start: a, end: b } : null;
}
