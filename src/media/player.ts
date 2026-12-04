// Preview engine: plays the edited timeline seamlessly using two <video>
// elements (one playing, one cued at the next cut) and paints every frame onto
// a canvas with the current crop. Lives outside React.
import { frameLayout, paintFrame, cropRect, cropCenter, type DrawFn } from '../core/crop';
import { clipDuration, clipEnd, isImageClip, locate, mainClips, mainTrack, nextClipIndex, timelineDuration } from '../core/timeline';
import type { Clip, ProjectDoc } from '../core/types';
import { assetById, cueAt, getTrack, imagesInDrawOrder, items, subtitleStyle } from '../core/tracks';
import { drawImageClip, drawSubtitle } from '../core/overlays';
import { isHtmlPreset } from '../graphics/model';
import { isOverlayActive, overlayEnd, overlaySourceTime, overlaysInDrawOrder } from '../core/overlay';
import { OverlayPainter } from '../core/overlayDraw';
import { hasIncomingTransition, motionLayout, needsCapture } from '../core/fx';
import { TransitionCompositor } from './transitions';
import { assetRuntime, useAssets } from './assets';
import { useEditor } from '../state/store';
import { usePlayback } from '../state/playback';
import { docLayout } from '../graphics/docScene';
import { layoutAt } from '../graphics/layoutState';
import { LayoutPainter } from './layoutDraw';
import { gainAt, isDucked } from '../core/duck';
import { currentDuck } from '../state/audioActions';
import { SfxVoices } from './sfxPlayer';
import { mainAudioPieces, windowCurve, type XWindow } from '../core/xfade';

