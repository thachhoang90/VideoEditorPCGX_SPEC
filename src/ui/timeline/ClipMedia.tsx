// Thumbnail strip and waveform painted for the visible part of a clip only
// (a 2-hour clip zoomed in would exceed canvas size limits otherwise).
import { useEffect, useRef } from 'react';
import type { Clip } from '../../core/types';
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
      const srcT = clip.sourceStart + Math.min(dur, Math.max(0, (x + Math.min(tw, width) / 2) / pps));
      const idx = Math.min(images.length - 1, Math.max(0, Math.round(srcT / thumbs.interval)));
      const img = nearestLoaded(images, idx);
      if (img) ctx.drawImage(img, x - x0, 0, tw, height);
    }
  }, [thumbs, thumbCount, ver, x0, w, height, pps, clip.sourceStart, clip.sourceEnd]);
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
      const t0 = clip.sourceStart + (x0 + x) / pps;
      const t1 = clip.sourceStart + (x0 + x + 1) / pps;
      const i0 = Math.floor(t0 * audio.rate);
      const i1 = Math.max(i0 + 1, Math.floor(t1 * audio.rate));
      let m = 0;
      for (let i = i0; i < i1 && i < peaks.length; i++) if (peaks[i] > m) m = peaks[i];
      const hh = (m / 255) * (height - 4) * 0.5;
      ctx.fillRect(x, mid - hh, 1, Math.max(1, hh * 2));
    }
  }, [audio, x0, w, height, pps, clip.sourceStart, clip.sourceEnd]);
  if (!audio) return null;
  return <canvas ref={ref} style={{ position: 'absolute', left: x0, top: 0, width: w, height }} />;
}
