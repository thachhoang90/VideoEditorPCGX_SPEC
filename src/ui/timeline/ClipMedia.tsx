// Thumbnail strip and waveform painted for the visible part of a clip only
// (a 2-hour clip zoomed in would exceed canvas size limits otherwise).
import { useEffect, useRef } from 'react';
import type { AudioClip, Clip, SfxClip } from '../../core/types';
import { sfxClipSamples } from '../../audio/sfxRender';
import { userPcm } from '../../state/soundActions';
import { PEAK_RATE } from '../../media/assets';
import { useEditor } from '../../state/store';
import { getThumbImages, getAudioArrays, useMediaVersion } from '../mediaCache';

interface Props {
  clip: Clip;
  left: number;
  width: number;
  height: number;
  view: { left: number; width: number };
  pps: number;
}

function visibleSpan(left: number, width: number, view: { left: number; width: number }) {
  const a = Math.max(left, view.left - 20);
  const b = Math.min(left + width, view.left + view.width + 20);
  return { x0: a - left, w: Math.max(0, b - a) };
}

export function ClipThumbs({ clip, left, width, height, view, pps }: Props) {
  const ref = useRef<HTMLCanvasElement>(null);
  const thumbs = useEditor((s) => s.analysis?.thumbs);
  const thumbCount = thumbs?.images.filter(Boolean).length ?? 0;
  const ver = useMediaVersion((s) => s.v);
  const { x0, w } = visibleSpan(left, width, view);
  useEffect(() => {
    const c = ref.current;
    if (!c || !thumbs || w <= 0) return;
    const dpr = window.devicePixelRatio || 1;
    c.width = Math.round(w * dpr);
    c.height = Math.round(height * dpr);
    const ctx = c.getContext('2d')!;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, height);
    const images = getThumbImages(thumbs);
    const tw = (thumbs.width / thumbs.height) * height;
    // Draw one thumbnail every `tw` px, sampling the source time at that x.
    const startX = Math.floor(x0 / tw) * tw;
    for (let x = startX; x < x0 + w; x += tw) {
      const dur = clip.sourceEnd - clip.sourceStart;
      const sp = clip.speed || 1;
      const srcT = clip.sourceStart + Math.min(dur, Math.max(0, ((x + Math.min(tw, width) / 2) / pps) * sp));
      const idx = Math.min(images.length - 1, Math.max(0, Math.round(srcT / thumbs.interval)));
      const img = nearestLoaded(images, idx);
      if (img) ctx.drawImage(img, x - x0, 0, tw, height);
    }
  }, [thumbs, thumbCount, ver, x0, w, height, pps, clip.sourceStart, clip.sourceEnd, clip.speed, width]);
  if (!thumbs) return null;
  return <canvas ref={ref} style={{ left: x0, width: w, height, opacity: 0.85 }} />;
}

function nearestLoaded(images: (HTMLImageElement | null)[], idx: number): HTMLImageElement | null {
  for (let d = 0; d < 8; d++) {
    const a = images[idx - d];
    if (a && a.complete && a.naturalWidth) return a;
    const b = images[idx + d];
    if (b && b.complete && b.naturalWidth) return b;
  }
  return null;
}

export function ClipWave({ clip, left, width, height, view, pps }: Props) {
  const ref = useRef<HTMLCanvasElement>(null);
  const audio = useEditor((s) => s.analysis?.audio);
  const { x0, w } = visibleSpan(left, width, view);
  useEffect(() => {
    const c = ref.current;
    if (!c || !audio || w <= 0) return;
    const { peaks } = getAudioArrays(audio);
    const dpr = window.devicePixelRatio || 1;
    c.width = Math.round(w * dpr);
    c.height = Math.round(height * dpr);
    const ctx = c.getContext('2d')!;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, height);
    ctx.fillStyle = '#3fd1b8';
    const mid = height / 2;
    for (let x = 0; x < w; x++) {
      const sp = clip.speed || 1;
      const t0 = clip.sourceStart + ((x0 + x) / pps) * sp;
      const t1 = clip.sourceStart + ((x0 + x + 1) / pps) * sp;
      const i0 = Math.floor(t0 * audio.rate);
      const i1 = Math.max(i0 + 1, Math.floor(t1 * audio.rate));
      let m = 0;
      for (let i = i0; i < i1 && i < peaks.length; i++) if (peaks[i] > m) m = peaks[i];
      const hh = (m / 255) * (height - 4) * 0.5;
      ctx.fillRect(x, mid - hh, 1, Math.max(1, hh * 2));
    }
  }, [audio, x0, w, height, pps, clip.sourceStart, clip.sourceEnd, clip.speed]);
  if (!audio) return null;
  return <canvas ref={ref} style={{ position: 'absolute', left: x0, top: 0, width: w, height }} />;
}

