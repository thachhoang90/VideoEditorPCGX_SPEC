/// <reference lib="webworker" />
// Export worker: decodes the source with Mediabunny, paints each output frame
// (crop / fit+blur) on an OffscreenCanvas and encodes H.264 + AAC into MP4.
// Output bytes are streamed to the main thread, which writes them to disk.
import {
  AudioSample,
  AudioSampleSink,
  AudioSampleSource,
  CanvasSource,
  Mp4OutputFormat,
  Output,
  Quality,
  StreamTarget,
  VideoSampleSink,
  canEncodeAudio,
  canEncodeVideo,
  type StreamTargetChunk,
  type VideoSample,
} from 'mediabunny';
import { registerAacEncoder } from '@mediabunny/aac-encoder';
import { frameLayout, paintFrame, type DrawFn } from '../core/crop';
import { clipDuration } from '../core/timeline';
import { openInput } from './source';
import type { ExportJob, ExportWorkerIn, ExportWorkerOut } from './exportTypes';

declare const self: DedicatedWorkerGlobalScope;

const acks = new Map<number, () => void>();
let chunkSeq = 0;

function post(msg: ExportWorkerOut, transfer: Transferable[] = []): void {
  self.postMessage(msg, transfer);
}

self.onmessage = (e: MessageEvent<ExportWorkerIn>) => {
  const msg = e.data;
  if (msg.type === 'ack') {
    acks.get(msg.id)?.();
    acks.delete(msg.id);
  } else if (msg.type === 'start') {
    run(msg.job).catch((err) => post({ type: 'error', message: errorText(err) }));
  }
};

function errorText(err: unknown): string {
  if (err instanceof Error) return err.message;
  return String(err);
}

function sendChunk(chunk: StreamTargetChunk): Promise<void> {
  const id = ++chunkSeq;
  // Copy: the chunk's buffer may be reused by Mediabunny after write resolves.
  const data = chunk.data.slice();
  return new Promise<void>((resolve) => {
    acks.set(id, resolve);
    post({ type: 'chunk', id, position: chunk.position, data }, [data.buffer]);
  });
}

