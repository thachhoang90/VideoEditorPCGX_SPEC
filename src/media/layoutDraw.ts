// 2.4 C — draws a layout state (src/graphics/layout.ts) on the picture of the
// main video, before the overlays, subtitles and graphics: the preview
// (player.ts) and the export worker call the same function, so the preview
// and the file look the same. Everything is a function of the state (no
// clock, no randomness).
import type { LayoutState } from '../graphics/layoutState';

type Ctx = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

export class LayoutPainter {
  private scratch: OffscreenCanvas | null = null;
  private sctx: OffscreenCanvasRenderingContext2D | null = null;
  private small: OffscreenCanvas | null = null;
  private smallCtx: OffscreenCanvasRenderingContext2D | null = null;
  /** Frames drawn with a layout (tests). */
  readonly stats = { frames: 0 };

  private copy(ctx: Ctx, W: number, H: number): OffscreenCanvas {
    if (!this.scratch || this.scratch.width !== W || this.scratch.height !== H) {
      this.scratch = new OffscreenCanvas(W, H);
      this.sctx = this.scratch.getContext('2d')!;
    }
    this.sctx!.clearRect(0, 0, W, H);
    this.sctx!.drawImage(ctx.canvas as CanvasImageSource, 0, 0);
    return this.scratch;
  }

