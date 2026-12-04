// Main-thread side of the export: runs the worker, writes chunks to the sink,
// supports cancel, then reads the file back to verify duration and size.
import { ALL_FORMATS, BlobSource, Input, UrlSource } from 'mediabunny';
import type { ExportJob, ExportWorkerIn, ExportWorkerOut, GfxAnswer } from './exportTypes';
import type { OutputSink } from './outputSink';
import type { SourceRef } from './source';

export class ExportCancelled extends Error {
  constructor() {
    super('Đã hủy xuất video');
  }
}

export interface ExportResult {
  duration: number;
  frames: number;
  audioEncoder: string;
  /** 2.3.8: transitions drawn (morph = really warped, fallback = morph that had to cross-fade). */
  transitions?: { morph: number; dissolve: number; other: number; fallback: number };
  /** 2.4: "Video phủ" frames drawn (missing = frames whose picture was not available). */
  overlays?: { drawn: number; tilted: number; missing: number };
  /** 2.4 B: graphics frames drawn (empty = nothing visible), time the encoder waited for them. */
  graphics?: { frames: number; empty: number; reused?: number; waitMs: number };
  /** 2.4 C: frames drawn with a canvas layout. */
  layout?: { frames: number };
}

/** 2.4 B: graphics layer at timeline time t (desktop: offscreen window). */
export type GraphicsProvider = (t: number) => Promise<GfxAnswer>;

export interface RunningExport {
  promise: Promise<ExportResult>;
  cancel: () => void;
}

export function runExport(job: ExportJob, sink: OutputSink, onProgress: (p: number, detail: string) => void, graphics?: GraphicsProvider): RunningExport {
  const worker = new Worker(new URL('./export.worker.ts', import.meta.url), { type: 'module', name: 'export' });
  let settled = false;
  let cancelFn: () => void = () => {};
  const promise = new Promise<ExportResult>((resolve, reject) => {
    const fail = async (err: Error) => {
      if (settled) return;
      settled = true;
      worker.terminate();
      await sink.abort().catch(() => {});
      reject(err);
    };
    cancelFn = () => void fail(new ExportCancelled());
    // Serialise writes: worker waits for each ack anyway, this is a safety net.
    let queue = Promise.resolve();
    worker.onmessage = (e: MessageEvent<ExportWorkerOut>) => {
      const msg = e.data;
      if (settled) return;
      switch (msg.type) {
        case 'chunk':
          queue = queue
            .then(() => sink.write(msg.position, msg.data))
            .then(() => worker.postMessage({ type: 'ack', id: msg.id } satisfies ExportWorkerIn))
            .catch((err) => fail(new Error(`Lỗi ghi file: ${(err as Error)?.message ?? err}`)));
          break;
        case 'progress':
          onProgress(msg.value, msg.detail);
          break;
        case 'gfx':
          if (!graphics) {
            worker.postMessage({ type: 'gfx', id: msg.id, frame: null } satisfies ExportWorkerIn);
            break;
          }
          graphics(msg.t).then(
            (frame) => !settled && worker.postMessage({ type: 'gfx', id: msg.id, frame } satisfies ExportWorkerIn, frame && 'data' in frame ? [frame.data.buffer as ArrayBuffer] : []),
            (err) => void fail(new Error(`Lỗi lớp đồ họa: ${(err as Error)?.message ?? err}`)),
          );
          break;
        case 'done':
          queue
            .then(() => sink.close())
            .then(() => {
              settled = true;
              worker.terminate();
              onProgress(1, 'Xong');
              resolve({ duration: msg.duration, frames: msg.frames, audioEncoder: msg.audioEncoder, transitions: msg.transitions, overlays: msg.overlays, graphics: msg.graphics, layout: msg.layout });
            })
            .catch((err) => fail(new Error(`Lỗi đóng file: ${(err as Error)?.message ?? err}`)));
          break;
        case 'error':
          void fail(new Error(msg.message));
          break;
      }
    };
    worker.onerror = (e) => void fail(new Error(e.message || 'Worker xuất video bị lỗi'));
    worker.postMessage({ type: 'start', job } satisfies ExportWorkerIn, job.images.map((i) => i.bitmap));
  });
  return { promise, cancel: () => cancelFn() };
}

export interface VerifyResult {
  duration: number;
  width: number;
  height: number;
  hasAudio: boolean;
  size: number;
}

/** Re-open the written file and read duration / frame size / audio presence. */
export async function verifyOutput(ref: SourceRef): Promise<VerifyResult> {
  const source = ref.kind === 'file' ? new BlobSource(ref.file) : new UrlSource(ref.url);
  const input = new Input({ formats: ALL_FORMATS, source });
  try {
    const v = await input.getPrimaryVideoTrack();
    const a = await input.getPrimaryAudioTrack();
    return {
      duration: await input.computeDuration(),
      width: v ? await v.getDisplayWidth() : 0,
      height: v ? await v.getDisplayHeight() : 0,
      hasAudio: !!a,
      size: ref.kind === 'file' ? ref.file.size : ref.size,
    };
  } finally {
    input.dispose();
  }
}
