// 2.4 E — graphics plan actions: export the project's graphics as
// ".graphics.json", import one (checked and clamped, one undo step), and the
// shared "apply a plan" used by "AI đạo diễn đồ họa" (src/state/directorActions.ts).
import { electron } from '../platform/electron';
import { mainClips, timelineDuration } from '../core/timeline';
import { items, subtitleStyle } from '../core/tracks';
import { mapWordsToTimeline } from '../core/subtitles';
import { subtitleBand } from '../graphics/faceAvoid';
import type { ProjectDoc, TranscriptWord } from '../core/types';
import {
  applyPlan,
  facesOnTimeline,
  parseGraphicsPlan,
  planFileName,
  planFromDoc,
  planReportText,
  validatePlan,
  type FaceAt,
  type GraphicsPlan,
  type PlanApplyReport,
  type PlanDensity,
  type ValidatedPlan,
} from '../graphics/plan';
import { askChoice } from './choice';
import { currentSfxSet } from './soundActions';
import { syncFontRefs } from './graphicActions';
import { select, toast, useEditor } from './store';

/** Transcript words in timeline time (after cuts and speed changes), or null. */
export function timelineWordsNow(): TranscriptWord[] | null {
  const st = useEditor.getState();
  const w = st.transcript?.words;
  return w?.length ? mapWordsToTimeline(w, mainClips(st.doc)) : null;
}

/** Faces of the video analysis on the timeline (output frame), or [] when not analysed. */
export function facesNow(): FaceAt[] {
  const st = useEditor.getState();
  const r = st.analysis?.reframe;
  const src = st.doc.source;
  if (!r?.samples?.length || !src) return [];
  return facesOnTimeline(r.samples, mainClips(st.doc), { width: src.width, height: src.height }, st.doc.aspect, r.keyframes);
}

/** Vertical band of the subtitles (0..1) when the project has some. */
export function subtitleBandNow(): [number, number] | null {
  const doc = useEditor.getState().doc;
  if (!items(doc, 'subtitle').length) return null;
  const s = subtitleStyle(doc);
  return subtitleBand(s.posY, s.size, s.maxLines ?? 2);
}