  /** Apply the layout to the W × H canvas of `ctx` (no-op when nothing is active). */
  paint(ctx: Ctx, st: LayoutState, W: number, H: number): void {
    const active = st.zoom > 1.0005 || st.blur > 0.05 || st.dim > 0.002 || (st.split && st.split.p > 0.001) || (st.full && st.full.p > 0.001);
    if (!active) return;
    this.stats.frames++;
    const k = W / 1080;
    ctx.save();
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    ctx.filter = 'none';
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    if (st.zoom > 1.0005) {
      const src = this.copy(ctx, W, H);
      const sw = W / st.zoom;
      const sh = H / st.zoom;
      ctx.drawImage(src, (W - sw) * st.ax, (H - sh) * st.ay, sw, sh, 0, 0, W, H);
    }
    const sp = st.split && st.split.p > 0.001 ? st.split : null;
    if (sp) {
      const src = this.copy(ctx, W, H);
      // background: gradient, faded in with the card
      ctx.globalAlpha = sp.p;
      const g = ctx.createLinearGradient(0, 0, 0, H);
      g.addColorStop(0, sp.from);
      g.addColorStop(1, sp.to);
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, W, H);
      ctx.globalAlpha = 1;
      // the video shrinks from the full frame into its card
      const m = 0.035 * H;
      const tw = sp.cw * W;
      const th = sp.ch * H;
      const tx = (W - tw) / 2;
      const ty = sp.pos === 'top' ? m : H - th - m;
      const lerp = (a: number, b: number) => a + (b - a) * sp.p;
      const dx = lerp(0, tx);
      const dy = lerp(0, ty);
      const dw = lerp(W, tw);
      const dh = lerp(H, th);
      // part of the frame shown: same aspect as the card, centred on focusY
      const aspect = dw / dh;
      let sw = W;
      let sh = W / aspect;
      if (sh > H) {
        sh = H;
        sw = H * aspect;
      }
      const sx = (W - sw) / 2;
      const sy = Math.min(H - sh, Math.max(0, sp.focusY * H - sh / 2));
      const r = sp.radius * k * sp.p;
      ctx.save();
      ctx.shadowColor = 'rgba(0,0,0,0.35)';
      ctx.shadowBlur = 40 * k * sp.p;
      ctx.shadowOffsetY = 14 * k * sp.p;
      ctx.beginPath();
      ctx.roundRect(dx, dy, dw, dh, r);
      ctx.fillStyle = '#000';
      ctx.fill();
      ctx.restore();
      ctx.save();
      ctx.beginPath();
      ctx.roundRect(dx, dy, dw, dh, r);
      ctx.clip();
      ctx.drawImage(src, sx, sy, sw, sh, dx, dy, dw, dh);
      ctx.restore();
    }
    if (st.blur > 0.05) {
      const src = this.copy(ctx, W, H);
      // a strong blur is done on a smaller copy then scaled back (4× faster for
      // the same look); the factor follows the blur in stage px, so the preview
      // and the export (other canvas sizes) pick the same one
      const d = st.blur >= 8 ? 4 : st.blur >= 4 ? 2 : 1;
      const sw = Math.max(1, Math.ceil(W / d));
      const sh = Math.max(1, Math.ceil(H / d));
      if (!this.small || this.small.width !== sw || this.small.height !== sh) {
        this.small = new OffscreenCanvas(sw, sh);
        this.smallCtx = this.small.getContext('2d')!;
      }
      const sc = this.smallCtx!;
      const b = (st.blur * k) / d;
      // drawn a little larger so the blurred edges stay opaque
      const pad = Math.ceil(b * 2);
      sc.clearRect(0, 0, sw, sh);
      sc.imageSmoothingEnabled = true;
      sc.imageSmoothingQuality = 'medium';
      sc.filter = `blur(${b.toFixed(2)}px)`;
      sc.drawImage(src, -pad, -pad, sw + pad * 2, sh + pad * 2);
      sc.filter = 'none';
      ctx.imageSmoothingQuality = 'low';
      ctx.drawImage(this.small, 0, 0, sw, sh, 0, 0, W, H);
      ctx.imageSmoothingQuality = 'high';
    }
    if (st.dim > 0.002) {
      ctx.fillStyle = `rgba(0,0,0,${Math.min(0.95, st.dim).toFixed(3)})`;
      ctx.fillRect(0, 0, W, H);
    }
    const fu = st.full && st.full.p > 0.001 ? st.full : null;
    if (fu) {
      ctx.globalAlpha = fu.p;
      if (fu.kind === 'solid') {
        ctx.fillStyle = fu.from;
        ctx.fillRect(0, 0, W, H);
      } else {
        const g = ctx.createLinearGradient(0, 0, W * 0.35, H);
        g.addColorStop(0, fu.from);
        g.addColorStop(1, fu.to);
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, W, H);
      }
      if (fu.kind === 'grid') {
        const step = 90 * k;
        ctx.strokeStyle = fu.line;
        ctx.globalAlpha = fu.p * 0.22;
        ctx.lineWidth = Math.max(1, 2 * k);
        ctx.beginPath();
        const off = (fu.t * 12 * k) % step;
        for (let x = -off; x <= W; x += step) {
          ctx.moveTo(Math.round(x) + 0.5, 0);
          ctx.lineTo(Math.round(x) + 0.5, H);
        }
        for (let y = -off; y <= H; y += step) {
          ctx.moveTo(0, Math.round(y) + 0.5);
          ctx.lineTo(W, Math.round(y) + 0.5);
        }
        ctx.stroke();
        // soft light in the middle
        const rg = ctx.createRadialGradient(W / 2, H * 0.42, 0, W / 2, H * 0.42, H * 0.6);
        rg.addColorStop(0, 'rgba(255,255,255,0.18)');
        rg.addColorStop(1, 'rgba(255,255,255,0)');
        ctx.globalAlpha = fu.p;
        ctx.fillStyle = rg;
        ctx.fillRect(0, 0, W, H);
      }
      if (fu.kind === 'particles') {
        let a = (fu.seed * 9973 + 17) >>> 0;
        const rnd = () => {
          a = (a + 0x6d2b79f5) >>> 0;
          let x = a;
          x = Math.imul(x ^ (x >>> 15), x | 1);
          x ^= x + Math.imul(x ^ (x >>> 7), x | 61);
          return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
        };
        ctx.fillStyle = fu.line;
        for (let i = 0; i < fu.count; i++) {
          const x0 = rnd() * W;
          const y0 = rnd() * H;
          const size = (2 + rnd() * 7) * k;
          const speed = (10 + rnd() * 40) * k;
          const tw = rnd() * Math.PI * 2;
          const y = (((y0 - fu.t * speed) % H) + H) % H;
          ctx.globalAlpha = fu.p * (0.25 + 0.55 * (0.5 + 0.5 * Math.sin(fu.t * 2.2 + tw)));
          ctx.beginPath();
          ctx.arc(x0 + Math.sin(fu.t * 0.8 + tw) * 12 * k, y, size, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      ctx.globalAlpha = 1;
    }
    ctx.restore();
  }
}