/** Waveform of an added-audio clip from the asset's precomputed peaks. */
export function MusicWave({ clip, peaks, left, width, height, view, pps }: { clip: AudioClip; peaks: Uint8Array; left: number; width: number; height: number; view: { left: number; width: number }; pps: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const { x0, w } = visibleSpan(left, width, view);
  useEffect(() => {
    const c = ref.current;
    if (!c || w <= 0) return;
    const dpr = window.devicePixelRatio || 1;
    c.width = Math.round(w * dpr);
    c.height = Math.round(height * dpr);
    const ctx = c.getContext('2d')!;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, height);
    ctx.fillStyle = 'rgba(255,255,255,0.55)';
    const mid = height / 2;
    const sp = clip.speed || 1;
    for (let x = 0; x < w; x++) {
      const t0 = clip.sourceStart + ((x0 + x) / pps) * sp;
      const t1 = clip.sourceStart + ((x0 + x + 1) / pps) * sp;
      const i0 = Math.floor(t0 * PEAK_RATE);
      const i1 = Math.max(i0 + 1, Math.floor(t1 * PEAK_RATE));
      let m = 0;
      for (let i = i0; i < i1 && i < peaks.length; i++) if (peaks[i] > m) m = peaks[i];
      const hh = (m / 255) * (height - 4) * 0.5 * Math.min(2, clip.volume);
      ctx.fillRect(x, mid - hh, 1, Math.max(1, hh * 2));
    }
  }, [peaks, x0, w, height, pps, clip.sourceStart, clip.speed, clip.volume]);
  return <canvas ref={ref} style={{ position: 'absolute', left: x0, top: 0, width: w, height }} />;
}

/**
 * 2.4 D: ducking curve over a music clip: a line at the top = untouched,
 * lower = music lowered under the voice (scale: the project's depth = 70 % of
 * the clip height). Painted for the visible part only.
 */
export function DuckLine({ clip, curve, depthDb, left, width, height, view, pps }: { clip: AudioClip; curve: { rate: number; db: Float32Array }; depthDb: number; left: number; width: number; height: number; view: { left: number; width: number }; pps: number }) {
  const { x0, w } = visibleSpan(left, width, view);
  if (w <= 0) return null;
  const top = 3;
  const span = (height - 8) * 0.7;
  const scale = span / Math.max(1, Math.abs(depthDb));
  const pts: string[] = [];
  let low = 0;
  for (let x = 0; x <= w; x += 2) {
    const t = clip.start + (x0 + x) / pps;
    const i = Math.min(curve.db.length - 1, Math.max(0, Math.round(t * curve.rate)));
    const db = curve.db[i] ?? 0;
    if (db < low) low = db;
    pts.push(`${x},${(top + -db * scale).toFixed(1)}`);
  }
  return (
    <svg className="duck-line" style={{ position: 'absolute', left: x0, top: 0, width: w, height, pointerEvents: 'none' }} data-testid="duck-line" data-low={low.toFixed(1)}>
      <polyline points={pts.join(' ')} fill="none" stroke="#f5c542" strokeWidth={1.5} />
    </svg>
  );
}

// 2.4 D: outline of a sound effect clip (the same samples the preview and the export play)
const sfxPeaks = new Map<string, Float32Array>();
const SFX_VIEW_RATE = 8000;
const SFX_BINS_PER_S = 200;

function peaksOf(clip: SfxClip): Float32Array | null {
  const key = `${JSON.stringify(clip.sound)}|${clip.offset}|${clip.duration}`;
  let p = sfxPeaks.get(key);
  if (p) return p;
  const x = sfxClipSamples({ ...clip, volume: 1 }, SFX_VIEW_RATE, userPcm);
  if (!x) return null;
  const per = SFX_VIEW_RATE / SFX_BINS_PER_S;
  p = new Float32Array(Math.ceil(x.length / per));
  for (let i = 0; i < x.length; i++) {
    const v = Math.abs(x[i]);
    const b = Math.floor(i / per);
    if (v > p[b]) p[b] = v;
  }
  if (sfxPeaks.size > 300) sfxPeaks.delete(sfxPeaks.keys().next().value as string);
  sfxPeaks.set(key, p);
  return p;
}

export function SfxWave({ clip, width, height }: { clip: SfxClip; width: number; height: number }) {
  const peaks = peaksOf(clip);
  if (!peaks || width < 6) return null;
  const mid = height / 2;
  const amp = (height / 2 - 3) * Math.min(1.4, Math.max(0.35, clip.volume)) / 0.708;
  const n = Math.max(2, Math.min(400, Math.round(width / 2)));
  let d = `M0,${mid}`;
  const up: string[] = [];
  for (let k = 0; k < n; k++) {
    const b = Math.min(peaks.length - 1, Math.floor((k / n) * peaks.length));
    const y = Math.min(mid - 1, peaks[b] * amp);
    up.push(`${((k / (n - 1)) * width).toFixed(1)},${(mid - y).toFixed(1)}`);
  }
  d += ` L${up.join(' L')}`;
  for (let k = n - 1; k >= 0; k--) {
    const b = Math.min(peaks.length - 1, Math.floor((k / n) * peaks.length));
    const y = Math.min(mid - 1, peaks[b] * amp);
    d += ` L${((k / (n - 1)) * width).toFixed(1)},${(mid + y).toFixed(1)}`;
  }
  return (
    <svg className="sfx-wave" style={{ position: 'absolute', left: 0, top: 0, width, height, pointerEvents: 'none' }} aria-hidden>
      <path d={`${d} Z`} />
    </svg>
  );
}
