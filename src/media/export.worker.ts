/// <reference lib="webworker" />
// Export worker: decodes the source with Mediabunny, paints each output frame
// (crop / fit+blur, speed-aware) plus image overlays and subtitles on an
// OffscreenCanvas, renders the audio mix (original audio + added audio) and
// encodes H.264 + AAC into MP4. Bytes are streamed to the main thread.
import {
  AudioSample,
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
import { cueAt } from '../core/tracks';
import { drawImageClip, drawSubtitle } from '../core/overlays';
import { openInput } from './source';
import { packPlanar, renderMix } from './audioMix';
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
    run(msg.job).catch((err) => post({ type: 'error', message: err instanceof Error ? err.message : String(err) }));
  }
};

function sendChunk(chunk: StreamTargetChunk): Promise<void> {
  const id = ++chunkSeq;
  const data = chunk.data.slice();
  return new Promise<void>((resolve) => {
    acks.set(id, resolve);
    post({ type: 'chunk', id, position: chunk.position, data }, [data.buffer]);
  });
}

async function loadFonts(job: ExportJob): Promise<void> {
  if (!job.subtitles || !job.fonts.length) return;
  const fonts = (self as unknown as { fonts?: FontFaceSet }).fonts;
  if (!fonts) return;
  await Promise.all(
    job.fonts.map(async (f) => {
      try {
        const face = new FontFace('Be Vietnam Pro', `url(${f.url})`, { weight: f.weight, unicodeRange: f.unicodeRange });
        await face.load();
        fonts.add(face);
      } catch {
        /* fall back to a system font */
      }
    }),
  );
}

async function run(job: ExportJob): Promise<void> {
  const input = openInput(job.source);
  const vTrack = await input.getPrimaryVideoTrack();
  if (!vTrack) throw new Error('Không tìm thấy track video trong file nguồn');
  const srcAudio = await input.getPrimaryAudioTrack();
  const hasAnyAudio = (job.includeAudio && !!srcAudio) || job.music.length > 0;

  const vQuality = new Quality({ bitrate: job.videoBitrate });
  if (!(await canEncodeVideo('avc', { width: job.outW, height: job.outH, frameRate: job.fps, quality: vQuality }))) {
    throw new Error(`Trình duyệt không mã hóa được H.264 ở ${job.outW}×${job.outH}. Hãy thử độ phân giải 720p.`);
  }

  const outRate = srcAudio ? await srcAudio.getSampleRate() : 48000;
  const channels = 2;
  let audioEncoder = 'native';
  if (hasAnyAudio) {
    const aQuality = new Quality({ bitrate: job.audioBitrate });
    if (!(await canEncodeAudio('aac', { numberOfChannels: channels, sampleRate: outRate, quality: aQuality }))) {
      registerAacEncoder();
      audioEncoder = 'wasm';
    }
  }
  await loadFonts(job);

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
  if (hasAnyAudio) {
    audioSource = new AudioSampleSource({ codec: 'aac', quality: new Quality({ bitrate: job.audioBitrate }) });
    output.addAudioTrack(audioSource);
  }
  await output.start();

  const fps = job.fps;
  const total = job.clips.reduce((s, c) => s + clipDuration(c), 0);
  const totalFrames = Math.max(1, Math.round(total * fps));

  // ---- audio mix, pumped a little ahead of the video (keeps muxing memory low) ----
  const mix = hasAnyAudio
    ? renderMix({
        main: job.includeAudio && srcAudio ? job.source : null,
        clips: job.clips,
        mainMuted: !job.includeAudio,
        music: job.music,
        musicMuted: false,
        outRate,
        channels,
        duration: totalFrames / fps,
      })
    : null;
  let audioTime = 0;
  let audioDone = !mix;
  const pumpAudio = async (until: number) => {
    while (mix && !audioDone && audioTime < until) {
      const r = await mix.next();
      if (r.done) {
        audioDone = true;
        break;
      }
      const block = r.value;
      const sample = new AudioSample({ data: packPlanar(block.planes), format: 'f32-planar', numberOfChannels: channels, sampleRate: outRate, timestamp: block.start });
      await audioSource!.add(sample);
      sample.close();
      audioTime = block.start + block.planes[0].length / outRate;
    }
  };

  const vSink = new VideoSampleSink(vTrack);
  // bottom row first: images on a higher row are drawn on top
  const images = job.images.slice().sort((a, b) => (a.clip.row ?? 0) - (b.clip.row ?? 0) || a.clip.start - b.clip.start);
  let frameIndex = 0;
  let outStart = 0;
  let lastProgress = 0;

  const drawOverlays = (t: number) => {
    for (const im of images) {
      if (im.clip.start <= t && t < im.clip.start + im.clip.duration) drawImageClip(ctx, im.bitmap, im.bitmap.width, im.bitmap.height, im.clip, job.outW, job.outH);
    }
    if (job.subtitles) {
      const cue = cueAt(job.subtitles.cues, t);
      if (cue) drawSubtitle(ctx, cue.text, job.subtitles.style, job.outW, job.outH);
    }
  };

  for (let ci = 0; ci < job.clips.length; ci++) {
    const clip = job.clips[ci];
    const dur = clipDuration(clip);
    const sp = clip.speed || 1;
    const outEnd = outStart + dur;
    const firstFrame = Math.round(outStart * fps);
    const endFrame = ci === job.clips.length - 1 ? totalFrames : Math.round(outEnd * fps);
    const times: number[] = [];
    for (let k = firstFrame; k < endFrame; k++) {
      const ts = clip.sourceStart + (k / fps - outStart) * sp;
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
      drawOverlays(k / fps);
      await pumpAudio(k / fps + 1);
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
    while (k < endFrame) {
      await videoSource.add(k / fps, 1 / fps);
      k++;
      frameIndex++;
    }
    outStart = outEnd;
  }
  await pumpAudio(Infinity);
  videoSource.close();
  audioSource?.close();
  post({ type: 'progress', value: 0.99, detail: 'Đang hoàn tất file MP4…' });
  await output.finalize();
  input.dispose();
  for (const im of job.images) im.bitmap.close();
  post({ type: 'done', duration: totalFrames / fps, frames: totalFrames, audioEncoder });
}
