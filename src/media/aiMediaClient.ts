// Promise wrapper around aiMedia.worker with cancel support.
import type { AiMediaIn, AiMediaOut } from './aiMedia.worker';

export interface Job<T> {
  promise: Promise<T>;
  cancel: () => void;
}

function run<T>(msg: AiMediaIn, pick: (m: AiMediaOut) => T | undefined, onProgress?: (p: number) => void): Job<T> {
  const w = new Worker(new URL('./aiMedia.worker.ts', import.meta.url), { type: 'module', name: 'ai-media' });
  let reject!: (e: Error) => void;
  const promise = new Promise<T>((res, rej) => {
    reject = rej;
    w.onmessage = (e: MessageEvent<AiMediaOut>) => {
      const m = e.data;
      if (m.type === 'progress') onProgress?.(m.value);
      else if (m.type === 'error') {
        w.terminate();
        rej(new Error(m.message));
      } else {
        const v = pick(m);
        if (v !== undefined) {
          w.terminate();
          res(v);
        }
      }
    };
    w.onerror = (e) => {
      w.terminate();
      rej(new Error(e.message || 'Worker lỗi'));
    };
  });
  w.postMessage(msg);
  return {
    promise,
    cancel: () => {
      w.terminate();
      reject(new DOMException('Aborted', 'AbortError') as unknown as Error);
    },
  };
}

export function extractAudio(source: AiMediaIn['source'], onProgress?: (p: number) => void): Job<Blob> {
  return run({ type: 'audio', source }, (m) => (m.type === 'audio' ? new Blob([m.data], { type: m.mime }) : undefined), onProgress);
}

export function makeProxy(source: AiMediaIn['source'], onProgress?: (p: number) => void): Job<Blob> {
  return run({ type: 'proxy', source }, (m) => (m.type === 'proxy' ? new Blob([m.data], { type: m.mime }) : undefined), onProgress);
}

export function sceneThumbs(source: AiMediaIn['source'], times: number[], onProgress?: (p: number) => void): Job<string[]> {
  return run({ type: 'sceneThumbs', source, times }, (m) => (m.type === 'sceneThumbs' ? m.images : undefined), onProgress);
}

export function timelineAudio(source: AiMediaIn['source'], clips: import('../core/types').Clip[], onProgress?: (p: number) => void): Job<Blob> {
  return run({ type: 'timelineAudio', source, clips }, (m) => (m.type === 'timelineAudio' ? new Blob([m.data], { type: m.mime }) : undefined), onProgress);
}
