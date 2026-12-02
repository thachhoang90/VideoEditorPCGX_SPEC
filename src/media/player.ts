// Preview engine: plays the edited timeline seamlessly using two <video>
// elements (one playing, one cued at the next cut) and paints every frame onto
// a canvas with the current crop. Lives outside React.
import { frameLayout, paintFrame, cropRect, cropCenter, type DrawFn } from '../core/crop';
import { clipDuration, clipTimelineStart, locate, mainClips, mainTrack, timelineDuration } from '../core/timeline';
import type { Clip, ProjectDoc } from '../core/types';
import { cueAt, getTrack, imagesInDrawOrder, items, subtitleStyle } from '../core/tracks';
import { drawImageClip, drawSubtitle } from '../core/overlays';
import { assetRuntime, useAssets } from './assets';
import { useEditor } from '../state/store';
import { usePlayback } from '../state/playback';

const CONTIGUOUS = 0.04; // seconds: clips closer than this play without a swap

function makeVideo(): HTMLVideoElement {
  const v = document.createElement('video');
  v.preload = 'auto';
  v.playsInline = true;
  v.muted = true;
  v.crossOrigin = 'anonymous';
  return v;
}

class PreviewEngine {
  private videos: HTMLVideoElement[] = [];
  private active = 0;
  private activeIdx = -1;
  private standbyIdx = -1;
  private canvas: HTMLCanvasElement | null = null;
  private ctx: CanvasRenderingContext2D | null = null;
  private raf = 0;
  private audioCtx: AudioContext | null = null;
  private gains: (GainNode | null)[] = [null, null];
  private audioRouted = false;
  private url: string | null = null;
  private unsub: (() => void) | null = null;
  private lastDoc: ProjectDoc | null = null;
  private pendingDraw = false;

  init(): void {
    if (this.videos.length) return;
    this.videos = [makeVideo(), makeVideo()];
    for (const v of this.videos) {
      v.addEventListener('seeked', () => this.requestDraw());
      v.addEventListener('loadeddata', () => this.requestDraw());
    }
    this.unsub = useEditor.subscribe((s, prev) => {
      if (s.doc !== this.lastDoc) {
        this.lastDoc = s.doc;
        this.onDocChanged();
      } else if (s.analysis?.reframe !== prev.analysis?.reframe || s.viewMode !== prev.viewMode) {
        this.requestDraw();
      }
    });
    this.lastDoc = useEditor.getState().doc;
    useAssets.subscribe(() => this.requestDraw());
  }

  dispose(): void {
    this.pause();
    this.unsub?.();
  }

  get video(): HTMLVideoElement {
    return this.videos[this.active];
  }

  setSource(url: string | null): void {
    this.init();
    this.pause();
    this.url = url;
    for (const v of this.videos) {
      if (url) {
        v.src = url;
        v.load();
      } else {
        v.removeAttribute('src');
        v.load();
      }
    }
    this.activeIdx = -1;
    this.standbyIdx = -1;
    usePlayback.setState({ time: 0, sourceTime: 0 });
    if (url) {
      this.videos[0].addEventListener('loadedmetadata', () => this.seek(usePlayback.getState().time), { once: true });
    }
  }

  hasSource(): boolean {
    return !!this.url;
  }

  attachCanvas(canvas: HTMLCanvasElement | null): void {
    this.canvas = canvas;
    this.ctx = canvas ? canvas.getContext('2d', { alpha: false }) : null;
    this.requestDraw();
  }

  // ---------- transport ----------

  private ensureAudio(): void {
    if (this.audioRouted) return;
    this.audioRouted = true;
    try {
      this.audioCtx = new AudioContext();
      this.videos.forEach((v, i) => {
        const src = this.audioCtx!.createMediaElementSource(v);
        const g = this.audioCtx!.createGain();
        src.connect(g).connect(this.audioCtx!.destination);
        this.gains[i] = g;
      });
    } catch {
      this.gains = [null, null];
    }
  }

