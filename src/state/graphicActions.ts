// 2.4 B — actions of the "Đồ họa" lane: add a graphic from a template (and a
// preset), edit its parameters (one undo step per change, live while
// dragging), keep the project's list of imported fonts in step.
import type { GraphicClip, GraphicParamValue, ProjectDoc } from '../core/types';
import { addGraphicClip, items, subtitleStyle, updateItems } from '../core/tracks';
import { makeGraphicClip, templateById } from '../graphics/model';
import { markupFamilies } from '../graphics/runtime/richtext';
import { userFontRefs } from '../fonts/library';
import { select, toast, useEditor } from './store';
import { avoidFaceShift, subtitleBand } from '../graphics/faceAvoid';
import { faceProbe, facesInPreview } from '../media/faceProbe';
import { graphicBoxAt } from '../ui/GraphicsLayer';
import { usePlayback } from './playback';
import { withAutoSounds } from './soundActions';

/** Drag data of a template dragged from the library onto the timeline. */
export const GRAPHIC_DND_TYPE = 'application/x-pcgx-graphic';

/** Font families the project uses in graphics and subtitle presets. */
export function projectFamilies(doc: ProjectDoc): Set<string> {
  const out = new Set<string>();
  for (const c of items(doc, 'graphic')) {
    const def = templateById(c.templateId);
    for (const spec of def?.schema.params ?? []) {
      const v = c.params[spec.key];
      if (spec.type === 'font' && typeof v === 'string') out.add(v);
      if (spec.type === 'richtext' && typeof v === 'string') for (const f of markupFamilies(v)) out.add(f);
    }
  }
  const st = subtitleStyle(doc);
  if (st.font) out.add(st.font);
  if (st.emphFont) out.add(st.emphFont);
  return out;
}

/** doc.fonts = the imported fonts the project uses (name + hash). */
export function syncFontRefs(doc: ProjectDoc): ProjectDoc {
  const refs = userFontRefs(projectFamilies(doc));
  const same = (doc.fonts ?? []).length === refs.length && refs.every((r, i) => doc.fonts![i]?.hash === r.hash);
  if (same) return doc;
  const next = { ...doc };
  if (refs.length) next.fonts = refs;
  else delete next.fonts;
  return next;
}

/** Add a graphic at timeline time t (row: the lane row it was dropped on). */
export function addGraphicAt(templateId: string, presetId: string | undefined, t: number, row?: number): GraphicClip | null {
  const def = templateById(templateId);
  if (!def) {
    toast('error', `Không có mẫu đồ họa "${templateId}".`);
    return null;
  }
  const clip = makeGraphicClip(def, Math.max(0, t), presetId, row ?? 0);
  const preset = def.meta.presets?.find((p) => p.id === presetId);
  // 2.4 D: with "Tự gắn tiếng hiệu ứng" on, its sounds come in the same undo step
  useEditor.getState().commit(`Thêm đồ họa "${preset?.name ?? def.meta.name}"`, (d) => withAutoSounds(syncFontRefs(addGraphicClip(d, clip)), [clip.id]));
  select('graphic', [clip.id]);
  window.dispatchEvent(new CustomEvent('pcgx:edit-graphic', { detail: clip.id }));
  // 2.4 C: added at the playhead (the frame shown) → move it off a face
  if (Math.abs(usePlayback.getState().time - clip.start) < 0.5) void avoidFaces([clip.id], true);
  return clip;
}

