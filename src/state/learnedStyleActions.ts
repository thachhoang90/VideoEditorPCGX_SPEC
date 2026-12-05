// 2.4 E (việc 0): the learnt style chosen for the tabs "AI short video" and
// "AI edit Video". It is kept in the project (doc.learnedStyle); the parts
// ticked there are applied by themselves right after "Tối ưu video có thoại
// bằng AI" and "Chuyển Short bằng AI", inside the same undo step.
import type { StyleFormula } from '../core/styleMath';
import { applyLearnedStyle, autoApplyOptions, makeLearnedStyle, STYLE_AUTO_LABEL } from '../core/styleApply';
import { mainClips } from '../core/timeline';
import type { ProjectDoc, StyleAutoOptions, TranscriptWord } from '../core/types';
import { toast, useEditor } from './store';

function libraryOf(d: ProjectDoc) {
  return { images: d.assets.filter((a) => a.kind === 'image'), audios: d.assets.filter((a) => a.kind === 'audio') };
}

/** Use this formula for the AI tabs (parts ticked by what the reference uses). */
export function setLearnedStyle(f: StyleFormula): void {
  const st = useEditor.getState();
  if (st.doc.learnedStyle?.formula === f) return;
  st.commit(`Chọn phong cách "${f.name}"`, (d) => ({ ...d, learnedStyle: makeLearnedStyle(f, libraryOf(d)) }));
}

export function clearLearnedStyle(): void {
  const st = useEditor.getState();
  if (!st.doc.learnedStyle) return;
  st.commit('Bỏ phong cách đã học', (d) => {
    const { learnedStyle: _drop, ...rest } = d;
    return rest as ProjectDoc;
  });
}

export function setStyleAuto(key: keyof StyleAutoOptions, on: boolean): void {
  const st = useEditor.getState();
  if (!st.doc.learnedStyle) return;
  st.commit(`${on ? 'Tích' : 'Bỏ tích'} "${STYLE_AUTO_LABEL[key]}"`, (d) => (d.learnedStyle ? { ...d, learnedStyle: { ...d.learnedStyle, auto: { ...d.learnedStyle.auto, [key]: on } } } : d));
}

/** Parts that would be applied now (ticked and possible with this project's library). */
export function pendingStyleParts(d: ProjectDoc): string[] {
  if (!d.learnedStyle) return [];
  const o = autoApplyOptions(d.learnedStyle, libraryOf(d));
  return (Object.keys(STYLE_AUTO_LABEL) as Array<keyof StyleAutoOptions>).filter((k) => o[k]).map((k) => STYLE_AUTO_LABEL[k]);
}

let lastReport: { name: string; report: string[] } | null = null;

/**
 * For the commits of the AI buttons: the doc with the learnt style applied
 * (nothing happens without a style or ticked parts). Call announceLearnedStyle()
 * after the commit to tell the user what was added.
 */
export function withLearnedStyle(d: ProjectDoc, words: TranscriptWord[] | null): ProjectDoc {
  const r = applyLearnedStyle(d, words);
  lastReport = r.applied ? { name: d.learnedStyle!.formula.name, report: r.report } : null;
  return r.doc;
}

export function announceLearnedStyle(): string[] {
  const r = lastReport;
  lastReport = null;
  if (!r) return [];
  toast('success', `Đã áp dụng phong cách "${r.name}": ${r.report.join(' ')}`, undefined, 9000);
  return r.report;
}

/** Button "Áp dụng ngay vào video đang dựng" (one undo step). */
export function applyLearnedStyleNow(): string[] {
  const st = useEditor.getState();
  const ls = st.doc.learnedStyle;
  if (!ls) return [];
  if (!st.doc.source || !mainClips(st.doc).length) {
    toast('error', 'Nạp video và có ít nhất một đoạn trên timeline trước khi áp dụng phong cách.');
    return [];
  }
  if (!pendingStyleParts(st.doc).length) {
    toast('info', 'Chưa tích mục nào áp dụng được.');
    return [];
  }
  st.commit(`Áp dụng phong cách "${ls.formula.name}"`, (d) => withLearnedStyle(d, st.transcript?.words ?? null));
  return announceLearnedStyle();
}

/** "Mở công thức đã lưu…" in the tabs: read a .style.json and use it. */
export async function openStyleFileForProject(file: File): Promise<boolean> {
  try {
    const j = JSON.parse(await file.text());
    if (j?.kind !== 'style-formula' || !j.pacing) throw new Error('File không phải công thức phong cách (.style.json).');
    setLearnedStyle(j as StyleFormula);
    toast('success', `Đã chọn phong cách "${(j as StyleFormula).name}". Tích các mục muốn áp dụng bên dưới.`);
    return true;
  } catch (e) {
    toast('error', (e as Error).message);
    return false;
  }
}