  private applyVolume(): void {
    const doc = useEditor.getState().doc;
    const clip = mainClips(doc)[this.activeIdx];
    const audioTrack = doc.tracks.find((t) => t.kind === 'audio');
    const vol = clip && !audioTrack?.muted ? clip.volume : 0;
    const rate = clip?.speed || 1;
    this.videos.forEach((v, i) => {
      const isActive = i === this.active;
      v.muted = !isActive;
      if (isActive && Math.abs(v.playbackRate - rate) > 1e-6) {
        v.preservesPitch = true;
        v.playbackRate = rate;
      }
      const g = this.gains[i];
      if (g) {
        g.gain.value = isActive ? vol : 0;
        v.volume = 1;
      } else {
        v.volume = Math.min(1, isActive ? vol : 0);
      }
    });
  }

  play(): void {
    this.init();
    const doc = useEditor.getState().doc;
    if (!this.url || mainClips(doc).length === 0) return;
    this.ensureAudio();
    void this.audioCtx?.resume();
    const dur = timelineDuration(doc);
    let t = usePlayback.getState().time;
    if (t >= dur - 0.02) t = 0;
    const loc = locate(doc, t);
    if (!loc) return;
    this.activeIdx = loc.index;
    const v = this.video;
    if (Math.abs(v.currentTime - loc.sourceTime) > 0.05) v.currentTime = loc.sourceTime;
    this.applyVolume();
    void v.play().catch(() => {});
    usePlayback.setState({ playing: true, time: t });
    this.syncMusic(t, true);
    this.prepareStandby();
    cancelAnimationFrame(this.raf);
    this.raf = requestAnimationFrame(this.tick);
  }

  pause(): void {
    cancelAnimationFrame(this.raf);
    for (const v of this.videos) v.pause();
    for (const m of this.music.values()) m.el.pause();
    if (usePlayback.getState().playing) usePlayback.setState({ playing: false });
  }

  toggle(): void {
    if (usePlayback.getState().playing) this.pause();
    else this.play();
  }

  /** Seek to a timeline time. Keeps playing if currently playing. */
  seek(t: number): void {
    this.init();
    const doc = useEditor.getState().doc;
    const dur = timelineDuration(doc);
    const tt = Math.max(0, Math.min(t, dur));
    const loc = locate(doc, tt);
    usePlayback.setState({ time: tt });
    if (!loc || !this.url) {
      this.requestDraw();
      return;
    }
    this.activeIdx = loc.index;
    const v = this.video;
    const target = Math.min(loc.sourceTime, loc.clip.sourceEnd - 0.001);
    if (Math.abs(v.currentTime - target) > 0.001) v.currentTime = target;
    this.applyVolume();
    this.prepareStandby();
    this.requestDraw();
  }

  step(frames: number): void {
    this.pause();
    const fps = useEditor.getState().doc.source?.fps ?? 30;
    this.seek(usePlayback.getState().time + frames / fps);
  }

  private onDocChanged(): void {
    const doc = useEditor.getState().doc;
    const dur = timelineDuration(doc);
    const { time, playing } = usePlayback.getState();
    if (time > dur) usePlayback.setState({ time: dur });
    if (!this.url) return;
    if (playing) {
      const loc = locate(doc, Math.min(time, dur));
      if (!loc) return this.pause();
      if (loc.index !== this.activeIdx) {
        this.activeIdx = loc.index;
        this.video.currentTime = loc.sourceTime;
      }
      this.applyVolume();
      this.standbyIdx = -1;
      this.prepareStandby();
    } else {
      this.seek(Math.min(time, dur));
    }
  }

  private isContiguous(a: Clip, b: Clip): boolean {
    return Math.abs(b.sourceStart - a.sourceEnd) < CONTIGUOUS;
  }

  private prepareStandby(): void {
    const clips = mainClips(useEditor.getState().doc);
    let j = this.activeIdx + 1;
    while (j < clips.length && this.isContiguous(clips[j - 1], clips[j])) j++;
    const sb = this.videos[1 - this.active];
    if (j >= clips.length) {
      this.standbyIdx = -1;
      return;
    }
    if (this.standbyIdx === j && Math.abs(sb.currentTime - clips[j].sourceStart) < 0.02) return;
    sb.pause();
    sb.muted = true;
    sb.currentTime = clips[j].sourceStart;
    this.standbyIdx = j;
  }