/** Can "tránh mặt" move this graphic (has a vertical position, does not fill the frame)? */
export function canAvoidFaces(c: GraphicClip): boolean {
  const def = templateById(c.templateId);
  if (!def || def.meta.layout) return false;
  if (Number(c.params.bgBlur ?? 0) > 0 || Number(c.params.bgDim ?? 0) > 0) return false;
  return def.schema.params.some((p) => p.key === 'y' && p.group === 'Vị trí');
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * 2.4 C — "Tránh mặt": move the graphics up or down so they do not cover a
 * face of the frame shown in the preview. One undo step; `auto` = right
 * after adding (silent when nothing to do). Resolves to the number moved.
 */
export async function avoidFaces(ids: string[], auto = false): Promise<number> {
  const list = items(useEditor.getState().doc, 'graphic').filter((c) => ids.includes(c.id) && canAvoidFaces(c));
  if (!list.length) {
    if (!auto) toast('info', 'Mẫu này phủ cả khung hoặc không có vị trí dọc, không cần tránh mặt.');
    return 0;
  }
  const faces = await facesInPreview();
  if (!faces) {
    if (!auto)
      toast(
        'error',
        faceProbe.error === 'no-webgl'
          ? 'Máy này không chạy được nhận diện mặt: WebGL bị tắt hoặc thiếu trình điều khiển card đồ họa. Hãy kéo đồ họa ra khỏi mặt bằng tay.'
          : 'Không nhận diện được mặt trên khung đang xem (chưa có video hoặc không tải được mô hình).',
      );
    return 0;
  }
  if (!faces.length) {
    if (!auto) toast('info', 'Không thấy khuôn mặt nào ở khung đang xem.');
    return 0;
  }
  const doc = useEditor.getState().doc;
  const sub = subtitleStyle(doc);
  const hasSubs = items(doc, 'subtitle').length > 0;
  const band = hasSubs ? subtitleBand(sub.posY, sub.size, sub.maxLines ?? 2) : null;
  const moves: Record<string, number> = {};
  for (const c of list) {
    const t = c.start + Math.min(0.9, c.duration / 2);
    let box = await graphicBoxAt(c.id, t);
    if (!box && auto) {
      await sleep(250); // the new scene may not have reached the preview yet
      box = await graphicBoxAt(c.id, t);
    }
    if (!box) continue;
    const dy = avoidFaceShift(box, faces, band);
    if (dy == null) continue;
    moves[c.id] = Math.round((Number(c.params.y ?? 50) + dy * 100) * 2) / 2;
  }
  const n = Object.keys(moves).length;
  if (!n) {
    if (!auto) toast('info', 'Đồ họa không che mặt, giữ nguyên vị trí.');
    return 0;
  }
  useEditor.getState().commit('Dời đồ họa để không che mặt', (d) =>
    updateItems(d, 'graphic', Object.keys(moves), (c: GraphicClip) => ({ ...c, params: { ...c.params, y: moves[c.id] } })),
  );
  toast('info', `Đã dời ${n === 1 ? 'đồ họa' : `${n} đồ họa`} để không che mặt. Ctrl+Z để đặt lại.`);
  return n;
}

/** Change parameters of the selected graphics (live = during a slider drag). */
export function setGraphicParams(ids: string[], patch: Record<string, GraphicParamValue>, label: string, live = false): void {
  const fn = (d: ProjectDoc) => syncFontRefs(updateItems(d, 'graphic', ids, (c: GraphicClip) => ({ ...c, params: { ...c.params, ...patch } })));
  if (live) useEditor.getState().liveUpdate(fn);
  else useEditor.getState().commit(label, fn);
}

/**
 * Apply a preset of the template to the selected graphics. Position is kept;
 * text the user typed is kept too, while a sample text (the template default
 * or another preset's) is replaced by this preset's sample.
 */
export function applyGraphicPreset(ids: string[], presetId: string): void {
  const st = useEditor.getState();
  const list = items(st.doc, 'graphic').filter((c) => ids.includes(c.id));
  if (!list.length) return;
  const def = templateById(list[0].templateId);
  const preset = def?.meta.presets?.find((p) => p.id === presetId);
  if (!def || !preset) return;
  const samples = new Set<GraphicParamValue>([def.schema.params.find((p) => p.key === 'text')?.default ?? '', ...(def.meta.presets ?? []).map((p) => p.params.text ?? '')]);
  st.commit(`Áp kiểu "${preset.name}"`, (d) =>
    syncFontRefs(
      updateItems(d, 'graphic', ids, (c: GraphicClip) => {
        if (c.templateId !== def.id) return c;
        const keep: Record<string, GraphicParamValue> = {};
        for (const k of ['x', 'y', '_offset']) if (c.params[k] !== undefined) keep[k] = c.params[k];
        const text = c.params.text;
        if (typeof text === 'string' && text.trim() && !samples.has(text)) keep.text = text;
        return { ...c, params: { ...preset.params, ...keep } };
      }),
    ),
  );
}

/** Set the duration of graphics (from the properties panel). */
export function setGraphicTiming(id: string, patch: Partial<Pick<GraphicClip, 'start' | 'duration'>>): void {
  useEditor.getState().commit('Đổi thời gian đồ họa', (d) => updateItems(d, 'graphic', [id], (c: GraphicClip) => ({ ...c, ...patch })));
}
