// Crop geometry shared by the preview and the exporter.
import type { AspectSetting, Clip, CropKeyframe } from './types';
import { clamp } from './timeline';

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Largest rectangle of aspect (aw:ah) that fits in srcW×srcH (zoom 1). */
export function baseCropSize(srcW: number, srcH: number, aw: number, ah: number): { w: number; h: number } {
  const a = aw / ah;
  if (srcW / srcH > a) return { w: srcH * a, h: srcH };
  return { w: srcW, h: srcW / a };
}

/** Crop rectangle in source pixels, centred on (cx, cy) normalised and clamped inside the frame. */
export function cropRect(
  srcW: number,
  srcH: number,
  aspect: Pick<AspectSetting, 'w' | 'h'>,
  zoom: number,
  cx: number,
  cy: number,
): Rect {
  const base = baseCropSize(srcW, srcH, aspect.w, aspect.h);
  const z = clamp(zoom || 1, 1, 8);
  const w = base.w / z;
  const h = base.h / z;
  const x = clamp(cx * srcW - w / 2, 0, srcW - w);
  const y = clamp(cy * srcH - h / 2, 0, srcH - h);
  return { x, y, w, h };
}

/** Linear interpolation over keyframes sorted by t. */
export function interpolateKeyframes(kfs: CropKeyframe[], t: number): { x: number; y: number } | null {
  if (kfs.length === 0) return null;
  if (t <= kfs[0].t) return { x: kfs[0].x, y: kfs[0].y };
  const last = kfs[kfs.length - 1];
  if (t >= last.t) return { x: last.x, y: last.y };
  // binary search
  let lo = 0;
  let hi = kfs.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (kfs[mid].t <= t) lo = mid;
    else hi = mid;
  }
  const a = kfs[lo];
  const b = kfs[hi];
  const span = b.t - a.t;
  const u = span <= 0 ? 1 : (t - a.t) / span;
  return { x: a.x + (b.x - a.x) * u, y: a.y + (b.y - a.y) * u };
}

/** Crop centre for a clip at a given source time. */
export function cropCenter(clip: Clip, sourceTime: number, autoKeyframes: CropKeyframe[] | undefined): { x: number; y: number } {
  switch (clip.crop.mode) {
    case 'center':
      return { x: 0.5, y: 0.5 };
    case 'manual': {
      const m = interpolateKeyframes(clip.crop.keyframes, sourceTime);
      if (m) return m;
      return interpolateKeyframes(autoKeyframes ?? [], sourceTime) ?? { x: 0.5, y: 0.5 };
    }
    case 'track':
    default:
      return interpolateKeyframes(autoKeyframes ?? [], sourceTime) ?? { x: 0.5, y: 0.5 };
  }
}

export type FrameLayout =
  | { kind: 'crop'; src: Rect }
  | { kind: 'fit'; bg: Rect; fg: Rect };

/**
 * Describe how to paint one source frame into an output canvas of outW×outH.
 * - crop: draw src rect stretched to the whole output.
 * - fit: draw `bg` (cover crop of the source) blurred over the output, then the
 *   whole source frame contained inside `fg` (output pixels).
 */
export function frameLayout(
  srcW: number,
  srcH: number,
  aspect: Pick<AspectSetting, 'w' | 'h'>,
  clip: Clip,
  sourceTime: number,
  autoKeyframes: CropKeyframe[] | undefined,
  outW: number,
  outH: number,
): FrameLayout {
  if (clip.crop.mode === 'fit-blur') {
    const bg = cropRect(srcW, srcH, aspect, 1, 0.5, 0.5);
    const z = clamp(clip.crop.zoom || 1, 1, 8);
    const scale = Math.min(outW / srcW, outH / srcH) * z;
    const w = srcW * scale;
    const h = srcH * scale;
    return { kind: 'fit', bg, fg: { x: (outW - w) / 2, y: (outH - h) / 2, w, h } };
  }
  const c = cropCenter(clip, sourceTime, autoKeyframes);
  return { kind: 'crop', src: cropRect(srcW, srcH, aspect, clip.crop.zoom, c.x, c.y) };
}

/** Minimal 2D context surface implemented by both canvas kinds. */
type Ctx2D = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

/**
 * Draw callback with drawImage's 9-argument semantics (source rect in display
 * pixels → destination rect). Lets the preview pass a <video> element and the
 * exporter a Mediabunny VideoSample (which handles rotation itself).
 */
export type DrawFn = (
  ctx: Ctx2D,
  sx: number,
  sy: number,
  sw: number,
  sh: number,
  dx: number,
  dy: number,
  dw: number,
  dh: number,
) => void;

/** Per-clip picture effects (2.3.6): mirror and colour adjustments. */
export interface FrameFx {
  flipH?: boolean;
  adjust?: { brightness: number; contrast: number; saturation: number };
}

/** CSS filter for the colour adjustments ('' when unchanged). */
export function adjustFilter(a: FrameFx['adjust']): string {
  if (!a) return '';
  const parts: string[] = [];
  if (Math.abs(a.brightness - 1) > 1e-3) parts.push(`brightness(${a.brightness.toFixed(3)})`);
  if (Math.abs(a.contrast - 1) > 1e-3) parts.push(`contrast(${a.contrast.toFixed(3)})`);
  if (Math.abs(a.saturation - 1) > 1e-3) parts.push(`saturate(${a.saturation.toFixed(3)})`);
  return parts.join(' ');
}

/** Paint a frame using a layout. */
export function paintFrame(
  ctx: Ctx2D,
  draw: DrawFn,
  layout: FrameLayout,
  outW: number,
  outH: number,
  srcW: number,
  srcH: number,
  fx?: FrameFx,
): void {
  const color = adjustFilter(fx?.adjust);
  ctx.save();
  if (fx?.flipH) {
    ctx.translate(outW, 0);
    ctx.scale(-1, 1);
  }
  if (layout.kind === 'crop') {
    if (color) ctx.filter = color;
    const { x, y, w, h } = layout.src;
    draw(ctx, x, y, w, h, 0, 0, outW, outH);
    ctx.restore();
    return;
  }
  const { bg, fg } = layout;
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, outW, outH);
  ctx.save();
  const blur = Math.max(8, Math.round(Math.min(outW, outH) / 30));
  ctx.filter = `blur(${blur}px) brightness(0.7)${color ? ` ${color}` : ''}`;
  // Overdraw a little so the blurred edges don't fade to transparent.
  const pad = blur * 2;
  draw(ctx, bg.x, bg.y, bg.w, bg.h, -pad, -pad, outW + pad * 2, outH + pad * 2);
  ctx.restore();
  if (color) ctx.filter = color;
  draw(ctx, 0, 0, srcW, srcH, fg.x, fg.y, fg.w, fg.h);
  ctx.restore();
}

/** Round to the nearest even integer (encoders need even dimensions). */
export function even(n: number): number {
  return Math.max(2, Math.round(n / 2) * 2);
}