const CONTIGUOUS = 0.04; // seconds: clips closer than this play without a swap
const OVERLAY_PREROLL = 1.2; // s: overlay videos are loaded and cued this long before they show
/** 2.4 D: gains are ramped to their value this far ahead (s), re-planned every frame (no zipper noise). */
const GAIN_RAMP = 0.05;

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
  /** Gap or image clip: the playhead runs on the wall clock from t0 (s) at wall0 (ms). */
  private clock: { t0: number; wall0: number } | null = null;
  /** 2.3.8: transitions between clips (keeps the last frame of the clip that ends). */
  private tc = new TransitionCompositor();
  /** 2.4 D: sound effects lane (AudioBuffers on the AudioContext clock). */
  private sfx = new SfxVoices(() => this.audioCtx);
  /** 2.4 D: the element of the clip just left, still sounding for the crossfade after a cut. */
  private fading: { i: number; timer: number } | null = null;
  private xfTrace: Array<{ from: string; to: string; h: number; shape: XWindow['shape']; when: number }> | null = null;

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

  /** The active clip, if it is a video clip played by the <video> element. */
  private activeVideoClip(): Clip | null {
    if (this.clock) return null;
    const c = mainClips(useEditor.getState().doc)[this.activeIdx];
    return c && !isImageClip(c) ? c : null;
  }

  private applyVolume(): void {
    const doc = useEditor.getState().doc;
    const clip = this.activeVideoClip();
    const audioTrack = doc.tracks.find((t) => t.kind === 'audio');
    // audio dragged away from the picture is played by its own element (syncMusic)
    const vol = clip && !audioTrack?.muted && !clip.audioOffset ? clip.volume : 0;
    const rate = clip?.speed || 1;
    this.videos.forEach((v, i) => {
      if (this.fading?.i === i) return; // still fading out after a cut
      const isActive = i === this.active;
      v.muted = !isActive;
      if (isActive && Math.abs(v.playbackRate - rate) > 1e-6) {
        v.preservesPitch = true;
        v.playbackRate = rate;
      }
      const g = this.gains[i];
      if (g) {
        this.setGain(i, isActive ? vol : 0);
        v.volume = 1;
      } else {
        v.volume = Math.min(1, isActive ? vol : 0);
      }
    });
  }

  /** Gain of a main element now (drops a crossfade curve still scheduled on it). */
  private setGain(i: number, v: number): void {
    const g = this.gains[i];
    if (!g) return;
    g.gain.cancelScheduledValues(0);
    g.gain.value = v;
  }

  /** 2.4 D: the crossfade window after main clip `cur` (same plan as the export), if its sound plays from the element. */
  private cutWindow(cur: Clip | undefined): XWindow | null {
    if (!cur || isImageClip(cur) || cur.audioOffset) return null;
    const doc = useEditor.getState().doc;
    if (doc.tracks.find((t) => t.kind === 'audio')?.muted) return null;
    const p = mainAudioPieces(mainClips(doc), doc.source?.duration ?? 0, doc.audio?.xfadeMs).find((x) => x.ids[x.ids.length - 1] === cur.id);
    return p?.xOut ?? null;
  }

  /** End the fade-out of the element left at a cut (pause and silence it); `cue`: then cue the next clip on it. */
  private endFade(cue = false): void {
    const f = this.fading;
    if (!f) return;
    this.fading = null;
    clearTimeout(f.timer);
    const v = this.videos[f.i];
    v.pause();
    v.muted = true;
    this.setGain(f.i, 0);
    if (cue && usePlayback.getState().playing) this.prepareStandby();
  }

  /** Tests: crossfades played at cuts (clip ids, length s, shape, context time). */
  traceXfade(on: boolean): Array<{ from: string; to: string; h: number; shape: XWindow['shape']; when: number }> {
    const out = this.xfTrace ?? [];
    this.xfTrace = on ? [] : null;
    return out;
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
    usePlayback.setState({ playing: true, time: t });
    this.startAt(t);
    cancelAnimationFrame(this.raf);
    this.raf = requestAnimationFrame(this.tick);
  }

  /**
   * Start playing from timeline time t: a video clip plays from its <video>
   * element; a gap (black) or an image clip runs on the wall clock.
   */
  private startAt(t: number): void {
    this.endFade();
    const doc = useEditor.getState().doc;
    const loc = locate(doc, t);
    if (loc && !isImageClip(loc.clip)) {
      this.clock = null;
      this.activeIdx = loc.index;
      const v = this.video;
      if (Math.abs(v.currentTime - loc.sourceTime) > 0.05) v.currentTime = loc.sourceTime;
      this.applyVolume();
      void v.play().catch(() => {});
    } else {
      this.enterClock(t, loc ? loc.index : -1);
    }
    this.sfx.stopAll(); // (re)start: the effects are scheduled again from t
    this.syncMusic(t, true);
    this.prepareStandby();
  }

  private enterClock(t: number, idx: number): void {
    this.endFade();
    for (const v of this.videos) v.pause();
    this.clock = { t0: t, wall0: performance.now() };
    this.activeIdx = idx;
    this.applyVolume();
  }

  pause(): void {
    cancelAnimationFrame(this.raf);
    this.endFade();
    for (const v of this.videos) v.pause();
    for (const m of this.music.values()) m.el.pause();
    for (const m of this.ovVideos.values()) m.el.pause();
    this.sfx.stopAll();
    this.clock = null;
    if (usePlayback.getState().playing) usePlayback.setState({ playing: false });
  }

  toggle(): void {
    if (usePlayback.getState().playing) this.pause();
    else this.play();
  }

  /** Seek to a timeline time. Keeps playing if currently playing. */
  seek(t: number): void {
    this.init();
    this.endFade();
    const doc = useEditor.getState().doc;
    const dur = timelineDuration(doc);
    const tt = Math.max(0, Math.min(t, dur));
    usePlayback.setState({ time: tt });
    if (!this.url) {
      this.requestDraw();
      return;
    }
    if (usePlayback.getState().playing) {
      this.startAt(tt);
      this.requestDraw();
      return;
    }
    const loc = locate(doc, tt);
    this.clock = null;
    if (!loc || isImageClip(loc.clip)) {
      this.activeIdx = loc ? loc.index : -1;
      this.prepareStandby();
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
      const t = Math.min(time, dur);
      const loc = locate(doc, t);
      const wantsVideo = !!loc && !isImageClip(loc.clip);
      if (wantsVideo !== !this.clock) {
        this.startAt(t);
        return;
      }
      if (loc && wantsVideo && loc.index !== this.activeIdx) {
        this.activeIdx = loc.index;
        this.video.currentTime = loc.sourceTime;
      } else if (this.clock) {
        this.activeIdx = loc ? loc.index : -1;
      }
      this.applyVolume();
      this.standbyIdx = -1;
      this.prepareStandby();
    } else {
      this.seek(Math.min(time, dur));
    }
  }

  /** Two video clips that play as one stretch (no seek): back to back on the timeline and in the source. */
  private isContiguous(a: Clip, b: Clip): boolean {
    return !isImageClip(a) && !isImageClip(b) && Math.abs(b.sourceStart - a.sourceEnd) < CONTIGUOUS && Math.abs(b.start - clipEnd(a)) < CONTIGUOUS;
  }

  /** Cue the next video clip that needs a seek on the standby element. */
  private prepareStandby(): void {
    if (this.fading) return; // the standby element is still sounding: cued when the fade ends
    const clips = mainClips(useEditor.getState().doc);
    let j = this.activeIdx + 1;
    if (this.activeIdx < 0) j = Math.max(0, nextClipIndex(useEditor.getState().doc, usePlayback.getState().time));
    while (j > 0 && j < clips.length && !isImageClip(clips[j]) && this.isContiguous(clips[j - 1], clips[j])) j++;
    while (j >= 0 && j < clips.length && isImageClip(clips[j])) j++;
    const sb = this.videos[1 - this.active];
    if (j < 0 || j >= clips.length) {
      this.standbyIdx = -1;
      return;
    }
    if (this.standbyIdx === j && Math.abs(sb.currentTime - clips[j].sourceStart) < 0.02) return;
    sb.pause();
    sb.muted = true;
    sb.currentTime = clips[j].sourceStart;
    this.standbyIdx = j;
  }

  /** Switch to video clip `next` (standby element if it is cued there). */
  private enterVideo(clips: Clip[], next: number): void {
    const nc = clips[next];
    // 2.4 D: leaving a video clip at a cut: equal-power crossfade (core/xfade.ts)
    const cur = this.clock ? undefined : clips[this.activeIdx];
    const w = this.cutWindow(cur);
    this.clock = null;
    this.endFade();
    const sbIndex = 1 - this.active;
    const sb = this.videos[sbIndex];
    const old = this.video;
    if (this.standbyIdx === next && sb.readyState >= 2 && Math.abs(sb.currentTime - nc.sourceStart) < 0.1) {
      const oldI = this.active;
      const ctx = this.audioCtx;
      const gOld = this.gains[oldI];
      const gNew = this.gains[sbIndex];
      const xf = w && w.shape === 'pow' && ctx && ctx.state === 'running' && gOld && gNew && !old.muted ? w : null;
      const vOld = gOld?.gain.value ?? 0;
      this.active = sbIndex;
      this.activeIdx = next;
      if (xf) this.fading = { i: oldI, timer: 0 };
      this.applyVolume();
      if (xf && ctx && gOld && gNew) {
        const h = xf.b - xf.a;
        const now = ctx.currentTime;
        gOld.gain.cancelScheduledValues(0);
        gOld.gain.setValueCurveAtTime(windowCurve(xf, 'out', vOld), now, h);
        const vNew = gNew.gain.value;
        gNew.gain.cancelScheduledValues(0);
        gNew.gain.setValueCurveAtTime(windowCurve(xf, 'in', vNew), now, h);
        this.fading!.timer = window.setTimeout(() => this.endFade(true), h * 1000 + 40);
        this.xfTrace?.push({ from: cur!.id, to: nc.id, h, shape: xf.shape, when: now });
      }
      void sb.play().catch(() => {});
      if (!xf) old.pause();
      this.standbyIdx = -1;
    } else {
      this.activeIdx = next;
      old.currentTime = nc.sourceStart;
      this.applyVolume();
      void old.play().catch(() => {});
    }
    this.prepareStandby();
  }

  /** The active video clip reached its end. */
  private advance(clips: Clip[]): void {
    const cur = clips[this.activeIdx];
    const next = this.activeIdx + 1;
    const endT = cur ? clipEnd(cur) : usePlayback.getState().time;
    if (next >= clips.length) {
      this.pause();
      usePlayback.setState({ time: timelineDuration(useEditor.getState().doc) });
      return;
    }
    const nc = clips[next];
    if (cur && this.isContiguous(cur, nc)) {
      // 2.4 D: a split with another volume: linear ramp over the crossfade length (same signal)
      const w = this.cutWindow(cur);
      const g = this.gains[this.active];
      const before = g?.gain.value;
      this.activeIdx = next;
      this.applyVolume();
      if (w && g && this.audioCtx && before !== undefined && Math.abs(before - g.gain.value) > 1e-6) {
        const now = this.audioCtx.currentTime;
        const target = g.gain.value;
        g.gain.cancelScheduledValues(0);
        g.gain.setValueAtTime(before, now);
        g.gain.linearRampToValueAtTime(target, now + (w.b - w.a));
        this.xfTrace?.push({ from: cur.id, to: nc.id, h: w.b - w.a, shape: 'lin', when: now });
      }
      return;
    }
    // a gap or a picture comes next: run on the clock until the next video clip
    if (isImageClip(nc) || nc.start - endT > CONTIGUOUS) {
      this.enterClock(endT, nc.start - endT <= CONTIGUOUS ? next : -1);
      this.prepareStandby();
      return;
    }
    this.enterVideo(clips, next);
  }

  private tick = (): void => {
    if (!usePlayback.getState().playing) return;
    const doc = useEditor.getState().doc;
    const clips = mainClips(doc);
    const fps = doc.source?.fps ?? 30;
    const dur = timelineDuration(doc);
    if (this.clock) {
      const t = this.clock.t0 + (performance.now() - this.clock.wall0) / 1000;
      if (t >= dur) {
        this.pause();
        usePlayback.setState({ time: dur });
        this.requestDraw();
        return;
      }
      const loc = locate(doc, t);
      if (loc && !isImageClip(loc.clip)) {
        // reached a video clip
        if (this.standbyIdx === loc.index && loc.offset < 0.1) this.enterVideo(clips, loc.index);
        else this.startAt(t);
      } else {
        this.activeIdx = loc ? loc.index : -1;
      }
      usePlayback.setState({ time: t });
      this.syncMusic(t, true);
      this.draw();
      this.raf = requestAnimationFrame(this.tick);
      return;
    }
    let clip = clips[this.activeIdx];
    if (!clip || isImageClip(clip)) {
      this.startAt(usePlayback.getState().time);
      this.raf = requestAnimationFrame(this.tick);
      return;
    }
    const v = this.video;
    if (v.currentTime >= clip.sourceEnd - (0.5 / fps) * (clip.speed || 1) || v.ended) {
      this.advance(clips);
      if (!usePlayback.getState().playing) return;
      if (this.clock) {
        this.raf = requestAnimationFrame(this.tick);
        return;
      }
      clip = clips[this.activeIdx];
      if (!clip) return;
    }
    const st = Math.min(Math.max(this.video.currentTime, clip.sourceStart), clip.sourceEnd);
    const t = clip.start + (st - clip.sourceStart) / (clip.speed || 1);
    usePlayback.setState({ time: Math.min(t, dur) });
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
    const time = usePlayback.getState().time;
    this.syncOverlayVideos(time, usePlayback.getState().playing);
    const black = () => {
      ctx.fillStyle = '#000';
      ctx.fillRect(0, 0, W, H);
    };
    if (!src || !v || !mainTrack(doc) || clips.length === 0) {
      black();
      if (clips.length === 0 && src && viewMode === 'output') usePlayback.setState({ crop: null, clipId: null });
      return;
    }
    const videoClip = this.activeVideoClip();
    if (!videoClip) {
      // gap or picture under the playhead
      const loc = locate(doc, time);
      black();
      if (loc && isImageClip(loc.clip) && viewMode === 'output') {
        const img = loc.clip.assetId ? assetRuntime(loc.clip.assetId)?.image : undefined;
        if (img && img.complete && img.naturalWidth) {
          const iw = img.naturalWidth;
          const ih = img.naturalHeight;
          const local = time - loc.clip.start;
          const layout = motionLayout(frameLayout(iw, ih, doc.aspect, loc.clip, 0, [], W, H), loc.clip, local, W, H, iw, ih);
          paintFrame(ctx, (c, a, b, cw, ch, dx, dy, dw, dh) => c.drawImage(img, a, b, cw, ch, dx, dy, dw, dh), layout, W, H, iw, ih, { flipH: loc.clip.flipH, adjust: loc.clip.adjust });
          this.afterPaint(canvas, ctx, clips, loc.index, local);
        }
      }
      if (viewMode === 'output') this.drawOverlays(ctx, doc, time, W, H);
      usePlayback.setState({ crop: null, clipId: loc ? loc.clip.id : null });
      return;
    }
    const clip = videoClip;
    if (v.readyState < 2) {
      black();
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
      const tl = clip.start + (st - clip.sourceStart) / (clip.speed || 1);
      const local = tl - clip.start;
      const base = frameLayout(src.width, src.height, doc.aspect, clip, st, autoKfs, W, H);
      const layout = motionLayout(base, clip, local, W, H, src.width, src.height);
      paintFrame(ctx, draw, layout, W, H, src.width, src.height, { flipH: clip.flipH, adjust: clip.adjust });
      this.afterPaint(canvas, ctx, clips, this.activeIdx, local);
      this.drawOverlays(ctx, doc, tl, W, H);
      usePlayback.setState({ crop: layout.kind === 'crop' ? layout.src : null, sourceTime: st, clipId: clip.id });
    }
  }

  /**
   * 2.3.8: draw the transition into clip `idx` over its picture, and keep the
   * last frames of a clip whose successor starts with a transition (before
   * the overlays are drawn). When the previous frame is unknown (paused and
   * jumped straight into a transition) the clip is shown as it is.
   */
  private afterPaint(canvas: HTMLCanvasElement, ctx: CanvasRenderingContext2D, clips: Clip[], idx: number, local: number): void {
    const clip = clips[idx];
    if (!clip) return;
    if (hasIncomingTransition(clips, idx)) this.tc.compose(ctx, canvas, clip.transitionIn!, local, clips[idx - 1].id, clip.id);
    if (needsCapture(clips, idx) && clipDuration(clip) - local < 0.35) this.tc.capture(canvas, clip.id);
  }

  /** What the transitions drew so far (tests). */
  transitionStats(): { morph: number; dissolve: number; other: number; fallback: number } {
    return { ...this.tc.stats };
  }

  // ---------- overlays ("Video phủ", images, subtitles) ----------

  private layoutPainter = new LayoutPainter();

  /** Frames drawn with a canvas layout (tests). */
  layoutStats(): { frames: number } {
    return { ...this.layoutPainter.stats };
  }

  private drawOverlays(ctx: CanvasRenderingContext2D, doc: ProjectDoc, t: number, W: number, H: number): void {
    // 2.4 C: canvas layouts (blur / split / full-screen background / punch-in) on the main picture, under everything else
    const segs = docLayout(doc, useEditor.getState().transcript);
    if (segs.length) this.layoutPainter.paint(ctx, layoutAt(segs, t), W, H);
    if (!getTrack(doc, 'overlay')?.hidden) {
      for (const c of overlaysInDrawOrder(items(doc, 'overlay'))) {
        if (!isOverlayActive(c, t)) continue;
        const asset = assetById(doc, c.assetId);
        const rt = assetRuntime(c.assetId);
        if (!asset || !rt || rt.status === 'missing' || rt.status === 'error') continue;
        const local = t - c.start;
        if (asset.kind === 'image') {
          const img = rt.image;
          const ok = !!img && img.complete && !!img.naturalWidth;
          this.painter.paint(ctx, c, local, ok ? img!.naturalWidth : asset.width || 512, ok ? img!.naturalHeight : asset.height || 512, ok ? (cc, dx, dy, dw, dh) => cc.drawImage(img!, dx, dy, dw, dh) : null, W, H);
          continue;
        }
        const el = this.ovVideos.get(c.id)?.el;
        const ready = !!el && el.readyState >= 2;
        const sw = asset.width || el?.videoWidth || 1280;
        const sh = asset.height || el?.videoHeight || 720;
        this.painter.paint(ctx, c, local, sw, sh, ready ? (cc, dx, dy, dw, dh) => cc.drawImage(el!, dx, dy, dw, dh) : null, W, H);
      }
    }
    if (!getTrack(doc, 'image')?.hidden) {
      for (const im of imagesInDrawOrder(items(doc, 'image'))) {
        if (im.start > t || t >= im.start + im.duration) continue;
        const img = assetRuntime(im.assetId)?.image;
        if (img && img.complete && img.naturalWidth) drawImageClip(ctx, img, img.naturalWidth, img.naturalHeight, im, W, H);
      }
    }
    // 2.4 B: the HTML presets are drawn by the graphics layer (iframe) instead
    if (!getTrack(doc, 'subtitle')?.hidden && !isHtmlPreset(subtitleStyle(doc))) {
      const cue = cueAt(items(doc, 'subtitle'), t);
      if (cue) drawSubtitle(ctx, cue.text, subtitleStyle(doc), W, H);
    }
  }

  // ---------- "Video phủ": one <video> per overlay clip that shows (or is about to) ----------

  private ovVideos = new Map<string, { el: HTMLVideoElement; url: string; gain: GainNode | null; routed: boolean }>();
  private painter = new OverlayPainter();

  /**
   * Keep the overlay videos in step with the playhead. While playing they run
   * on their own and are re-seeked when they drift; when paused they are
   * seeked to the exact frame (preview = export). Their sound goes through
   * the same AudioContext as the rest (volume, track mute).
   */
  private syncOverlayVideos(t: number, playing: boolean): void {
    const doc = useEditor.getState().doc;
    const track = getTrack(doc, 'overlay');
    const want = new Set<string>();
    for (const c of items(doc, 'overlay')) {
      const asset = assetById(doc, c.assetId);
      if (asset?.kind !== 'video') continue;
      const rt = assetRuntime(c.assetId);
      if (!rt?.url || rt.status !== 'ready') continue;
      const end = overlayEnd(c);
      const near = t >= c.start - (playing ? OVERLAY_PREROLL : 0) && t < end;
      if (!near) continue;
      want.add(c.id);
      let m = this.ovVideos.get(c.id);
      if (!m || m.url !== rt.url) {
        if (m) this.dropOverlayVideo(c.id);
        const el = makeVideo();
        el.addEventListener('seeked', () => this.requestDraw());
        el.addEventListener('loadeddata', () => this.requestDraw());
        el.src = rt.url;
        el.load();
        m = { el, url: rt.url, gain: null, routed: false };
        this.ovVideos.set(c.id, m);
      }
      const el = m.el;
      // sound: routed through the AudioContext once it exists (first play)
      if (!m.routed && this.audioCtx && asset.hasAudio) {
        try {
          const node = this.audioCtx.createMediaElementSource(el);
          m.gain = this.audioCtx.createGain();
          node.connect(m.gain).connect(this.audioCtx.destination);
        } catch {
          m.gain = null;
        }
        m.routed = true;
      }
      const vol = track?.muted || !asset.hasAudio ? 0 : c.volume;
      if (m.gain) {
        m.gain.gain.value = vol;
        el.muted = false;
        el.volume = 1;
      } else {
        el.muted = vol <= 0 || !playing;
        el.volume = Math.min(1, Math.max(0, vol));
      }
      const sp = c.speed || 1;
      if (Math.abs(el.playbackRate - sp) > 1e-6) {
        el.preservesPitch = true;
        el.playbackRate = sp;
      }
      if (el.readyState < 1) continue; // metadata not loaded yet: seek once it is
      const active = isOverlayActive(c, t);
      const target = active ? overlaySourceTime(c, t) : c.sourceStart;
      if (playing && active) {
        if (el.paused) {
          if (Math.abs(el.currentTime - target) > 0.04) el.currentTime = target;
          void el.play().catch(() => {});
        } else if (Math.abs(el.currentTime - target) > 0.25) {
          el.currentTime = target;
        }
      } else {
        if (!el.paused) el.pause();
        if (Math.abs(el.currentTime - target) > 0.001 && !el.seeking) el.currentTime = target;
      }
    }
    for (const id of [...this.ovVideos.keys()]) if (!want.has(id)) this.dropOverlayVideo(id);
  }

  private dropOverlayVideo(id: string): void {
    const m = this.ovVideos.get(id);
    if (!m) return;
    m.el.pause();
    m.el.removeAttribute('src');
    m.el.load();
    try {
      m.gain?.disconnect();
    } catch {
      /* already disconnected */
    }
    this.ovVideos.delete(id);
  }

  /** Tests: every overlay video under the paused playhead shows its exact frame. */
  overlaysSettled(): boolean {
    const doc = useEditor.getState().doc;
    const t = usePlayback.getState().time;
    for (const c of items(doc, 'overlay')) {
      if (!isOverlayActive(c, t) || assetById(doc, c.assetId)?.kind !== 'video') continue;
      const el = this.ovVideos.get(c.id)?.el;
      if (!el || el.readyState < 2 || el.seeking || Math.abs(el.currentTime - overlaySourceTime(c, t)) > 0.002) return false;
    }
    return true;
  }

  /** Overlay frames drawn so far (tests). */
  overlayStats(): { drawn: number; tilted: number; videos: number } {
    return { ...this.painter.stats, videos: this.ovVideos.size };
  }

  // ---------- added audio (music track) ----------

  private music = new Map<string, { el: HTMLAudioElement; gain: GainNode | null; url: string }>();
  /** 2.4 D (tests): gains applied to the added audio while playing (timeline time, clip, gain, ducking part). */
  private gainTrace: Array<{ t: number; id: string; g: number; duck: number }> | null = null;

  /** Tests: sound effects started while playing (timeline time of the tick, context time). */
  sfxTrace(on: boolean): Array<{ id: string; t: number; when: number }> {
    const out = this.sfx.trace ?? [];
    this.sfx.trace = on ? [] : null;
    return out;
  }

  traceGains(on: boolean): Array<{ t: number; id: string; g: number; duck: number }> {
    const out = this.gainTrace ?? [];
    this.gainTrace = on ? [] : null;
    return out;
  }

  /**
   * Keep one <audio> per sounding item in step with the timeline: the added
   * audio clips, and the original audio of video clips that was dragged away
   * from its picture on the audio lane (played from the source file).
   */
  private syncMusic(t: number, playing: boolean): void {
    const doc = useEditor.getState().doc;
    this.sfx.sync(doc, t, playing);
    const track = getTrack(doc, 'music');
    const audioTrack = doc.tracks.find((x) => x.kind === 'audio');
    interface Voice {
      id: string;
      url: string | undefined;
      ready: boolean;
      start: number;
      sourceStart: number;
      sourceEnd: number;
      speed: number;
      volume: number;
      fadeIn: number;
      fadeOut: number;
      /** 2.4 D: follows the ducking curve. */
      ducked?: boolean;
    }
    const duck = currentDuck();
    const voices: Voice[] = items(doc, 'music').map((c) => {
      const rt = assetRuntime(c.assetId);
      return { ...c, url: rt?.url, ready: rt?.status === 'ready' && !!rt.url, volume: track?.muted ? 0 : c.volume, ducked: !!duck && isDucked(c) };
    });
    for (const c of mainClips(doc)) {
      if (!c.audioOffset || isImageClip(c) || !this.url) continue;
      voices.push({
        id: `det_${c.id}`,
        url: this.url,
        ready: true,
        start: c.start + c.audioOffset,
        sourceStart: c.sourceStart,
        sourceEnd: c.sourceEnd,
        speed: c.speed || 1,
        volume: audioTrack?.muted ? 0 : c.volume,
        fadeIn: 0,
        fadeOut: 0,
      });
    }
    const alive = new Set(voices.map((c) => c.id));
    for (const [id, m] of this.music) {
      if (!alive.has(id)) {
        m.el.pause();
        m.el.removeAttribute('src');
        this.music.delete(id);
      }
    }
    for (const c of voices) {
      const end = c.start + (c.sourceEnd - c.sourceStart) / c.speed;
      let m = this.music.get(c.id);
      const active = playing && t >= c.start && t < end && c.ready;
      if (!active) {
        if (m && !m.el.paused) m.el.pause();
        continue;
      }
      if (!m || m.url !== c.url) {
        m?.el.pause();
        const el = new Audio();
        el.preload = 'auto';
        el.crossOrigin = 'anonymous';
        el.src = c.url!;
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
        m = { el, gain, url: c.url! };
        this.music.set(c.id, m);
      }
      const local = t - c.start;
      // volume × fades × (2.4 D) ducking curve: the same numbers as the export mix
      const gainOf = (tt: number) => {
        let g = c.volume;
        const lc = tt - c.start;
        if (c.fadeIn > 0 && lc < c.fadeIn) g *= Math.max(0, lc) / c.fadeIn;
        if (c.fadeOut > 0 && end - tt < c.fadeOut) g *= Math.max(0, end - tt) / c.fadeOut;
        if (c.ducked) g *= gainAt(duck, tt);
        return g;
      };
      const g = gainOf(t);
      if (this.gainTrace && playing) this.gainTrace.push({ t, id: c.id, g, duck: c.ducked ? gainAt(duck, t) : 1 });
      if (m.gain && this.audioCtx) {
        const p = m.gain.gain;
        const now = this.audioCtx.currentTime;
        p.cancelScheduledValues(now);
        p.setValueAtTime(m.el.paused ? g : p.value, now);
        p.linearRampToValueAtTime(gainOf(t + GAIN_RAMP), now + GAIN_RAMP);
      } else m.el.volume = Math.min(1, Math.max(0, g));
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
