// Drawing of overlays on the output frame (preview and export share this):
// image clips and the subtitle cue.
import type { ImageClip, SubtitleStyle } from './types';

export type Ctx2D = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

export const SUBTITLE_FONT = '"Be Vietnam Pro", system-ui, sans-serif';

/** Output-pixel rectangle of an image clip (centre x,y; width w × output width). */
export function imageRect(clip: Pick<ImageClip, 'x' | 'y' | 'w'>, imgW: number, imgH: number, outW: number, outH: number): { x: number; y: number; w: number; h: number } {
  const w = clip.w * outW;
  const h = w * (imgH / Math.max(1, imgW));
  return { x: clip.x * outW - w / 2, y: clip.y * outH - h / 2, w, h };
}

export function drawImageClip(ctx: Ctx2D, img: CanvasImageSource, imgW: number, imgH: number, clip: ImageClip, outW: number, outH: number): void {
  const r = imageRect(clip, imgW, imgH, outW, outH);
  ctx.save();
  ctx.globalAlpha = Math.max(0, Math.min(1, clip.opacity));
  ctx.drawImage(img, r.x, r.y, r.w, r.h);
  ctx.restore();
}

/** Wrap a line to fit maxWidth (measured), keeping explicit line breaks. */
export function layoutLines(ctx: Ctx2D, text: string, maxWidth: number): string[] {
  const out: string[] = [];
  for (const para of text.split('\n')) out.push(...wrapWords(ctx, para.split(/\s+/).filter(Boolean), maxWidth));
  return out;
}

function wrapWords(ctx: Ctx2D, words: string[], maxWidth: number): string[] {
  const out: string[] = [];
  let line = '';
  for (const w of words) {
    const test = line ? `${line} ${w}` : w;
    if (line && ctx.measureText(test).width > maxWidth) {
      out.push(line);
      line = w;
    } else line = test;
  }
  if (line) out.push(line);
  return out;
}

/**
 * 2.4 C — lines of the same count as greedy wrapping, but as even as
 * possible (no single word left alone on the last line).
 */
export function balanceLines(ctx: Ctx2D, para: string, maxWidth: number): string[] {
  const words = para.split(/\s+/).filter(Boolean);
  const greedy = wrapWords(ctx, words, maxWidth);
  if (greedy.length < 2) return greedy;
  let lo = Math.max(...words.map((w) => ctx.measureText(w).width));
  let hi = maxWidth;
  if (lo >= hi) return greedy;
  for (let i = 0; i < 16 && hi - lo > 0.5; i++) {
    const mid = (lo + hi) / 2;
    if (wrapWords(ctx, words, mid).length <= greedy.length) hi = mid;
    else lo = mid;
  }
  return wrapWords(ctx, words, hi);
}

/** Smallest the font may get to keep a line of the cue on one line (× the chosen size). */
export const SUBTITLE_MIN_FIT = 0.75;

/**
 * 2.4 C — font size and lines of a cue: when shrinking the font (down to
 * 75 %) makes each line of the cue fit the width, it shrinks; otherwise the
 * size stays and the long lines wrap evenly. `setSize` sets ctx.font.
 */
export function fitSubtitle(ctx: Ctx2D, text: string, size: number, maxWidth: number, setSize: (s: number) => void): { size: number; lines: string[] } {
  const paras = text.split('\n').map((p) => p.split(/\s+/).filter(Boolean).join(' ')).filter(Boolean);
  setSize(size);
  const widest = Math.max(0, ...paras.map((p) => ctx.measureText(p).width));
  let fit = size;
  // shrink only when that keeps every line on one line; else keep the size and wrap evenly
  if (widest > maxWidth && maxWidth / widest >= SUBTITLE_MIN_FIT) {
    fit = Math.floor((size * maxWidth) / widest);
    setSize(fit);
  }
  const lines: string[] = [];
  for (const p of paras) lines.push(...balanceLines(ctx, p, maxWidth));
  return { size: fit, lines };
}

