// Runs media/energy.worker.ts (2.3.8). Falls back to the analysis cache (50/s)
// when the worker fails, and to null when nothing is available.
import type { EnergyEnvelope } from '../core/speechCleanup';
import { base64ToU8 } from '../core/bytes';
import type { AudioAnalysis } from '../core/types';
import type { EnergyJob, EnergyOut } from './energy.worker';
import type { SourceRef } from './source';

export function computeEnergy(source: SourceRef, duration: number, onProgress?: (p: number) => void): { promise: Promise<EnergyEnvelope>; cancel: () => void } {
  const w = new Worker(new URL('./energy.worker.ts', import.meta.url), { type: 'module', name: 'energy' });
  let reject: (e: unknown) => void = () => {};
  const promise = new Promise<EnergyEnvelope>((resolve, rej) => {
    reject = rej;
    w.onmessage = (e: MessageEvent<EnergyOut>) => {
      const m = e.data;
      if (m.type === 'progress') onProgress?.(m.value);
      else if (m.type === 'done') {
        w.terminate();
        resolve({ rate: m.rate, energy: m.energy });
      } else {
        w.terminate();
        rej(new Error(m.message));
      }
    };
    w.onerror = (e) => {
      w.terminate();
      rej(new Error(e.message));
    };
  });
  const job: EnergyJob = { source, duration, rate: 100 };
  w.postMessage({ type: 'start', job });
  return {
    promise,
    cancel: () => {
      w.terminate();
      reject(new DOMException('Aborted', 'AbortError'));
    },
  };
}

/** The level curve of the normal analysis (coarser, 50 values per second). */
export function energyFromAnalysis(a: AudioAnalysis | undefined): EnergyEnvelope | null {
  if (!a?.energy) return null;
  try {
    return { rate: a.rate, energy: base64ToU8(a.energy) };
  } catch {
    return null;
  }
}
