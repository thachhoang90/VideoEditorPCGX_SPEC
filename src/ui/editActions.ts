// Timeline edit commands shared by toolbar buttons and keyboard shortcuts.
// They act on the current selection (one or many items, any lane).
import { deleteClips, duplicateClips, locate, mainClips, splitAt } from '../core/timeline';
import { duplicateItems, itemEnd, items, removeItems, updateItems, withTrack, type FreeKind } from '../core/tracks';
import { uid } from '../core/timeline';
import type { AudioClip, GraphicClip, ImageClip, OverlayClip, ProjectDoc, SfxClip, SubtitleCue } from '../core/types';
import { splitGraphicClip } from '../graphics/model';
import { splitOverlayClip } from '../core/overlay';
import { useEditor, toast, select, selectionMap, selectMap, type SelKind } from '../state/store';
import { deleteSelection, groupSelection, selCount, ungroupSelection } from '../core/groups';
import { setMagnetic, isMagnetic } from '../core/timeline';
import { usePlayback } from '../state/playback';
import { isLaneLocked, LANE_LOCK_LABEL, setLaneLock } from '../core/locks';

const KIND_LABEL: Record<SelKind, string> = { video: 'đoạn', audio: 'đoạn âm thanh', music: 'đoạn âm thanh thêm', image: 'ảnh', subtitle: 'phụ đề', overlay: 'video phủ', graphic: 'đồ họa', sfx: 'tiếng hiệu ứng' };

export function splitAtPlayhead(): void {
  const st = useEditor.getState();
  const t = usePlayback.getState().time;
  const sel = st.selection;
  // Free items (music / image / subtitle) under the playhead that are selected.
  if (sel && (sel.kind === 'music' || sel.kind === 'image' || sel.kind === 'subtitle' || sel.kind === 'overlay' || sel.kind === 'graphic' || sel.kind === 'sfx')) {
    const list = items(st.doc, sel.kind) as Array<AudioClip | ImageClip | SubtitleCue | OverlayClip | GraphicClip | SfxClip>;
    const hit = list.filter((c) => sel.ids.includes(c.id) && c.start + 0.1 < t && itemEnd(c) - 0.1 > t);
    if (hit.length) {
      st.commit(`Tách ${KIND_LABEL[sel.kind]}`, (d) => {
        const next = splitFree(d, sel.kind as FreeKind, hit.map((h) => h.id), t);
        return sel.kind === 'graphic' ? exitSoundsToSecondHalf(d, next) : next;
      });
      return;
    }
  }
  if (isLaneLocked(st.doc, 'video')) {
    toast('info', 'Làn Video đang khóa: bấm biểu tượng ổ khóa ở đầu làn để mở rồi tách.');
    return;
  }
  const { doc: next, newId } = splitAt(st.doc, t);
  if (next === st.doc) {
    toast('info', 'Kim phát đang ở mép đoạn, không có gì để tách.');
    return;
  }
  st.commit('Tách đoạn', () => next);
  if (newId) select('video', [newId]);
}

/**
 * 2.4 D: a split graphic exits with its second half (the first keeps the id
 * and no longer exits), so the exit sounds of the graphic follow the second half.
 */
function exitSoundsToSecondHalf(prev: ProjectDoc, next: ProjectDoc): ProjectDoc {
  const before = new Map(items(prev, 'graphic').map((g) => [g.id, g]));
  const second = new Map<string, string>();
  for (const g of items(next, 'graphic')) {
    const old = before.get(g.id);
    if (!old || Math.abs(g.start + g.duration - (old.start + old.duration)) < 1e-9) continue;
    const tail = items(next, 'graphic').find((x) => !before.has(x.id) && x.templateId === g.templateId && Math.abs(x.start - (g.start + g.duration)) < 1e-6);
    if (tail) second.set(g.id, tail.id);
  }
  if (!second.size) return next;
  return updateItems(next, 'sfx', items(next, 'sfx').filter((s) => s.at === 'out' && s.graphicId && second.has(s.graphicId)).map((s) => s.id), (s: SfxClip) => ({ ...s, graphicId: second.get(s.graphicId!) }));
}

