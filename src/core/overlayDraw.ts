// 2.4 — drawing of "Video phủ" overlays. The preview (main thread) and the
// export worker call the same painter, so what is previewed is what is
// exported. Sizes are relative to the target canvas (preview canvases are
// smaller than the export frame; everything scales).
//
// Steps for one overlay:
// 1. card: frame (macOS window / phone / none) + the picture clipped to its
//    rounded rectangle + border, on an offscreen canvas, unrotated;
// 2. 3D tilt (optional): the card is warped with a perspective projection,
//    approximated by a grid of affine triangles (Canvas 2D has no
//    perspective); the warp is done at full opacity so seams never show;
// 3. the card (or its warp) is drawn on the frame: position, rotation,
//    opacity and drop shadow.
import type { OverlayClip, OverlayPose } from './types';
import { cardLayout, makeProjector, poseAt, tiltGrid, triangleAffine, type CardLayout, type Pt } from './overlay';
import { SUBTITLE_FONT } from './overlays';

type Ctx2D = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

/** Draws the picture into a rectangle of the card. */
export type OverlayPicture = (ctx: OffscreenCanvasRenderingContext2D, dx: number, dy: number, dw: number, dh: number) => void;

function roundRectPath(ctx: Ctx2D, x: number, y: number, w: number, h: number, r: number): void {
  const rr = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

function ensure(c: OffscreenCanvas | null, w: number, h: number): OffscreenCanvas {
  const W = Math.max(1, Math.ceil(w));
  const H = Math.max(1, Math.ceil(h));
  if (!c) return new OffscreenCanvas(W, H);
  if (c.width !== W || c.height !== H) {
    c.width = W;
    c.height = H;
  }
  return c;
}

export interface OverlayPaintStats {
  drawn: number;
  tilted: number;
}

export class OverlayPainter {
  private card: OffscreenCanvas | null = null;
  private warp: OffscreenCanvas | null = null;
  readonly stats: OverlayPaintStats = { drawn: 0, tilted: 0 };

  /**
   * Draw overlay `c` at `local` seconds from its start onto ctx (a W × H
   * frame). srcW / srcH: picture size; picture: draws it (null = not
   * decoded yet: a dark placeholder keeps the layout).
   */
  paint(ctx: Ctx2D, c: OverlayClip, local: number, srcW: number, srcH: number, picture: OverlayPicture | null, W: number, H: number): void {
    const pose = poseAt(c, local);
    this.paintPose(ctx, c, pose, srcW, srcH, picture, W, H);
  }

  paintPose(ctx: Ctx2D, c: OverlayClip, pose: OverlayPose, srcW: number, srcH: number, picture: OverlayPicture | null, W: number, H: number): void {
    if (pose.opacity <= 0.001 || pose.w <= 0.001) return;
    const L = cardLayout(c.frame, c.radius, pose.w * W, srcW, srcH);
    if (L.cardW < 1 || L.cardH < 1) return;
    // the card is drawn at integer size; its layout is scaled to it
    const card = (this.card = ensure(this.card, L.cardW, L.cardH));
    const cctx = card.getContext('2d')!;
    cctx.setTransform(1, 0, 0, 1, 0, 0);
    cctx.clearRect(0, 0, card.width, card.height);
    cctx.imageSmoothingQuality = 'high';
    drawCard(cctx, c, L, picture, W);

    const grid = tiltGrid(c.tiltX, c.tiltY);
    let img: OffscreenCanvas = card;
    let ox = -L.cardW / 2;
    let oy = -L.cardH / 2;
    if (grid) {
      const w = this.warpCard(card, L, c.tiltX, c.tiltY, grid);
      img = w.canvas;
      ox = w.ox;
      oy = w.oy;
      this.stats.tilted++;
    }
    const s = Math.min(1, Math.max(0, c.shadow));
    ctx.save();
    ctx.translate(pose.x * W, pose.y * H);
    if (pose.rotation) ctx.rotate((pose.rotation * Math.PI) / 180);
    ctx.globalAlpha = Math.min(1, Math.max(0, pose.opacity));
    if (s > 0) {
      // canvas shadows ignore the transform: given in target pixels
      ctx.shadowColor = `rgba(0,0,0,${(0.2 + 0.5 * s).toFixed(3)})`;
      ctx.shadowBlur = s * 0.045 * W;
      ctx.shadowOffsetX = 0;
      ctx.shadowOffsetY = s * 0.018 * W;
    }
    ctx.drawImage(img, ox, oy);
    ctx.restore();
    this.stats.drawn++;
  }

  /** Perspective warp of the card into `warp`; returns where its top-left goes (relative to the card centre). */
  private warpCard(card: OffscreenCanvas, L: CardLayout, tiltX: number, tiltY: number, n: number): { canvas: OffscreenCanvas; ox: number; oy: number } {
    const cw = L.cardW;
    const ch = L.cardH;
    const proj = makeProjector(cw, ch, tiltX, tiltY);
    // projected grid points (relative to the centre)
    const P: Pt[][] = [];
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (let j = 0; j <= n; j++) {
      const row: Pt[] = [];
      for (let i = 0; i <= n; i++) {
        const p = proj((i / n - 0.5) * cw, (j / n - 0.5) * ch);
        row.push(p);
        minX = Math.min(minX, p.x);
        minY = Math.min(minY, p.y);
        maxX = Math.max(maxX, p.x);
        maxY = Math.max(maxY, p.y);
      }
      P.push(row);
    }
    const pad = 2;
    const ox = Math.floor(minX) - pad;
    const oy = Math.floor(minY) - pad;
    const warp = (this.warp = ensure(this.warp, Math.ceil(maxX) - ox + pad, Math.ceil(maxY) - oy + pad));
    const w = warp.getContext('2d')!;
    w.setTransform(1, 0, 0, 1, 0, 0);
    w.clearRect(0, 0, warp.width, warp.height);
    w.imageSmoothingQuality = 'high';
    const src = (i: number, j: number): Pt => ({ x: (i / n) * cw, y: (j / n) * ch });
    const dst = (i: number, j: number): Pt => ({ x: P[j][i].x - ox, y: P[j][i].y - oy });
    const tri = (a: [number, number], b: [number, number], c: [number, number]) => {
      const s0 = src(a[0], a[1]);
      const s1 = src(b[0], b[1]);
      const s2 = src(c[0], c[1]);
      const d0 = dst(a[0], a[1]);
      const d1 = dst(b[0], b[1]);
      const d2 = dst(c[0], c[1]);
      const m = triangleAffine(s0, s1, s2, d0, d1, d2);
      if (!m) return;
      // clip to the destination triangle, grown by ~0.7 px so neighbours overlap (no hairline seams)
      const cx = (d0.x + d1.x + d2.x) / 3;
      const cy = (d0.y + d1.y + d2.y) / 3;
      const grow = (p: Pt): Pt => {
        const dx = p.x - cx;
        const dy = p.y - cy;
        const len = Math.hypot(dx, dy) || 1;
        return { x: p.x + (dx / len) * 0.7, y: p.y + (dy / len) * 0.7 };
      };
      const g0 = grow(d0);
      const g1 = grow(d1);
      const g2 = grow(d2);
      w.save();
      w.beginPath();
      w.moveTo(g0.x, g0.y);
      w.lineTo(g1.x, g1.y);
      w.lineTo(g2.x, g2.y);
      w.closePath();
      w.clip();
      w.setTransform(m[0], m[1], m[2], m[3], m[4], m[5]);
      // only the source cell (+1 px) is drawn
      const sx = Math.max(0, Math.floor(Math.min(s0.x, s1.x, s2.x)) - 1);
      const sy = Math.max(0, Math.floor(Math.min(s0.y, s1.y, s2.y)) - 1);
      const ex = Math.min(card.width, Math.ceil(Math.max(s0.x, s1.x, s2.x)) + 1);
      const ey = Math.min(card.height, Math.ceil(Math.max(s0.y, s1.y, s2.y)) + 1);
      if (ex > sx && ey > sy) w.drawImage(card, sx, sy, ex - sx, ey - sy, sx, sy, ex - sx, ey - sy);
      w.restore();
    };
    for (let j = 0; j < n; j++) {
      for (let i = 0; i < n; i++) {
        tri([i, j], [i + 1, j], [i, j + 1]);
        tri([i + 1, j], [i + 1, j + 1], [i, j + 1]);
      }
    }
    return { canvas: warp, ox, oy };
  }
}

/** Frame + picture + border on the card canvas (origin = card top-left). W = target frame width. */
function drawCard(ctx: OffscreenCanvasRenderingContext2D, c: OverlayClip, L: CardLayout, picture: OverlayPicture | null, W: number): void {
  const { cardW, cardH, content } = L;
  const placeholder = () => {
    ctx.fillStyle = '#1b1d24';
    ctx.fillRect(content.x, content.y, content.w, content.h);
  };
  if (c.frame === 'mac') {
    const dark = c.frameTheme !== 'light';
    roundRectPath(ctx, 0, 0, cardW, cardH, L.outerR);
    ctx.fillStyle = dark ? '#2a2b31' : '#e9e9ec';
    ctx.fill();
    ctx.save();
    roundRectPath(ctx, 0, 0, cardW, cardH, L.outerR);
    ctx.clip();
    if (picture) picture(ctx, content.x, content.y, content.w, content.h);
    else placeholder();
    ctx.restore();
    // title bar: 3 dots + title + hairline
    const bar = L.bar;
    const r = bar * 0.17;
    const colors = ['#ff5f57', '#febc2e', '#28c840'];
    colors.forEach((col, i) => {
      ctx.beginPath();
      ctx.arc(bar * 0.55 + i * r * 3.1, bar / 2, r, 0, Math.PI * 2);
      ctx.fillStyle = col;
      ctx.fill();
    });
    if (c.frameTitle) {
      ctx.fillStyle = dark ? 'rgba(255,255,255,0.78)' : 'rgba(0,0,0,0.7)';
      ctx.font = `600 ${Math.max(6, Math.round(bar * 0.38))}px ${SUBTITLE_FONT}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const maxW = cardW - bar * 4;
      let t = c.frameTitle;
      while (t.length > 1 && ctx.measureText(t).width > maxW) t = t.slice(0, -2) + '…';
      ctx.fillText(t, cardW / 2, bar / 2 + bar * 0.02);
    }
    ctx.fillStyle = dark ? 'rgba(0,0,0,0.45)' : 'rgba(0,0,0,0.12)';
    ctx.fillRect(0, bar - Math.max(1, bar * 0.02), cardW, Math.max(1, bar * 0.02));
  } else if (c.frame === 'phone') {
    roundRectPath(ctx, 0, 0, cardW, cardH, L.outerR);
    ctx.fillStyle = '#0c0c0e';
    ctx.fill();
    // metal edge
    ctx.lineWidth = Math.max(1, cardW * 0.008);
    ctx.strokeStyle = '#4a4b52';
    roundRectPath(ctx, ctx.lineWidth / 2, ctx.lineWidth / 2, cardW - ctx.lineWidth, cardH - ctx.lineWidth, L.outerR - ctx.lineWidth / 2);
    ctx.stroke();
    ctx.save();
    roundRectPath(ctx, content.x, content.y, content.w, content.h, L.innerR);
    ctx.clip();
    if (picture) picture(ctx, content.x, content.y, content.w, content.h);
    else placeholder();
    ctx.restore();
    // camera island on the short top edge (or left edge when the phone lies down)
    const portrait = content.h >= content.w;
    const short = Math.min(content.w, content.h);
    const iw = short * 0.3;
    const ih = short * 0.085;
    ctx.fillStyle = '#000';
    if (portrait) roundRectPath(ctx, cardW / 2 - iw / 2, content.y + ih * 0.45, iw, ih, ih / 2);
    else roundRectPath(ctx, content.x + ih * 0.45, cardH / 2 - iw / 2, ih, iw, ih / 2);
    ctx.fill();
  } else {
    ctx.save();
    roundRectPath(ctx, 0, 0, cardW, cardH, L.outerR);
    ctx.clip();
    if (picture) picture(ctx, 0, 0, cardW, cardH);
    else placeholder();
    ctx.restore();
  }
  const bw = Math.max(0, c.border) * W;
  if (bw >= 0.5) {
    ctx.lineWidth = bw;
    ctx.strokeStyle = c.borderColor || '#ffffff';
    roundRectPath(ctx, bw / 2, bw / 2, cardW - bw, cardH - bw, Math.max(0, L.outerR - bw / 2));
    ctx.stroke();
  }
}