/** "#RRGGBB" + opacity → rgba() (fallback: semi-transparent black). */
export function rgba(hex: string | undefined, alpha: number): string {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex ?? '');
  if (!m) return `rgba(0,0,0,${alpha})`;
  const v = parseInt(m[1], 16);
  return `rgba(${(v >> 16) & 255},${(v >> 8) & 255},${v & 255},${Math.max(0, Math.min(1, alpha))})`;
}

/** 2.4 E (việc 0): limits of the subtitle centre when dragged on the preview (fractions of the frame). */
export const SUB_POS_MIN = 0.05;
export const SUB_POS_MAX = 0.95;
export const SUB_SIZE_MIN = 0.02;
export const SUB_SIZE_MAX = 0.16;

/** Horizontal centre of the subtitle block (fraction of the width). */
export function subtitlePosX(style: SubtitleStyle): number {
  const x = style.posX;
  return typeof x === 'number' && Number.isFinite(x) ? Math.min(SUB_POS_MAX, Math.max(SUB_POS_MIN, x)) : 0.5;
}

/**
 * Widest a subtitle line may be: 88 % of the width when centred; moved to a
 * side, the block stays inside the frame (symmetric around its centre).
 */
export function subtitleMaxWidth(style: SubtitleStyle, outW: number): number {
  const cx = subtitlePosX(style) * outW;
  return Math.max(outW * 0.3, Math.min(outW * 0.88, 2 * Math.min(cx, outW - cx) - outW * 0.04));
}

export interface SubtitleLayout {
  text: string;
  size: number;
  lines: string[];
  lh: number;
  cx: number;
  cy: number;
  top: number;
  /** Widest line (pixels). */
  blockW: number;
  blockH: number;
  /** Box behind the text (also the drag box on the preview). */
  box: { x: number; y: number; w: number; h: number };
}

/** Where a cue is drawn (shared by the preview, the export and the drag box). Sets ctx.font. */
export function subtitleLayout(ctx: Ctx2D, rawText: string, style: SubtitleStyle, outW: number, outH: number): SubtitleLayout {
  const text = style.uppercase ? rawText.toLocaleUpperCase('vi-VN') : rawText;
  const { size, lines } = fitSubtitle(ctx, text, Math.max(8, Math.round(style.size * outH)), subtitleMaxWidth(style, outW), (s) => {
    ctx.font = `700 ${s}px ${SUBTITLE_FONT}`;
  });
  const lh = size * 1.25;
  const blockH = lh * lines.length;
  const cy = Math.min(outH - blockH / 2 - size * 0.3, Math.max(blockH / 2 + size * 0.3, style.posY * outH));
  const top = cy - blockH / 2;
  const cx = subtitlePosX(style) * outW;
  const blockW = Math.max(0, ...lines.map((l) => ctx.measureText(l).width));
  const pad = size * 0.35;
  return { text, size, lines, lh, cx, cy, top, blockW, blockH, box: { x: cx - blockW / 2 - pad, y: top - pad * 0.6, w: blockW + pad * 2, h: blockH + pad * 1.2 } };
}

export function drawSubtitle(ctx: Ctx2D, rawText: string, style: SubtitleStyle, outW: number, outH: number): void {
  if (!rawText.trim()) return;
  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  const L = subtitleLayout(ctx, rawText, style, outW, outH);
  if (style.box) {
    ctx.fillStyle = rgba(style.boxColor ?? '#000000', style.boxOpacity ?? 0.55);
    roundRect(ctx, L.box.x, L.box.y, L.box.w, L.box.h, L.size * 0.25);
    ctx.fill();
  }
  L.lines.forEach((l, i) => {
    const y = L.top + L.lh * (i + 0.5);
    if (style.outline) {
      ctx.strokeStyle = style.outlineColor ? rgba(style.outlineColor, 0.95) : 'rgba(0,0,0,0.95)';
      ctx.lineWidth = Math.max(2, L.size * 0.16);
      ctx.strokeText(l, L.cx, y);
    }
    ctx.fillStyle = style.color || '#ffffff';
    ctx.fillText(l, L.cx, y);
  });
  ctx.restore();
}

function roundRect(ctx: Ctx2D, x: number, y: number, w: number, h: number, r: number): void {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}