function splitFree(d: ProjectDoc, kind: FreeKind, ids: string[], t: number) {
  return withTrack(d, kind, (tr) => {
    const out: Array<AudioClip | ImageClip | SubtitleCue | OverlayClip | GraphicClip | SfxClip> = [];
    for (const c of tr.clips as Array<AudioClip | ImageClip | SubtitleCue | OverlayClip | GraphicClip | SfxClip>) {
      if (!ids.includes(c.id)) {
        out.push(c);
        continue;
      }
      if (kind === 'music') {
        const a = c as AudioClip;
        const cut = a.sourceStart + (t - a.start) * a.speed;
        out.push({ ...a, sourceEnd: cut, fadeOut: 0 }, { ...a, id: uid('m'), start: t, sourceStart: cut, fadeIn: 0 });
      } else if (kind === 'overlay') {
        out.push(...splitOverlayClip(c as OverlayClip, t));
      } else if (kind === 'graphic') {
        out.push(...splitGraphicClip(c as GraphicClip, t));
      } else if (kind === 'sfx') {
        // the second half no longer follows the graphic
        const x = c as SfxClip;
        const { graphicId: _g, at: _a, ...rest } = x;
        out.push({ ...x, duration: t - x.start }, { ...rest, id: uid('x'), start: t, offset: x.offset + (t - x.start), duration: x.start + x.duration - t });
      } else if (kind === 'image') {
        const im = c as ImageClip;
        out.push({ ...im, duration: t - im.start }, { ...im, id: uid('i'), start: t, duration: im.start + im.duration - t });
      } else {
        const q = c as SubtitleCue;
        out.push({ ...q, end: t }, { ...q, id: uid('s'), start: t });
      }
    }
    return { ...tr, clips: out.sort((x, y) => x.start - y.start) } as typeof tr;
  });
}

export function deleteSelected(): void {
  const st = useEditor.getState();
  let sel = st.selection;
  if (!sel) {
    if (isLaneLocked(st.doc, 'video')) {
      toast('info', 'Làn Video đang khóa: bấm biểu tượng ổ khóa ở đầu làn để mở rồi xóa.');
      return;
    }
    const loc = locate(st.doc, usePlayback.getState().time);
    if (loc) sel = { kind: 'video', ids: [loc.clip.id] };
  }
  if (!sel || !sel.ids.length) {
    toast('info', 'Chưa chọn đoạn nào để xóa.');
    return;
  }
  const n = sel.ids.length;
  const ids = sel.ids;
  const all = selectionMap(sel);
  if (Object.keys(all).length > 1) {
    // several lanes (or a group): everything goes in one step
    st.commit(`Xóa ${selCount(all)} mục`, (d) => deleteSelection(d, all));
    useEditor.setState({ selection: null });
    if (all.audio?.length && !all.video?.length) toast('info', 'Âm thanh gốc gắn với hình nên được tắt tiếng thay vì xóa.');
    return;
  }
  switch (sel.kind) {
    case 'video':
      st.commit(n > 1 ? `Xóa ${n} đoạn` : 'Xóa đoạn', (d) => deleteClips(d, ids));
      break;
    case 'audio':
      // Original audio cannot be removed separately: mute those clips instead.
      st.commit(n > 1 ? `Tắt tiếng ${n} đoạn` : 'Tắt tiếng đoạn', (d) => ({
        ...d,
        tracks: d.tracks.map((t) => (t.kind === 'video' ? { ...t, clips: t.clips.map((c) => (ids.includes(c.id) ? { ...c, volume: 0 } : c)) } : t)),
      }));
      toast('info', 'Âm thanh gốc gắn với hình nên được tắt tiếng thay vì xóa.');
      return;
    default:
      st.commit(`Xóa ${n} ${KIND_LABEL[sel.kind]}`, (d) => removeItems(d, sel!.kind as FreeKind, ids));
  }
  useEditor.setState({ selection: null });
}

