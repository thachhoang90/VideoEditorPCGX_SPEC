// Run the analysis worker once on any video (not the project's source): used
// by "AI học phong cách" to measure a reference video.
import type { AudioAnalysis, ReframeResult, SceneInfo } from '../core/types';
import type { AnalysisJob, AnalysisOut } from './analysisTypes';
import type { StyleJob, StyleOut } from './style.worker';

export interface OnceResult {
  audio?: AudioAnalysis;
  scenes: SceneInfo[];
  reframe?: ReframeResult;
}

export function runAnalysisOnce(job: AnalysisJob, onProgress: (p: number, stage: string) => void): { promise: Promise<OnceResult>; cancel: () => void } {
  const w = new Worker(new URL('./analysis.worker.ts', import.meta.url), { type: 'module', name: 'analysis-once' });
  let reject: (e: unknown) => void = () => {};
  const out: OnceResult = { scenes: [] };
  const promise = new Promise<OnceResult>((resolve, rej) => {
    reject = rej;
    w.onmessage = (e: MessageEvent<AnalysisOut>) => {
      const m = e.data;
      if (m.type === 'progress') onProgress(m.value, m.stage);
      else if (m.type === 'audio') out.audio = m.audio;
      else if (m.type === 'video') {
        out.scenes = m.scenes;
        out.reframe = m.reframe;
      } else if (m.type === 'done') {
        w.terminate();
        resolve(out);
      } else if (m.type === 'error') {
        w.terminate();
        rej(new Error(m.message));
      }
    };
    w.onerror = (e) => {
      w.terminate();
      rej(new Error(e.message));
    };
  });
  w.postMessage({ type: 'start', job });
  return {
    promise,
    cancel: () => {
      w.terminate();
      reject(new DOMException('Aborted', 'AbortError'));
    },
  };
}

export function runStyleWorker(job: StyleJob, onProgress: (p: number, stage: string) => void): { promise: Promise<Extract<StyleOut, { type: 'done' }>>; cancel: () => void } {
  const w = new Worker(new URL('./style.worker.ts', import.meta.url), { type: 'module', name: 'style' });
  let reject: (e: unknown) => void = () => {};
  const promise = new Promise<Extract<StyleOut, { type: 'done' }>>((resolve, rej) => {
    reject = rej;
    w.onmessage = (e: MessageEvent<StyleOut>) => {
      const m = e.data;
      if (m.type === 'progress') onProgress(m.value, m.stage);
      else if (m.type === 'done') {
        w.terminate();
        resolve(m);
      } else if (m.type === 'error') {
        w.terminate();
        rej(new Error(m.message));
      }
    };
    w.onerror = (e) => {
      w.terminate();
      rej(new Error(e.message));
    };
  });
  w.postMessage({ type: 'start', job });
  return {
    promise,
    cancel: () => {
      w.terminate();
      reject(new DOMException('Aborted', 'AbortError'));
    },
  };
}
