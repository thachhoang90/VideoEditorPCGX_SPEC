// Runs the analysis worker for the current source and merges results into
// the store progressively. Results are cached per file in IndexedDB.
import type { AnalysisCache, ThumbStrip } from '../core/types';
import type { AnalysisJob, AnalysisOut, AnalysisStats } from '../media/analysisTypes';
import { startTask, toast, useEditor, type TaskHandle } from './store';
import { saveAnalysisCache } from './actions';
import { formatDuration } from '../core/format';

export const ANALYSIS_VERSION = 1;

let worker: Worker | null = null;
let task: TaskHandle | null = null;
let thumbsDraft: ThumbStrip | null = null;
export let lastAnalysisStats: (AnalysisStats & { elapsed: number }) | null = null;

export function isAnalysing(): boolean {
  return !!worker;
}

export function stopAnalysis(): void {
  worker?.terminate();
  worker = null;
  task?.done();
  task = null;
}

function patchAnalysis(patch: Partial<AnalysisCache>): void {
  useEditor.setState((s) => {
    const base: AnalysisCache = s.analysis && s.analysis.version === ANALYSIS_VERSION ? s.analysis : { version: ANALYSIS_VERSION, done: { audio: false, video: false } };
    return { analysis: { ...base, ...patch, done: { ...base.done, ...(patch.done ?? {}) } } };
  });
}

export function startAnalysis(): void {
  const { doc, sourceRef, analysis } = useEditor.getState();
  const src = doc.source;
  if (!src || !sourceRef) return;
  stopAnalysis();
  const valid = analysis && analysis.version === ANALYSIS_VERSION ? analysis : undefined;
  if (!valid) useEditor.setState({ analysis: { version: ANALYSIS_VERSION, done: { audio: false, video: false } } });
  const job: AnalysisJob = {
    source: sourceRef,
    duration: src.duration,
    width: src.width,
    height: src.height,
    fps: src.fps,
    hasAudio: src.hasAudio,
    skipAudio: !!valid?.done.audio,
    baseUrl: import.meta.env.BASE_URL,
  };
  thumbsDraft = null;
  const w = new Worker(new URL('../media/analysis.worker.ts', import.meta.url), { type: 'module', name: 'analysis' });
  worker = w;
  const t = startTask('Đang phân tích video…', () => {
    stopAnalysis();
    toast('info', 'Đã dừng phân tích. Bấm "Chuyển Short" vẫn dùng được phần đã phân tích; nạp lại video để phân tích tiếp.');
  });
  task = t;
  w.onmessage = (e: MessageEvent<AnalysisOut>) => {
    if (worker !== w) return;
    const m = e.data;
    switch (m.type) {
      case 'progress':
        t.update(m.value, m.stage);
        break;
      case 'audio':
        patchAnalysis({ audio: m.audio, done: { audio: true, video: false } });
        break;
      case 'thumbs': {
        if (!thumbsDraft || thumbsDraft.interval !== m.interval) {
          thumbsDraft = { interval: m.interval, width: m.width, height: m.height, images: new Array(m.count).fill('') };
        }
        const images = thumbsDraft.images.slice();
        for (const [i, url] of m.updates) if (i >= 0 && i < images.length) images[i] = url;
        thumbsDraft = { ...thumbsDraft, images };
        patchAnalysis({ thumbs: thumbsDraft });
        break;
      }
      case 'video':
        patchAnalysis({ scenes: m.scenes, reframe: m.reframe, done: { audio: true, video: true } });
        break;
      case 'warning':
        toast('warning', m.message);
        break;
      case 'done': {
        lastAnalysisStats = { ...m.stats, elapsed: m.elapsed };
        patchAnalysis({ elapsed: m.elapsed });
        const a = useEditor.getState().analysis;
        if (a) void saveAnalysisCache(a);
        stopAnalysis();
        const scenes = a?.scenes?.length ?? 0;
        toast('success', `Phân tích xong sau ${formatDuration(m.elapsed)}: ${scenes} cảnh, khung dọc đã bám theo chủ thể.`);
        useEditor.setState((s) => ({ revision: s.revision + 1 }));
        break;
      }
      case 'error':
        stopAnalysis();
        toast('error', `Phân tích thất bại: ${m.message}`);
        break;
    }
  };
  w.onerror = (e) => {
    if (worker !== w) return;
    stopAnalysis();
    toast('error', `Worker phân tích lỗi: ${e.message}`);
  };
  w.postMessage({ type: 'start', job });
}