/** Save a text file (desktop dialog, File System Access, or a download). */
async function saveText(name: string, text: string, desc: string): Promise<boolean> {
  const el = electron();
  if (el) {
    const p = await el.showSaveDialog({ defaultPath: name, filters: [{ name: desc, extensions: ['json'] }] });
    if (!p) return false;
    await el.writeTextFile(p, text);
    return true;
  }
  const w = window as unknown as { showSaveFilePicker?: (o: unknown) => Promise<FileSystemFileHandle> };
  if (typeof w.showSaveFilePicker === 'function') {
    const h = await w.showSaveFilePicker({ suggestedName: name, types: [{ description: desc, accept: { 'application/json': ['.json'] } }] });
    const wr = await h.createWritable();
    await wr.write(text);
    await wr.close();
    return true;
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
  return true;
}

/** "Xuất kế hoạch đồ họa": the graphics, their entrance sounds and the stressed words as .graphics.json. */
export async function exportGraphicsPlan(): Promise<boolean> {
  const { doc } = useEditor.getState();
  if (!items(doc, 'graphic').length) {
    toast('info', 'Chưa có đồ họa nào trên timeline để xuất.');
    return false;
  }
  const plan = planFromDoc(doc, { duration: timelineDuration(doc), name: doc.source?.name, words: timelineWordsNow() });
  const name = planFileName(doc.source?.name ?? doc.name);
  try {
    if (!(await saveText(name, JSON.stringify(plan, null, 2), 'Kế hoạch đồ họa'))) return false;
    toast('success', `Đã xuất ${plan.items.length} đồ họa ra "${name}".`);
    return true;
  } catch (e) {
    if ((e as DOMException)?.name !== 'AbortError') toast('error', `Không xuất được kế hoạch đồ họa: ${(e as Error).message}`);
    return false;
  }
}

export interface ApplyPlanResult {
  report: PlanApplyReport;
  checked: ValidatedPlan;
}

/**
 * Check a plan against the current timeline and put it on the project in ONE
 * undo step. `replace`: which graphics go first ("ai" = those of the
 * previous AI run, "all", "none").
 */
export function applyGraphicsPlan(
  plan: GraphicsPlan,
  o: { density: PlanDensity | null; markAi: boolean; replace: 'ai' | 'all' | 'none'; label: string; faces?: boolean; words?: TranscriptWord[] | null; pre?: (d: ProjectDoc) => ProjectDoc },
): ApplyPlanResult | null {
  const st = useEditor.getState();
  const doc = st.doc;
  const words = o.words !== undefined ? o.words : timelineWordsNow();
  const keep = items(doc, 'graphic').filter((c) => !(o.replace === 'all' || (o.replace === 'ai' && c.auto === 'ai')));
  const checked = validatePlan(plan, {
    duration: timelineDuration(doc),
    words,
    density: o.density,
    markAi: o.markAi,
    faces: o.faces === false ? undefined : facesNow(),
    subBand: subtitleBandNow(),
    keep,
  });
  if (!checked.graphics.length && !checked.emphasis.length) return { report: { added: 0, removed: 0, sounds: 0, emphasized: 0 }, checked };
  let report: PlanApplyReport = { added: 0, removed: 0, sounds: 0, emphasized: 0 };
  st.commit(o.label, (d0) => {
    const d = o.pre ? o.pre(d0) : d0;
    const r = applyPlan(d, checked, { replace: o.replace, sfxSet: currentSfxSet(d), words });
    report = r.report;
    return syncFontRefs(r.doc);
  });
  const added = items(useEditor.getState().doc, 'graphic').filter((c) => checked.graphics.some((g) => g.clip.id === c.id));
  if (added.length) select('graphic', added.map((c) => c.id));
  return { report, checked };
}

/** Problems of a checked plan as the detail of a toast. */
export function problemsDetail(v: ValidatedPlan): string | undefined {
  if (!v.problems.length) return undefined;
  return v.problems.slice(0, 12).join('\n') + (v.problems.length > 12 ? `\n… và ${v.problems.length - 12} mục khác.` : '');
}

/** "Nhập kế hoạch đồ họa": read a .graphics.json, check it, ask replace / add when the project has graphics. */
export async function importGraphicsPlan(file: File): Promise<boolean> {
  const st = useEditor.getState();
  if (!st.doc.source || !mainClips(st.doc).length) {
    toast('error', 'Nạp video và có ít nhất một đoạn trên timeline trước khi nhập kế hoạch đồ họa.');
    return false;
  }
  let text: string;
  try {
    text = await file.text();
  } catch (e) {
    toast('error', `Không đọc được file: ${(e as Error).message}`);
    return false;
  }
  const { plan, error } = parseGraphicsPlan(text);
  if (!plan) {
    toast('error', error ?? 'Không đọc được kế hoạch đồ họa.');
    return false;
  }
  if (!plan.items.length && !plan.emphasis?.length && !plan.zooms?.length) {
    toast('info', 'Kế hoạch đồ họa không có mục nào.');
    return false;
  }
  let replace: 'all' | 'none' = 'none';
  const have = items(st.doc, 'graphic').length;
  if (have) {
    const id = await askChoice({
      title: 'Nhập kế hoạch đồ họa',
      message: `Timeline đang có ${have} đồ họa. Thay toàn bộ bằng ${plan.items.length} đồ họa của file "${file.name}", hay thêm vào?`,
      options: [
        { id: 'replace', label: 'Thay toàn bộ', kind: 'danger' },
        { id: 'add', label: 'Thêm vào', kind: 'primary' },
        { id: 'cancel', label: 'Hủy' },
      ],
      cancelId: 'cancel',
      testId: 'plan-import-choice',
    });
    if (id === 'cancel') return false;
    replace = id === 'replace' ? 'all' : 'none';
  }
  const r = applyGraphicsPlan(plan, { density: null, markAi: false, replace, label: `Nhập kế hoạch đồ họa "${file.name}"`, faces: false });
  if (!r || (!r.report.added && !r.report.emphasized)) {
    toast('error', 'Không có đồ họa nào dùng được trong kế hoạch.', r ? problemsDetail(r.checked) : undefined, 15000);
    return false;
  }
  toast(r.checked.problems.length ? 'warning' : 'success', planReportText(r.report, r.checked), problemsDetail(r.checked), r.checked.problems.length ? 15000 : 6000);
  return true;
}
