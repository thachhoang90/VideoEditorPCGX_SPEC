// 2.4 E (việc 0): locked lanes. A locked lane keeps its items exactly where
// they are: they cannot be selected, dragged, trimmed, split or deleted by
// hand, and nothing can be dropped on the lane. The flag lives on the track
// (`locked: true`, schema v9) so it is saved with the project.
import type { ProjectDoc } from './types';
import { LANE_KINDS, type LaneKind, type SelMap } from './groups';

/** Track kind that stores the lock of a lane ("Khung" follows "Video"). */
export function lockTrackKind(lane: LaneKind | 'kf'): LaneKind {
  return lane === 'kf' ? 'video' : lane;
}

export function lockedKinds(doc: ProjectDoc): Set<LaneKind> {
  const out = new Set<LaneKind>();
  for (const t of doc.tracks) if (t.locked && (LANE_KINDS as string[]).includes(t.kind)) out.add(t.kind as LaneKind);
  return out;
}

export function isLaneLocked(doc: ProjectDoc, lane: LaneKind | 'kf'): boolean {
  const kind = lockTrackKind(lane);
  return !!doc.tracks.find((t) => t.kind === kind)?.locked;
}

export function setLaneLock(doc: ProjectDoc, lane: LaneKind | 'kf', locked: boolean): ProjectDoc {
  const kind = lockTrackKind(lane);
  return {
    ...doc,
    tracks: doc.tracks.map((t) => {
      if (t.kind !== kind) return t;
      if (locked) return { ...t, locked: true };
      const { locked: _drop, ...rest } = t;
      return rest as typeof t;
    }),
  };
}

/** The same selection without the items of locked lanes. */
export function withoutLocked(doc: ProjectDoc, m: SelMap): SelMap {
  const lk = lockedKinds(doc);
  if (!lk.size) return m;
  const out: SelMap = {};
  for (const k of LANE_KINDS) if (!lk.has(k) && m[k]?.length) out[k] = m[k];
  return out;
}

export const LANE_LOCK_LABEL: Record<LaneKind, string> = {
  video: 'Video',
  audio: 'Âm thanh gốc',
  music: 'Âm thanh thêm',
  sfx: 'Tiếng hiệu ứng',
  overlay: 'Video phủ',
  image: 'Ảnh',
  graphic: 'Đồ họa',
  subtitle: 'Phụ đề',
};
