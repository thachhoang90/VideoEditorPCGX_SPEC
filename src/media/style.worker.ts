/// <reference lib="webworker" />
// "AI học phong cách": frame-to-frame motion of the reference video (zoom /
// shake) on tiny grey frames, plus a handful of still frames for the AI
// reader (subtitle look, hook). Nothing is stored beyond the numbers and the
// frames sent once to Gemini.
import { VideoSampleSink } from 'mediabunny';
import { classifyTransition, estimateMotion, type MotionSample, type TransitionSample } from '../core/styleMath';
import { u8ToBase64 } from '../core/bytes';
import { openInput, type SourceRef } from './source';

export interface StyleJob {
  source: SourceRef;
  /** Seconds to look at (from 0). */
  seconds: number;
  width: number;
  height: number;
  /** Motion samples per second. */
  sampleFps: number;
  /** Times of the frames for the AI reader. */
  frameTimes: number[];
  /** 2.3.8: scene cuts to look at closely (kind of transition). */
  cutTimes?: number[];
}

export type StyleOut =
  | { type: 'progress'; value: number; stage: string }
  | { type: 'done'; motion: MotionSample[]; frames: Array<{ t: number; data: string; w: number; h: number }>; transitions: TransitionSample[]; swatches: StyleSwatch[] }
  | { type: 'error'; message: string };

/** 2.4 E.3: the same still frame as raw RGBA, long side 64 px (colour clusters of the style kit). */
export interface StyleSwatch {
  t: number;
  rgba: Uint8Array;
  w: number;
  h: number;
}

declare const self: DedicatedWorkerGlobalScope;

function post(m: StyleOut): void {
  self.postMessage(m);
}

self.onmessage = (e: MessageEvent<{ type: 'start'; job: StyleJob }>) => {
  if (e.data?.type === 'start') run(e.data.job).catch((err) => post({ type: 'error', message: err instanceof Error ? err.message : String(err) }));
};

function pickEvenly<T>(list: T[], max: number): T[] {
  if (list.length <= max) return list;
  return Array.from({ length: max }, (_, i) => list[Math.floor((i * list.length) / max)]);
}

async function run(job: StyleJob): Promise<void> {
  const input = openInput(job.source);
  try {
    const v = await input.getPrimaryVideoTrack();
    if (!v) throw new Error('Không có track video');
    const sink = new VideoSampleSink(v);
    const ar = job.width / Math.max(1, job.height);
    const w = ar >= 1 ? 128 : Math.max(32, Math.round(128 * ar));
    const h = ar >= 1 ? Math.max(32, Math.round(128 / ar)) : 128;
    const c = new OffscreenCanvas(w, h);
    const ctx = c.getContext('2d', { willReadFrequently: true })!;
    const times: number[] = [];
    for (let t = 0; t < job.seconds; t += 1 / job.sampleFps) times.push(Math.round(t * 1000) / 1000);
    const motion: MotionSample[] = [];
    let prev: Uint8Array | null = null;
    let k = 0;
    let lastP = 0;
    for await (const s of sink.samplesAtTimestamps(times)) {
      const t = times[k++];
      if (!s) continue;
      try {
        s.draw(ctx, 0, 0, w, h);
      } finally {
        s.close();
      }
      const d = ctx.getImageData(0, 0, w, h).data;
      const g = new Uint8Array(w * h);
      for (let i = 0, j = 0; i < g.length; i++, j += 4) g[i] = (d[j] * 77 + d[j + 1] * 150 + d[j + 2] * 29) >> 8;
      if (prev) motion.push({ t, ...estimateMotion(prev, g, w, h) });
      prev = g;
      const p = k / times.length;
      if (p - lastP > 0.02) {
        lastP = p;
        post({ type: 'progress', value: p * 0.9, stage: 'Đang đo zoom, rung, chuyển động…' });
      }
    }
    // 2.3.8: around each cut, 15 frames per second over ±0,6 s → kind of transition
    const transitions: TransitionSample[] = [];
    const cuts = pickEvenly((job.cutTimes ?? []).filter((t) => t > 0.7 && t < job.seconds - 0.7), 30);
    if (cuts.length) {
      const tw = w;
      const th = h;
      const fps = 15;
      const windows = cuts.map((t) => Array.from({ length: 19 }, (_, i) => Math.round((t - 0.6 + i / fps) * 1000) / 1000));
      const all = Array.from(new Set(windows.flat())).sort((a, b) => a - b);
      const grabbed = new Map<number, Uint8Array>();
      let gi = 0;
      for await (const s2 of sink.samplesAtTimestamps(all)) {
        const t = all[gi++];
        if (!s2) continue;
        try {
          s2.draw(ctx, 0, 0, tw, th);
        } finally {
          s2.close();
        }
        const d = ctx.getImageData(0, 0, tw, th).data;
        const g = new Uint8Array(tw * th);
        for (let i = 0, j = 0; i < g.length; i++, j += 4) g[i] = (d[j] * 77 + d[j + 1] * 150 + d[j + 2] * 29) >> 8;
        grabbed.set(t, g);
        if (gi % 40 === 0) post({ type: 'progress', value: 0.9 + (gi / all.length) * 0.05, stage: 'Đang xem kiểu chuyển cảnh…' });
      }
      for (const win of windows) {
        const frames = win.filter((t) => grabbed.has(t)).map((t) => ({ t, g: grabbed.get(t)! }));
        const r = classifyTransition(frames, tw, th, fps);
        if (r) transitions.push(r);
      }
    }
    // still frames for the AI reader (long side 512 px)
    const fw = ar >= 1 ? 512 : Math.round(512 * ar);
    const fh = ar >= 1 ? Math.round(512 / ar) : 512;
    const fc = new OffscreenCanvas(fw, fh);
    const fctx = fc.getContext('2d')!;
    const frames: Array<{ t: number; data: string; w: number; h: number }> = [];
    const sw = ar >= 1 ? 64 : Math.max(16, Math.round(64 * ar));
    const sh = ar >= 1 ? Math.max(16, Math.round(64 / ar)) : 64;
    const sc = new OffscreenCanvas(sw, sh);
    const sctx = sc.getContext('2d', { willReadFrequently: true })!;
    const swatches: StyleSwatch[] = [];
    let fi = 0;
    for await (const s of sink.samplesAtTimestamps(job.frameTimes)) {
      const t = job.frameTimes[fi++];
      if (!s) continue;
      try {
        s.draw(fctx, 0, 0, fw, fh);
      } finally {
        s.close();
      }
      const blob = await fc.convertToBlob({ type: 'image/jpeg', quality: 0.82 });
      frames.push({ t, data: u8ToBase64(new Uint8Array(await blob.arrayBuffer())), w: fw, h: fh });
      sctx.drawImage(fc, 0, 0, sw, sh);
      swatches.push({ t, rgba: new Uint8Array(sctx.getImageData(0, 0, sw, sh).data.buffer), w: sw, h: sh });
    }
    post({ type: 'done', motion, frames, transitions, swatches });
  } finally {
    input.dispose();
  }
}
