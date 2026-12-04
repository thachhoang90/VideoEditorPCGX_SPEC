/// <reference lib="webworker" />
// Export worker: decodes the source with Mediabunny, paints each output frame
// (crop / fit+blur, speed-aware, mirror + colour adjust; black in gaps, still
// pictures for image clips; 2.3.8: zoom / shake and transitions between
// clips, morph cut included) plus image overlays and subtitles on an
// OffscreenCanvas, renders the audio mix (original audio + added audio) and
// encodes H.264 + AAC into MP4. Bytes are streamed to the main thread.
// 2.4: "Video phủ" overlays: each video overlay is decoded from its own
// file (one more Input, opened when its first frame is needed and closed
// after its last), drawn by the same painter as the preview.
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
  type Input,
  type StreamTargetChunk,
  type VideoSample,
} from 'mediabunny';
import { registerAacEncoder } from '@mediabunny/aac-encoder';
import { frameLayout, paintFrame, type DrawFn } from '../core/crop';
import { hasIncomingTransition, motionLayout, needsCapture } from '../core/fx';
import { TransitionCompositor } from './transitions';
import { clipDuration } from '../core/timeline';
import { cueAt } from '../core/tracks';
import { drawImageClip, drawSubtitle } from '../core/overlays';
import { isOverlayActive, overlayEnd, overlaySourceTime } from '../core/overlay';
import { OverlayPainter } from '../core/overlayDraw';
import { openInput } from './source';
import { packPlanar, renderMix } from './audioMix';
import type { ExportJob, ExportWorkerIn, ExportWorkerOut, GfxAnswer } from './exportTypes';
import { layoutAt } from '../graphics/layoutState';
import { LayoutPainter } from './layoutDraw';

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
  } else if (msg.type === 'gfx') {
    gfxWaiters.get(msg.id)?.(msg.frame);
    gfxWaiters.delete(msg.id);
  } else if (msg.type === 'start') {
    run(msg.job).catch((err) => post({ type: 'error', message: err instanceof Error ? err.message : String(err) }));
  }
};

// ---- 2.4 B: graphics layer (desktop) ----
const gfxWaiters = new Map<number, (f: GfxAnswer) => void>();
let gfxSeq = 0;

function requestGfx(t: number): Promise<GfxAnswer> {
  const id = ++gfxSeq;
  return new Promise((resolve) => {
    gfxWaiters.set(id, resolve);
    post({ type: 'gfx', id, t });
  });
}

/**
 * Frames of the HTML graphics layer, asked one or two ahead so the capture
 * window works while this frame is encoded. A frame comes as the
 * non-transparent box in BGRA with premultiplied alpha (offscreen bitmap,
 * spike lesson 5): converted to RGBA straight alpha, then drawn source-over.
 */
class GraphicsLayer {
  private pending = new Map<number, Promise<GfxAnswer>>();
  private scratch = new OffscreenCanvas(1, 1);
  private sctx = this.scratch.getContext('2d')!;
  /** Box of the previous frame in the scratch canvas (null = it was empty). */
  private last: { x: number; y: number; w: number; h: number } | null = null;
  readonly stats = { frames: 0, empty: 0, reused: 0, waitMs: 0 };
  constructor(
    private ranges: Array<[number, number]>,
    private fps: number,
  ) {}
  private active(k: number): boolean {
    const t = k / this.fps;
    return this.ranges.some(([a, b]) => t >= a - 1e-6 && t < b);
  }
  private ask(k: number): void {
    if (!this.pending.has(k) && this.active(k)) this.pending.set(k, requestGfx(k / this.fps));
  }
  async draw(ctx: OffscreenCanvasRenderingContext2D, k: number): Promise<void> {
    this.ask(k);
    this.ask(k + 1);
    const p = this.pending.get(k);
    if (!p) return;
    const t0 = performance.now();
    const f = await p;
    this.stats.waitMs += performance.now() - t0;
    this.pending.delete(k);
    this.stats.frames++;
    if (f && 'same' in f) {
      // 2.4 C: the layer did not change: draw the previous frame again
      this.stats.reused++;
      const l = this.last;
      if (l) ctx.drawImage(this.scratch, 0, 0, l.w, l.h, l.x, l.y, l.w, l.h);
      else this.stats.empty++;
      return;
    }
    if (!f) {
      this.stats.empty++;
      this.last = null;
      return;
    }
    const src = f.data;
    const out = new Uint8ClampedArray(f.w * f.h * 4);
    for (let i = 0; i < out.length; i += 4) {
      const a = src[i + 3];
      if (a === 0) continue;
      if (a === 255) {
        out[i] = src[i + 2];
        out[i + 1] = src[i + 1];
        out[i + 2] = src[i];
      } else {
        const m = 255 / a;
        out[i] = src[i + 2] * m;
        out[i + 1] = src[i + 1] * m;
        out[i + 2] = src[i] * m;
      }
      out[i + 3] = a;
    }
    if (this.scratch.width < f.w || this.scratch.height < f.h) {
      this.scratch.width = Math.max(this.scratch.width, f.w);
      this.scratch.height = Math.max(this.scratch.height, f.h);
    }
    this.sctx.putImageData(new ImageData(out, f.w, f.h), 0, 0);
    this.last = { x: f.x, y: f.y, w: f.w, h: f.h };
    ctx.drawImage(this.scratch, 0, 0, f.w, f.h, f.x, f.y, f.w, f.h);
  }
}