  private advance(clips: Clip[]): void {
    const cur = clips[this.activeIdx];
    const next = this.activeIdx + 1;
    if (next >= clips.length) {
      this.pause();
      usePlayback.setState({ time: timelineDuration(useEditor.getState().doc) });
      return;
    }
    const nc = clips[next];
    if (cur && this.isContiguous(cur, nc)) {
      this.activeIdx = next;
      this.applyVolume();
      return;
    }
    const sbIndex = 1 - this.active;
    const sb = this.videos[sbIndex];
    const old = this.video;
    if (this.standbyIdx === next && sb.readyState >= 2 && Math.abs(sb.currentTime - nc.sourceStart) < 0.1) {
      this.active = sbIndex;
      this.activeIdx = next;
      this.applyVolume();
      void sb.play().catch(() => {});
      old.pause();
      this.standbyIdx = -1;
    } else {
      this.activeIdx = next;
      old.currentTime = nc.sourceStart;
      this.applyVolume();
    }
    this.prepareStandby();
  }

  private tick = (): void => {
    if (!usePlayback.getState().playing) return;
    const doc = useEditor.getState().doc;
    const clips = mainClips(doc);
    const fps = doc.source?.fps ?? 30;
    let clip = clips[this.activeIdx];
    if (!clip) {
      this.pause();
      return;
    }
    const v = this.video;
    if (v.currentTime >= clip.sourceEnd - (0.5 / fps) * (clip.speed || 1) || v.ended) {
      this.advance(clips);
      clip = clips[this.activeIdx];
      if (!usePlayback.getState().playing || !clip) return;
    }
    const st = Math.min(Math.max(this.video.currentTime, clip.sourceStart), clip.sourceEnd);
    const t = clipTimelineStart(doc, this.activeIdx) + (st - clip.sourceStart) / (clip.speed || 1);
    usePlayback.setState({ time: Math.min(t, timelineDuration(doc)) });
    this.syncMusic(t, true);
    this.draw();
    this.raf = requestAnimationFrame(this.tick);
  };

  // ---------- drawing ----------

  requestDraw(): void {
    if (this.pendingDraw) return;
    this.pendingDraw = true;
    requestAnimationFrame(() => {
      this.pendingDraw = false;
      this.draw();
    });
  }

  private draw(): void {
    const ctx = this.ctx;
    const canvas = this.canvas;
    if (!ctx || !canvas) return;
    const { doc, viewMode, analysis } = useEditor.getState();
    const W = canvas.width;
    const H = canvas.height;
    const src = doc.source;
    const v = this.video;
    const clips = mainClips(doc);
    const clip = clips[this.activeIdx] ?? clips[0];
    if (!src || !v || v.readyState < 2 || !clip || !mainTrack(doc)) {
      ctx.fillStyle = '#000';
      ctx.fillRect(0, 0, W, H);
      if (clips.length === 0 && src && viewMode === 'output') usePlayback.setState({ crop: null, clipId: null });
      return;
    }
    const vw = v.videoWidth || src.width;
    const vh = v.videoHeight || src.height;
    const sx = vw / src.width;
    const sy = vh / src.height;
    const draw: DrawFn = (c, a, b, cw, ch, dx, dy, dw, dh) =>
      c.drawImage(v, a * sx, b * sy, cw * sx, ch * sy, dx, dy, dw, dh);
    const st = Math.min(Math.max(v.currentTime, clip.sourceStart), clip.sourceEnd);
    const autoKfs = analysis?.reframe?.keyframes;
    if (viewMode === 'source') {
      ctx.drawImage(v, 0, 0, W, H);
      let rect = null;
      if (clip.crop.mode === 'fit-blur') rect = cropRect(src.width, src.height, doc.aspect, 1, 0.5, 0.5);
      else {
        const c = cropCenter(clip, st, autoKfs);
        rect = cropRect(src.width, src.height, doc.aspect, clip.crop.zoom, c.x, c.y);
      }
      usePlayback.setState({ crop: rect, sourceTime: st, clipId: clip.id });
    } else {
      const layout = frameLayout(src.width, src.height, doc.aspect, clip, st, autoKfs, W, H);
      paintFrame(ctx, draw, layout, W, H, src.width, src.height);
      const ci = clips.indexOf(clip);
      const tl = clipTimelineStart(doc, Math.max(0, ci)) + (st - clip.sourceStart) / (clip.speed || 1);
      this.drawOverlays(ctx, doc, tl, W, H);
      usePlayback.setState({ crop: layout.kind === 'crop' ? layout.src : null, sourceTime: st, clipId: clip.id });
    }
  }