export function duplicateSelected(): void {
  const st = useEditor.getState();
  const sel = st.selection;
  if (!sel || !sel.ids.length || sel.kind === 'audio') {
    toast('info', 'Chọn một hoặc nhiều đoạn để nhân bản.');
    return;
  }
  if (sel.kind === 'video') {
    const r = duplicateClips(st.doc, sel.ids);
    if (r.newIds.length) {
      st.commit(r.newIds.length > 1 ? `Nhân bản ${r.newIds.length} đoạn` : 'Nhân bản đoạn', () => r.doc);
      select('video', r.newIds);
    }
    return;
  }
  const r = duplicateItems(st.doc, sel.kind, sel.ids);
  if (r.newIds.length) {
    st.commit(`Nhân bản ${KIND_LABEL[sel.kind]}`, () => r.doc);
    select(sel.kind, r.newIds);
  }
}

/** Ctrl+A: everything in the lane of the current selection (video by default). */
export function selectAll(): void {
  const st = useEditor.getState();
  const kind = st.selection?.kind ?? 'video';
  const ids = kind === 'video' || kind === 'audio' ? mainClips(st.doc).map((c) => c.id) : (items(st.doc, kind) as Array<{ id: string }>).map((c) => c.id);
  select(kind, ids);
}

/** Shift selected free items or nudge their volume etc. — helper for panels. */
export function updateSelectedFree<K extends FreeKind>(kind: K, label: string, patch: Parameters<typeof updateItems<K>>[3]): void {
  const st = useEditor.getState();
  const sel = st.selection;
  if (!sel || sel.kind !== kind) return;
  st.commit(label, (d) => updateItems(d, kind, sel.ids, patch));
}

/** Ctrl+G: group the selected items (any lanes) so they move and get deleted together. */
export function groupSelected(): void {
  const st = useEditor.getState();
  const all = selectionMap(st.selection);
  if (selCount(all) < 2) {
    toast('info', 'Chọn ít nhất 2 mục để nhóm (Ctrl+click để chọn trên nhiều làn: video, ảnh, âm thanh, phụ đề).');
    return;
  }
  const r = groupSelection(st.doc, all);
  if (!r.groupId) return;
  st.commit(`Nhóm ${selCount(all)} mục`, () => r.doc);
  selectMap(all, st.selection?.kind);
  toast('success', `Đã nhóm ${selCount(all)} mục. Bấm một mục để chọn cả nhóm; Ctrl+Shift+G để bỏ nhóm.`);
}

/** Ctrl+Shift+G: dissolve the groups of the selection. */
export function ungroupSelected(): void {
  const st = useEditor.getState();
  const all = selectionMap(st.selection);
  const next = ungroupSelection(st.doc, all);
  if (next === st.doc) {
    toast('info', 'Mục đang chọn không thuộc nhóm nào.');
    return;
  }
  st.commit('Bỏ nhóm', () => next);
  toast('success', 'Đã bỏ nhóm.');
}

/** "Hút dính": on = close every gap of the video lane and keep clips back to back. */
export function toggleMagnet(): void {
  const st = useEditor.getState();
  const on = !isMagnetic(st.doc);
  if (on && isLaneLocked(st.doc, 'video')) {
    toast('info', 'Làn Video đang khóa: bật hút dính sẽ dời các đoạn video, hãy mở khóa trước.');
    return;
  }
  st.commit(on ? 'Bật hút dính' : 'Tắt hút dính', (d) => setMagnetic(d, on));
  toast('info', on ? 'Hút dính bật: các đoạn video dồn liền nhau, xóa/cắt sẽ tự lấp khoảng trống.' : 'Hút dính tắt: kéo đoạn video tự do, có thể để khoảng trống.');
}

/** 2.4 E: lock / unlock a lane (the lock is saved with the project). */
export function toggleLaneLock(lane: SelKind): void {
  const st = useEditor.getState();
  const on = !isLaneLocked(st.doc, lane);
  st.commit(on ? `Khóa làn ${LANE_LOCK_LABEL[lane]}` : `Mở khóa làn ${LANE_LOCK_LABEL[lane]}`, (d) => setLaneLock(d, lane, on));
  if (on) {
    // what was selected in that lane stays where it is
    const m = selectionMap(useEditor.getState().selection);
    if (m[lane]?.length) {
      delete m[lane];
      selectMap(m, useEditor.getState().selection?.kind);
    }
  }
}
