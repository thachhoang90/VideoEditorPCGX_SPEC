// 2.3.8 "Tóm tắt kịch bản cắt" and "Phụ đề sau cắt": open the outline / the
// SRT of the current edit in a window, let the user change it, and after a
// confirmation cut the video and the subtitles again to match.
import { create } from 'zustand';
import { buildCutScript, parseCutScript, planFromScript, ScriptError } from '../core/cutScript';
import { cuesToSrtText, parseSrtBlocks, planSrtEdit, SrtEditError } from '../core/srtEdit';
import { applyCuts, mergeCuts, smoothJumpCuts, timelineRangesToCuts, type CleanupCut } from '../core/speechCleanup';
import { mapWordsToTimeline, segmentOptionsFor, wordsToCues } from '../core/subtitles';
import { remapCues } from '../core/subtitleSync';
import { clipDuration, isImageClip, mainClips, timelineDuration, withMainClips } from '../core/timeline';
import { items, setCues, subtitleStyle } from '../core/tracks';
import type { CleanupLog, ProjectDoc } from '../core/types';
import { engine } from '../media/player';
import { cleanupOptions } from './cleanupActions';
import { toast, useEditor } from './store';

export type CutTextKind = 'script' | 'srt';

interface CutEditState {
  open: CutTextKind | null;
  /** Text generated from the project when the window opened. */
  original: string;
}

export const useCutEdit = create<CutEditState>(() => ({ open: null, original: '' }));

export function cutScriptText(): string {
  const st = useEditor.getState();
  const doc = st.doc;
  const names: Record<string, string> = {};
  for (const a of doc.assets) names[a.id] = a.name;
  return buildCutScript({
    name: doc.source?.name ?? doc.name,
    topic: doc.cleanupLog?.topic,
    sourceDuration: doc.source?.duration ?? timelineDuration(doc),
    clips: mainClips(doc),
    words: st.transcript?.words ?? [],
    log: doc.cleanupLog,
    imageNames: names,
  });
}

export function srtText(): string {
  return cuesToSrtText(items(useEditor.getState().doc, 'subtitle'));
}

export function openCutText(kind: CutTextKind): void {
  const st = useEditor.getState();
  if (!st.doc.source || !mainClips(st.doc).length) {
    toast('info', 'Timeline chưa có đoạn video nào.');
    return;
  }
  if (kind === 'srt' && !items(st.doc, 'subtitle').length) {
    toast('info', 'Dự án chưa có phụ đề. Chạy "Tối ưu video có thoại" (tạo phụ đề tự động) hoặc "Tạo phụ đề tự động AI" trước.');
    return;
  }
  engine.pause();
  useCutEdit.setState({ open: kind, original: kind === 'script' ? cutScriptText() : srtText() });
}

export function closeCutText(): void {
  useCutEdit.setState({ open: null, original: '' });
}

function newLog(d: ProjectDoc, extra: CleanupCut[], removedDelta: number, source: string, keptNow?: Array<[number, number]>): CleanupLog {
  const old = d.cleanupLog;
  const dur = d.source?.duration ?? Infinity;
  // cuts that were brought back ([GIỮ …], widened "Nguồn") leave the log
  const stillCut = (old?.cuts ?? []).filter((c) => !keptNow || !keptNow.some(([a, b]) => (c.start + c.end) / 2 >= a && (c.start + c.end) / 2 < b));
  const cuts = mergeCuts([...stillCut.map((c) => ({ ...c })), ...extra.map(({ clipId: _c, ...c }) => c)], dur);
  return { ...(old ?? { at: new Date().toISOString(), source }), at: new Date().toISOString(), cuts, removed: Math.round(((old?.removed ?? 0) + removedDelta) * 1000) / 1000 };
}

