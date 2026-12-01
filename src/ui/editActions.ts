// Timeline edit commands shared by toolbar buttons and keyboard shortcuts.
import { deleteClips, duplicateClip, locate, mainClips, splitAt } from '../core/timeline';
import { useEditor, toast } from '../state/store';
import { usePlayback } from '../state/playback';

export function splitAtPlayhead(): void {
  const st = useEditor.getState();
  const t = usePlayback.getState().time;
  const { doc: next, newId } = splitAt(st.doc, t);
  if (next === st.doc) {
    toast('info', 'Kim phát đang ở mép đoạn, không có gì để tách.');
    return;
  }
  st.commit('Tách đoạn', () => next);
  if (newId) useEditor.setState({ selectedClipId: newId });
}

export function deleteSelected(): void {
  const st = useEditor.getState();
  let id = st.selectedClipId;
  if (!id) {
    const loc = locate(st.doc, usePlayback.getState().time);
    id = loc?.clip.id ?? null;
  }
  if (!id || !mainClips(st.doc).some((c) => c.id === id)) {
    toast('info', 'Chưa chọn đoạn nào để xóa.');
    return;
  }
  st.commit('Xóa đoạn', (d) => deleteClips(d, [id!]));
  useEditor.setState({ selectedClipId: null });
}

export function duplicateSelected(): void {
  const st = useEditor.getState();
  const id = st.selectedClipId;
  if (!id) {
    toast('info', 'Chọn một đoạn để nhân bản.');
    return;
  }
  const { doc: next, newId } = duplicateClip(st.doc, id);
  if (next !== st.doc) {
    st.commit('Nhân bản đoạn', () => next);
    useEditor.setState({ selectedClipId: newId ?? null });
  }
}
