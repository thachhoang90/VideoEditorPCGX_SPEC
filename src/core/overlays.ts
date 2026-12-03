// Drawing of overlays on the output frame (preview and export share this):
// image clips and the subtitle cue.
import type { ImageClip, SubtitleStyle } from './types';

type Ctx2D = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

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
  for (const para of text.split('\n')) {
    const words = para.split(/\s+/).filter(Boolean);
    let line = '';
    for (const w of words) {
      const test = line ? `${line} ${w}` : w;
      if (line && ctx.measureText(test).width > maxWidth) {
        out.push(line);
        line = w;
      } else line = test;
    }
    if (line) out.push(line);
  }
  return out;
}

/** "#RRGGBB" + opacity → rgba() (fallback: semi-transparent black). */
export function rgba(hex: string | undefined, alpha: number): string {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex ?? '');
  if (!m) return `rgba(0,0,0,${alpha})`;
  const v = parseInt(m[1], 16);
  return `rgba(${(v >> 16) & 255},${(v >> 8) & 255},${v & 255},${Math.max(0, Math.min(1, alpha))})`;
}

export function drawSubtitle(ctx: Ctx2D, rawText: string, style: SubtitleStyle, outW: number, outH: number): void {
  if (!rawText.trim()) return;
  const text = style.uppercase ? rawText.toLocaleUpperCase('vi-VN') : rawText;
  const size = Math.max(8, Math.round(style.size * outH));
  ctx.save();
  ctx.font = `700 ${size}px ${SUBTITLE_FONT}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  const lines = layoutLines(ctx, text, outW * 0.88);
  const lh = size * 1.25;
  const blockH = lh * lines.length;
  const cy = Math.min(outH - blockH / 2 - size * 0.3, Math.max(blockH / 2 + size * 0.3, style.posY * outH));
  const top = cy - blockH / 2;
  if (style.box) {
    const wMax = Math.max(...lines.map((l) => ctx.measureText(l).width));
    const pad = size * 0.35;
    ctx.fillStyle = rgba(style.boxColor ?? '#000000', style.boxOpacity ?? 0.55);
    const bx = outW / 2 - wMax / 2 - pad;
    const by = top - pad * 0.6;
    const bw = wMax + pad * 2;
    const bh = blockH + pad * 1.2;
    roundRect(ctx, bx, by, bw, bh, size * 0.25);
    ctx.fill();
  }
  lines.forEach((l, i) => {
    const y = top + lh * (i + 0.5);
    if (style.outline) {
      ctx.strokeStyle = style.outlineColor ? rgba(style.outlineColor, 0.95) : 'rgba(0,0,0,0.95)';
      ctx.lineWidth = Math.max(2, size * 0.16);
      ctx.strokeText(l, outW / 2, y);
    }
    ctx.fillStyle = style.color || '#ffffff';
    ctx.fillText(l, outW / 2, y);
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
