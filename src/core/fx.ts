// 2.3.8 picture effects shared by the preview and the exporter: zoom / shake
// over a clip (Clip.fx) and the timing of a transition into a clip
// (Clip.transitionIn). The pixels of a transition are drawn by
// media/transitions.ts; this file only holds the maths.
import type { Clip, ClipMotionFx, ClipTransition } from './types';
import type { FrameLayout, Rect } from './crop';
import { clipDuration, clipEnd, isImageClip } from './timeline';

export function smoothstep(x: number): number {
  const t = Math.min(1, Math.max(0, x));
  return t * t * (3 - 2 * t);
}

/** Extra magnification of a clip at position u (0..1 of its length), eased. */
export function fxZoomAt(fx: ClipMotionFx | undefined, u: number): number {
  if (!fx) return 1;
  if (fx.zoomFrom === fx.zoomTo) return fx.zoomFrom;
  return fx.zoomFrom + (fx.zoomTo - fx.zoomFrom) * smoothstep(u);
}

/** Shake offset at clip time t (s), as a fraction of the output width / height. Deterministic. */
export function shakeAt(fx: ClipMotionFx | undefined, t: number): { dx: number; dy: number } {
  const a = (fx?.shake ?? 0) / 100;
  if (!a) return { dx: 0, dy: 0 };
  // a few incommensurate sines ≈ hand-held jitter, no randomness (preview = export)
  const dx = a * (0.6 * Math.sin(t * 23.1) + 0.3 * Math.sin(t * 41.7 + 1.3) + 0.1 * Math.sin(t * 67.3 + 2.1));
  const dy = a * (0.6 * Math.sin(t * 19.3 + 0.7) + 0.3 * Math.sin(t * 37.9 + 2.9) + 0.1 * Math.sin(t * 71.1 + 0.4));
  return { dx, dy };
}

/** Progress (0..1) of a clip's transition at clip-local time t, or null outside it. */
export function transitionProgress(tr: ClipTransition | undefined, t: number): number | null {
  if (!tr || tr.dur <= 0 || t < 0 || t >= tr.dur) return null;
  return t / tr.dur;
}

/** The "zoom" transition: the new clip punches in from 115 % to 100 % (ease-out). */
export function transitionZoom(tr: ClipTransition | undefined, t: number): number {
  const p = transitionProgress(tr, t);
  if (p === null || tr!.kind !== 'zoom') return 1;
  const e = 1 - (1 - p) ** 3;
  return 1.15 - 0.15 * e;
}

/** Does clip `i` take a transition from clip `i-1` (back to back on the timeline)? */
export function hasIncomingTransition(clips: Clip[], i: number): boolean {
  const c = clips[i];
  const prev = clips[i - 1];
  return !!c?.transitionIn && !!prev && Math.abs(c.start - clipEnd(prev)) < 0.02;
}

/** The clip after `i` will need the last frame of `i` (it starts a transition right after it). */
export function needsCapture(clips: Clip[], i: number): boolean {
  return hasIncomingTransition(clips, i + 1);
}

/** Magnify a layout by z about its centre and shift it (fractions of the output size). */
export function applyMotion(layout: FrameLayout, z: number, off: { dx: number; dy: number }, outW: number, outH: number, srcW: number, srcH: number): FrameLayout {
  if (Math.abs(z - 1) < 1e-4 && !off.dx && !off.dy) return layout;
  if (layout.kind === 'crop') {
    const r = layout.src;
    const w = r.w / z;
    const h = r.h / z;
    const cx = r.x + r.w / 2 + off.dx * w;
    const cy = r.y + r.h / 2 + off.dy * h;
    const src: Rect = { x: Math.min(srcW - w, Math.max(0, cx - w / 2)), y: Math.min(srcH - h, Math.max(0, cy - h / 2)), w, h };
    return { kind: 'crop', src };
  }
  const f = layout.fg;
  const w = f.w * z;
  const h = f.h * z;
  const cx = f.x + f.w / 2 + off.dx * outW;
  const cy = f.y + f.h / 2 + off.dy * outH;
  return { kind: 'fit', bg: layout.bg, fg: { x: cx - w / 2, y: cy - h / 2, w, h } };
}

/** Layout of a clip at clip-local time t with its zoom / shake and a zoom transition. */
export function motionLayout(layout: FrameLayout, clip: Clip, t: number, outW: number, outH: number, srcW: number, srcH: number): FrameLayout {
  const d = clipDuration(clip);
  const z = fxZoomAt(clip.fx, d > 0 ? t / d : 0) * transitionZoom(clip.transitionIn, t);
  return applyMotion(layout, z, shakeAt(clip.fx, t), outW, outH, srcW, srcH);
}

export const TRANSITION_LABEL: Record<ClipTransition['kind'], string> = {
  morph: 'Morph cut (nội suy chuyển động)',
  dissolve: 'Hòa trộn (dissolve)',
  fade: 'Mờ qua đen',
  flash: 'Lóe sáng (qua trắng)',
  blur: 'Làm mờ',
  zoom: 'Zoom nhảy vào',
  whip: 'Lướt nhanh (whip)',
};

/** A sensible default length per transition kind (s). */
export function defaultTransitionDur(kind: ClipTransition['kind']): number {
  return kind === 'morph' ? 0.24 : kind === 'flash' ? 0.2 : kind === 'zoom' ? 0.3 : kind === 'whip' ? 0.3 : kind === 'fade' ? 0.5 : 0.35;
}

export function canTakeTransition(c: Clip): boolean {
  return !isImageClip(c) || !!c.assetId;
}
