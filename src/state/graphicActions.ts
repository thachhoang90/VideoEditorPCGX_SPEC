// 2.4 B — actions of the "Đồ họa" lane: add a graphic from a template (and a
// preset), edit its parameters (one undo step per change, live while
// dragging), keep the project's list of imported fonts in step.
import type { GraphicClip, GraphicParamValue, ProjectDoc } from '../core/types';
import { addGraphicClip, items, subtitleStyle, updateItems } from '../core/tracks';
import { makeGraphicClip, templateById } from '../graphics/model';
import { markupFamilies } from '../graphics/runtime/richtext';
import { userFontRefs } from '../fonts/library';
import { select, toast, useEditor } from './store';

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
  useEditor.getState().commit(`Thêm đồ họa "${preset?.name ?? def.meta.name}"`, (d) => syncFontRefs(addGraphicClip(d, clip)));
  select('graphic', [clip.id]);
  window.dispatchEvent(new CustomEvent('pcgx:edit-graphic', { detail: clip.id }));
  return clip;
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