async function run(job: ExportJob): Promise<void> {
  const input = openInput(job.source);
  const vTrack = await input.getPrimaryVideoTrack();
  if (!vTrack) throw new Error('Không tìm thấy track video trong file nguồn');
  const aTrack = job.includeAudio ? await input.getPrimaryAudioTrack() : null;

  const vQuality = new Quality({ bitrate: job.videoBitrate });
  const okVideo = await canEncodeVideo('avc', { width: job.outW, height: job.outH, frameRate: job.fps, quality: vQuality });
  if (!okVideo) {
    throw new Error(`Trình duyệt không mã hóa được H.264 ở ${job.outW}×${job.outH}. Hãy thử độ phân giải 720p.`);
  }

  let sampleRate = 48000;
  let channels = 2;
  let audioEncoder = 'native';
  if (aTrack) {
    sampleRate = await aTrack.getSampleRate();
    channels = Math.min(2, await aTrack.getNumberOfChannels());
    const aQuality = new Quality({ bitrate: job.audioBitrate });
    if (!(await canEncodeAudio('aac', { numberOfChannels: channels, sampleRate, quality: aQuality }))) {
      registerAacEncoder();
      audioEncoder = 'wasm';
    }
  }

  const writable = new WritableStream<StreamTargetChunk>({ write: (chunk) => sendChunk(chunk) }, { highWaterMark: 1 });
  const output = new Output({
    format: new Mp4OutputFormat({ fastStart: false }),
    target: new StreamTarget(writable, { chunked: true, chunkSize: 4 * 1024 * 1024 }),
  });

  const canvas = new OffscreenCanvas(job.outW, job.outH);
  const ctx = canvas.getContext('2d', { alpha: false });
  if (!ctx) throw new Error('Không tạo được OffscreenCanvas 2D');
  ctx.imageSmoothingQuality = 'high';

  const videoSource = new CanvasSource(canvas, { codec: 'avc', quality: vQuality, keyFrameInterval: 2 });
  output.addVideoTrack(videoSource, { frameRate: job.fps });

  let audioSource: AudioSampleSource | null = null;
  if (aTrack) {
    audioSource = new AudioSampleSource({
      codec: 'aac',
      quality: new Quality({ bitrate: job.audioBitrate }),
      transform: { numberOfChannels: channels, sampleRate },
    });
    output.addAudioTrack(audioSource);
  }

  await output.start();

  const vSink = new VideoSampleSink(vTrack);
  const aSink = aTrack ? new AudioSampleSink(aTrack) : null;
  const fps = job.fps;
  const total = job.clips.reduce((s, c) => s + clipDuration(c), 0);
  const totalFrames = Math.max(1, Math.round(total * fps));
  let frameIndex = 0;
  let outStart = 0;
  let lastProgress = 0;

  for (let ci = 0; ci < job.clips.length; ci++) {
    const clip = job.clips[ci];
    const dur = clipDuration(clip);
    const outEnd = outStart + dur;
    const firstFrame = Math.round(outStart * fps);
    const endFrame = ci === job.clips.length - 1 ? totalFrames : Math.round(outEnd * fps);

    // ---- video ----
    const times: number[] = [];
    for (let k = firstFrame; k < endFrame; k++) {
      const ts = clip.sourceStart + (k / fps - outStart);
      times.push(Math.min(Math.max(ts, clip.sourceStart), clip.sourceEnd - 1e-4));
    }
    let k = firstFrame;
    let lastSample: VideoSample | null = null;
    for await (const sample of vSink.samplesAtTimestamps(times)) {
      const st = times[k - firstFrame];
      const use = sample ?? lastSample;
      if (use) {
        const draw: DrawFn = (c, sx, sy, sw, sh, dx, dy, dw, dh) => use.draw(c, sx, sy, sw, sh, dx, dy, dw, dh);
        const layout = frameLayout(job.srcW, job.srcH, job.aspect, clip, st, job.autoKeyframes, job.outW, job.outH);
        paintFrame(ctx, draw, layout, job.outW, job.outH, job.srcW, job.srcH);
      } else {
        ctx.fillStyle = '#000';
        ctx.fillRect(0, 0, job.outW, job.outH);
      }
      await videoSource.add(k / fps, 1 / fps);
      if (sample && sample !== lastSample) {
        lastSample?.close();
        lastSample = sample;
      }
      k++;
      frameIndex++;
      const p = frameIndex / totalFrames;
      if (p - lastProgress > 0.005) {
        lastProgress = p;
        post({ type: 'progress', value: p * 0.98, detail: `Khung ${frameIndex}/${totalFrames}` });
      }
    }
    lastSample?.close();
    // Pad if the decoder yielded fewer frames than requested (should not happen).
    while (k < endFrame) {
      await videoSource.add(k / fps, 1 / fps);
      k++;
      frameIndex++;
    }

    // ---- audio ----
    if (aSink && audioSource) {
      await addClipAudio(aSink, audioSource, clip, outStart, Math.min(outEnd, totalFrames / fps), channels);
    }
    outStart = outEnd;
  }

  videoSource.close();
  audioSource?.close();
  post({ type: 'progress', value: 0.99, detail: 'Đang hoàn tất file MP4…' });
  await output.finalize();
  input.dispose();
  post({ type: 'done', duration: totalFrames / fps, frames: totalFrames, audioEncoder });
}

const FADE = 0.005; // seconds, avoids clicks at cut points

async function addClipAudio(
  sink: AudioSampleSink,
  source: AudioSampleSource,
  clip: ExportJob['clips'][number],
  outStart: number,
  outEnd: number,
  channels: number,
): Promise<void> {
  const a = clip.sourceStart;
  const b = clip.sourceStart + (outEnd - outStart);
  const gain = clip.volume;
  for await (const sample of sink.samples(a, b)) {
    try {
      const sr = sample.sampleRate;
      const s0 = sample.timestamp;
      const n = sample.numberOfFrames;
      const from = Math.max(0, Math.round((a - s0) * sr));
      const to = Math.min(n, Math.round((b - s0) * sr));
      if (to <= from) continue;
      const len = to - from;
      const srcCh = sample.numberOfChannels;
      const data = new Float32Array(len * channels);
      for (let ch = 0; ch < channels; ch++) {
        const plane = new Float32Array(len);
        sample.copyTo(plane, { planeIndex: Math.min(ch, srcCh - 1), format: 'f32-planar', frameOffset: from, frameCount: len });
        const startT = s0 + from / sr;
        for (let i = 0; i < len; i++) {
          const t = startT + i / sr;
          let g = gain;
          const dIn = t - a;
          const dOut = b - t;
          if (dIn < FADE) g *= Math.max(0, dIn / FADE);
          if (dOut < FADE) g *= Math.max(0, dOut / FADE);
          let v = plane[i] * g;
          if (v > 1) v = 1;
          else if (v < -1) v = -1;
          plane[i] = v;
        }
        data.set(plane, ch * len);
      }
      const out = new AudioSample({
        data,
        format: 'f32-planar',
        numberOfChannels: channels,
        sampleRate: sr,
        timestamp: outStart + (s0 + from / sr - a),
      });
      await source.add(out);
      out.close();
    } finally {
      sample.close();
    }
  }
}