  // ---------- overlays (images, subtitles) ----------

  private drawOverlays(ctx: CanvasRenderingContext2D, doc: ProjectDoc, t: number, W: number, H: number): void {
    if (!getTrack(doc, 'image')?.hidden) {
      for (const im of imagesInDrawOrder(items(doc, 'image'))) {
        if (im.start > t || t >= im.start + im.duration) continue;
        const img = assetRuntime(im.assetId)?.image;
        if (img && img.complete && img.naturalWidth) drawImageClip(ctx, img, img.naturalWidth, img.naturalHeight, im, W, H);
      }
    }
    if (!getTrack(doc, 'subtitle')?.hidden) {
      const cue = cueAt(items(doc, 'subtitle'), t);
      if (cue) drawSubtitle(ctx, cue.text, subtitleStyle(doc), W, H);
    }
  }

  // ---------- added audio (music track) ----------

  private music = new Map<string, { el: HTMLAudioElement; gain: GainNode | null; url: string }>();

  /** Keep one <audio> per added-audio clip in step with the timeline. */
  private syncMusic(t: number, playing: boolean): void {
    const doc = useEditor.getState().doc;
    const track = getTrack(doc, 'music');
    const clips = items(doc, 'music');
    const alive = new Set(clips.map((c) => c.id));
    for (const [id, m] of this.music) {
      if (!alive.has(id)) {
        m.el.pause();
        m.el.removeAttribute('src');
        this.music.delete(id);
      }
    }
    for (const c of clips) {
      const end = c.start + (c.sourceEnd - c.sourceStart) / c.speed;
      const rt = assetRuntime(c.assetId);
      let m = this.music.get(c.id);
      const active = playing && t >= c.start && t < end && rt?.status === 'ready' && !!rt.url;
      if (!active) {
        if (m && !m.el.paused) m.el.pause();
        continue;
      }
      if (!m || m.url !== rt!.url) {
        m?.el.pause();
        const el = new Audio();
        el.preload = 'auto';
        el.crossOrigin = 'anonymous';
        el.src = rt!.url!;
        let gain: GainNode | null = null;
        try {
          if (this.audioCtx) {
            const node = this.audioCtx.createMediaElementSource(el);
            gain = this.audioCtx.createGain();
            node.connect(gain).connect(this.audioCtx.destination);
          }
        } catch {
          gain = null;
        }
        m = { el, gain, url: rt!.url! };
        this.music.set(c.id, m);
      }
      const local = t - c.start;
      let g = track?.muted ? 0 : c.volume;
      if (c.fadeIn > 0 && local < c.fadeIn) g *= local / c.fadeIn;
      if (c.fadeOut > 0 && end - t < c.fadeOut) g *= (end - t) / c.fadeOut;
      if (m.gain) m.gain.gain.value = g;
      else m.el.volume = Math.min(1, Math.max(0, g));
      if (Math.abs(m.el.playbackRate - c.speed) > 1e-6) {
        m.el.preservesPitch = true;
        m.el.playbackRate = c.speed;
      }
      const want = c.sourceStart + local * c.speed;
      if (m.el.paused) {
        m.el.currentTime = want;
        void m.el.play().catch(() => {});
      } else if (Math.abs(m.el.currentTime - want) > 0.25) {
        m.el.currentTime = want;
      }
    }
  }

  /** Current source time and clip under the playhead (for crop editing). */
  current(): { clip: Clip; sourceTime: number; index: number } | null {
    const doc = useEditor.getState().doc;
    const loc = locate(doc, usePlayback.getState().time);
    if (!loc) return null;
    const v = this.video;
    const st = v && !usePlayback.getState().playing ? loc.sourceTime : Math.min(Math.max(v?.currentTime ?? loc.sourceTime, loc.clip.sourceStart), loc.clip.sourceEnd);
    return { clip: loc.clip, sourceTime: st, index: loc.index };
  }

  clipDurationAt(i: number): number {
    const c = mainClips(useEditor.getState().doc)[i];
    return c ? clipDuration(c) : 0;
  }
}

export const engine = new PreviewEngine();