function sendChunk(chunk: StreamTargetChunk): Promise<void> {
  const id = ++chunkSeq;
  const data = chunk.data.slice();
  return new Promise<void>((resolve) => {
    acks.set(id, resolve);
    post({ type: 'chunk', id, position: chunk.position, data }, [data.buffer]);
  });
}

async function loadFonts(job: ExportJob): Promise<void> {
  if (!job.fonts.length) return;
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

type OverlayJob = ExportJob['overlays'][number];

/**
 * Frames of one video overlay, pulled in output order. The source times of
 * every output frame where the overlay shows are known up front, so one
 * samplesAtTimestamps() pass decodes each packet at most once. A frame that
 * is not available keeps the previous one on screen.
 */
class OverlayFeed {
  private ks: number[] = [];
  private times: number[] = [];
  private pos = 0;
  private cur: VideoSample | null = null;
  private it: AsyncGenerator<VideoSample | null> | null = null;
  private input: Input | null = null;
  private broken = false;
  closed = false;

  constructor(
    readonly o: OverlayJob,
    fps: number,
    totalFrames: number,
  ) {
    const c = o.clip;
    const k0 = Math.max(0, Math.floor(c.start * fps) - 1);
    const k1 = Math.min(totalFrames, Math.ceil(overlayEnd(c) * fps) + 1);
    for (let k = k0; k < k1; k++) {
      if (!isOverlayActive(c, k / fps)) continue;
      this.ks.push(k);
      this.times.push(overlaySourceTime(c, k / fps));
    }
  }

  get last(): number {
    return this.ks.length ? this.ks[this.ks.length - 1] : -1;
  }

  async frame(k: number): Promise<VideoSample | null> {
    if (this.broken || this.closed || !this.o.source) return null;
    if (!this.it) {
      try {
        this.input = openInput(this.o.source);
        const track = await this.input.getPrimaryVideoTrack();
        if (!track || !(await track.canDecode())) throw new Error('cannot decode');
        this.it = new VideoSampleSink(track).samplesAtTimestamps(this.times);
      } catch {
        this.broken = true;
        this.input?.dispose();
        this.input = null;
        return null;
      }
    }
    while (this.pos < this.ks.length && this.ks[this.pos] <= k) {
      const r = await this.it.next();
      this.pos++;
      if (r.done) {
        this.pos = this.ks.length;
        break;
      }
      if (r.value) {
        if (r.value !== this.cur) this.cur?.close();
        this.cur = r.value;
      }
    }
    return this.cur;
  }

  async close(): Promise<void> {
    if (this.closed) return;
    this.closed = true;
    this.cur?.close();
    this.cur = null;
    try {
      await this.it?.return(undefined);
    } catch {
      /* already finished */
    }
    this.input?.dispose();
    this.input = null;
  }
}

async function run(job: ExportJob): Promise<void> {
  const input = openInput(job.source);
  const vTrack = await input.getPrimaryVideoTrack();
  if (!vTrack) throw new Error('Không tìm thấy track video trong file nguồn');
  const srcAudio = await input.getPrimaryAudioTrack();
  const hasAnyAudio = (job.includeAudio && !!srcAudio) || job.music.length > 0 || (job.sfx?.length ?? 0) > 0;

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
  // end of the last clip: gaps count as black frames
  const total = job.clips.reduce((m, c) => Math.max(m, c.start + clipDuration(c)), 0);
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
        duck: job.duck ?? null,
        sfx: job.sfx,
        userSounds: job.userSounds,
        xfade: job.xfade,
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
  const images = job.images.slice().sort((a, b) => (a.clip.row ?? 0) - (b.clip.row ?? 0) || a.clip.start - b.clip.start);
  const mainImages = new Map(job.mainImages.map((m) => [m.assetId, m.bitmap]));
  let frameIndex = 0;
  let lastProgress = 0;

  // "Video phủ": drawn first (above the main picture, below image overlays and subtitles)
  const painter = new OverlayPainter();
  const overlayStats = { drawn: 0, tilted: 0, missing: 0 };
  const overlays = job.overlays.map((o) => ({ o, feed: o.source ? new OverlayFeed(o, job.fps, totalFrames) : null }));
  const drawVideoOverlays = async (k: number) => {
    const t = k / fps;
    for (const { o, feed } of overlays) {
      if (!isOverlayActive(o.clip, t)) {
        if (feed && !feed.closed && k > feed.last) await feed.close();
        continue;
      }
      const local = t - o.clip.start;
      if (o.bitmap) {
        const bmp = o.bitmap;
        painter.paint(ctx, o.clip, local, o.srcW, o.srcH, (c, dx, dy, dw, dh) => c.drawImage(bmp, dx, dy, dw, dh), job.outW, job.outH);
        continue;
      }
      const sample = feed ? await feed.frame(k) : null;
      if (!sample) overlayStats.missing++;
      painter.paint(ctx, o.clip, local, o.srcW, o.srcH, sample ? (c, dx, dy, dw, dh) => sample.draw(c, dx, dy, dw, dh) : null, job.outW, job.outH);
      if (feed && k >= feed.last) await feed.close();
    }
  };

  const drawOverlays = (t: number) => {
    for (const im of images) {
      if (im.clip.start <= t && t < im.clip.start + im.clip.duration) drawImageClip(ctx, im.bitmap, im.bitmap.width, im.bitmap.height, im.clip, job.outW, job.outH);
    }
    if (job.subtitles) {
      const cue = cueAt(job.subtitles.cues, t);
      if (cue) drawSubtitle(ctx, cue.text, job.subtitles.style, job.outW, job.outH);
    }
  };
  const gfx = job.graphics?.ranges.length ? new GraphicsLayer(job.graphics.ranges, fps) : null;
  const black = () => {
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, job.outW, job.outH);
  };
  /** Overlays + audio pump + encode for output frame k (the picture is already painted). */
  const layoutSegs = job.layout ?? [];
  const layoutPainter = new LayoutPainter();
  const emit = async (k: number) => {
    // 2.4 C: canvas layouts on the main picture, before overlays (same code as the preview)
    if (layoutSegs.length) layoutPainter.paint(ctx, layoutAt(layoutSegs, k / fps), job.outW, job.outH);
    if (overlays.length) await drawVideoOverlays(k);
    drawOverlays(k / fps);
    if (gfx) await gfx.draw(ctx, k);
    await pumpAudio(k / fps + 1);
    await videoSource.add(k / fps, 1 / fps);
    frameIndex++;
    const p = frameIndex / totalFrames;
    if (p - lastProgress > 0.005) {
      lastProgress = p;
      post({ type: 'progress', value: p * 0.98, detail: `Khung ${frameIndex}/${totalFrames}` });
    }
  };

  // Clips are sorted by start and never overlap; gaps between them are black
  // (overlays and subtitles still show), image clips show their picture.
  const tc = new TransitionCompositor();
  let k = 0;
  for (let ci = 0; ci < job.clips.length; ci++) {
    const clip = job.clips[ci];
    const dur = clipDuration(clip);
    const sp = clip.speed || 1;
    const prevClip = job.clips[ci - 1];
    const incoming = hasIncomingTransition(job.clips, ci) ? clip.transitionIn : undefined;
    const capture = needsCapture(job.clips, ci);
    /** Transition into this clip, then keep its last frames for the next one (before overlays). */
    const afterPaint = (local: number, frame: number, last: number) => {
      if (incoming && prevClip) tc.compose(ctx, canvas, incoming, local, prevClip.id, clip.id);
      if (capture && frame >= last - 2) tc.capture(canvas, clip.id);
    };
    const firstFrame = Math.min(totalFrames, Math.max(k, Math.round(clip.start * fps)));
    const endFrame = ci === job.clips.length - 1 ? totalFrames : Math.min(totalFrames, Math.round((clip.start + dur) * fps));
    for (; k < firstFrame; k++) {
      black();
      await emit(k);
    }
    if (endFrame <= k) continue;
    const fx = { flipH: clip.flipH, adjust: clip.adjust };
    if (clip.kind === 'image') {
      const bmp = clip.assetId ? mainImages.get(clip.assetId) : undefined;
      const layout = bmp ? frameLayout(bmp.width, bmp.height, job.aspect, clip, 0, [], job.outW, job.outH) : null;
      const draw: DrawFn = (c, sx, sy, sw, sh, dx, dy, dw, dh) => c.drawImage(bmp!, sx, sy, sw, sh, dx, dy, dw, dh);
      for (; k < endFrame; k++) {
        const local = k / fps - clip.start;
        if (bmp && layout) paintFrame(ctx, draw, motionLayout(layout, clip, local, job.outW, job.outH, bmp.width, bmp.height), job.outW, job.outH, bmp.width, bmp.height, fx);
        else black();
        afterPaint(local, k, endFrame);
        await emit(k);
      }
      continue;
    }
    const first = k;
    const times: number[] = [];
    for (let j = first; j < endFrame; j++) {
      const ts = clip.sourceStart + (j / fps - clip.start) * sp;
      times.push(Math.min(Math.max(ts, clip.sourceStart), clip.sourceEnd - 1e-4));
    }
    let lastSample: VideoSample | null = null;
    for await (const sample of vSink.samplesAtTimestamps(times)) {
      if (k >= endFrame) {
        sample?.close();
        continue;
      }
      const st = times[k - first];
      const use = sample ?? lastSample;
      const local = k / fps - clip.start;
      if (use) {
        const draw: DrawFn = (c, sx, sy, sw, sh, dx, dy, dw, dh) => use.draw(c, sx, sy, sw, sh, dx, dy, dw, dh);
        const layout = motionLayout(frameLayout(job.srcW, job.srcH, job.aspect, clip, st, job.autoKeyframes, job.outW, job.outH), clip, local, job.outW, job.outH, job.srcW, job.srcH);
        paintFrame(ctx, draw, layout, job.outW, job.outH, job.srcW, job.srcH, fx);
      } else {
        black();
      }
      afterPaint(local, k, endFrame);
      await emit(k);
      if (sample && sample !== lastSample) {
        lastSample?.close();
        lastSample = sample;
      }
      k++;
    }
    lastSample?.close();
    for (; k < endFrame; k++) {
      await videoSource.add(k / fps, 1 / fps);
      frameIndex++;
    }
  }
  for (; k < totalFrames; k++) {
    black();
    await emit(k);
  }
  await pumpAudio(Infinity);
  videoSource.close();
  audioSource?.close();
  post({ type: 'progress', value: 0.99, detail: 'Đang hoàn tất file MP4…' });
  await output.finalize();
  input.dispose();
  for (const { feed } of overlays) await feed?.close();
  for (const im of job.images) im.bitmap.close();
  for (const m of job.mainImages) m.bitmap.close();
  for (const o of job.overlays) o.bitmap?.close();
  overlayStats.drawn = painter.stats.drawn;
  overlayStats.tilted = painter.stats.tilted;
  post({ type: 'done', duration: totalFrames / fps, frames: totalFrames, audioEncoder, transitions: { ...tc.stats }, overlays: overlayStats, layout: layoutSegs.length ? { ...layoutPainter.stats } : undefined, graphics: gfx ? { ...gfx.stats, waitMs: Math.round(gfx.stats.waitMs) } : undefined });
}