/** Apply an edited cut outline. */
export function applyCutScript(text: string): 'applied' | 'unchanged' | 'error' {
  const st = useEditor.getState();
  const doc = st.doc;
  if (text.trim() === useCutEdit.getState().original.trim()) return 'unchanged';
  let parsed;
  try {
    parsed = parseCutScript(text);
  } catch (e) {
    toast('error', e instanceof ScriptError ? e.message : `Không đọc được kịch bản: ${(e as Error).message}`);
    return 'error';
  }
  if (!parsed.some((i) => i.kind === 'keep')) {
    toast('error', 'Kịch bản không còn đoạn [ĐOẠN …] nào được giữ.');
    return 'error';
  }
  const words = st.transcript?.words ?? [];
  const plan = planFromScript(parsed, mainClips(doc), words, doc.source?.duration ?? timelineDuration(doc));
  if (!plan.clips.some((c) => !isImageClip(c))) {
    toast('error', 'Sau khi sửa không còn đoạn video nào.');
    return 'error';
  }
  const o = cleanupOptions(doc);
  const before = timelineDuration(doc);
  let after = 0;
  st.commit('Áp dụng kịch bản cắt đã sửa', (d) => {
    let nd = withMainClips(d, plan.clips);
    nd = withMainClips(nd, smoothJumpCuts(mainClips(nd), o.smooth, o.smoothDur));
    const tw = mapWordsToTimeline(
      plan.words.filter((w) => w.text.trim()),
      mainClips(nd),
    );
    if (tw.length || items(d, 'subtitle').length) nd = setCues(nd, wordsToCues(tw, segmentOptionsFor(subtitleStyle(d))));
    after = mainClips(nd).reduce((n, c) => n + clipDuration(c), 0);
    const manual: CleanupCut[] = plan.removedRanges.map((r) => {
      const wc = plan.wordCuts.find((w) => w.start < r.end && w.end > r.start);
      return { start: r.start, end: r.end, reason: 'manual', text: wc?.text, by: 'user' };
    });
    const keptNow = mainClips(nd)
      .filter((c) => !isImageClip(c))
      .map((c) => [c.sourceStart, c.sourceEnd] as [number, number]);
    return { ...nd, cleanupLog: newLog(d, manual, before - after, 'Kịch bản cắt sửa tay', keptNow) };
  });
  if (plan.words !== words && st.transcript && plan.words.some((w, i) => w !== words[i])) {
    useEditor.setState((s) => (s.transcript ? { transcript: { ...s.transcript, words: plan.words }, revision: s.revision + 1 } : {}));
  }
  engine.seek(0);
  const delta = before - after;
  toast('success', `Đã cắt lại video theo kịch bản: ${delta >= 0 ? 'bớt' : 'thêm'} ${Math.abs(delta).toFixed(1).replace('.', ',')} giây, phụ đề đã tạo lại. Có thể Hoàn tác (Ctrl+Z).`, undefined, 7000);
  return 'applied';
}

/** Apply edited subtitles (SRT text). */
export function applySrtText(text: string): 'applied' | 'unchanged' | 'error' {
  const st = useEditor.getState();
  const doc = st.doc;
  let blocks;
  try {
    blocks = parseSrtBlocks(text);
  } catch (e) {
    toast('error', e instanceof SrtEditError ? e.message : `Không đọc được phụ đề: ${(e as Error).message}`);
    return 'error';
  }
  const words = st.transcript ? mapWordsToTimeline(st.transcript.words, mainClips(doc)) : null;
  const plan = planSrtEdit(items(doc, 'subtitle'), blocks, words);
  if (!plan.changed) return 'unchanged';
  const o = cleanupOptions(doc);
  let removed = 0;
  st.commit('Áp dụng phụ đề đã sửa', (d) => {
    let nd = setCues(d, plan.cues);
    if (!plan.cutRanges.length) return nd;
    const oldClips = mainClips(nd);
    const cuts = timelineRangesToCuts(oldClips, plan.cutRanges);
    const r = applyCuts(nd, cuts);
    removed = r.removed;
    nd = withMainClips(r.doc, smoothJumpCuts(mainClips(r.doc), o.smooth, o.smoothDur));
    nd = setCues(nd, remapCues(plan.cues, oldClips, mainClips(nd)));
    return d.cleanupLog ? { ...nd, cleanupLog: newLog(d, cuts, r.removed, 'Phụ đề sửa tay') } : nd;
  });
  const s = plan.stats;
  const parts = [
    s.deleted ? `xóa ${s.deleted} khối (cắt lời tương ứng)` : '',
    s.wordCuts ? `cắt ${s.wordCuts} chỗ có từ bị xóa` : '',
    s.edited ? `sửa chữ ${s.edited} khối` : '',
    s.retimed ? `đổi thời gian ${s.retimed} khối` : '',
    s.added ? `thêm ${s.added} khối` : '',
  ].filter(Boolean);
  toast('success', `Đã áp dụng phụ đề: ${parts.join(', ')}${removed ? `; video bớt ${removed.toFixed(1).replace('.', ',')} giây` : ''}. Có thể Hoàn tác (Ctrl+Z).`, undefined, 7000);
  return 'applied';
}
