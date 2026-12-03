// 2.3.8: draws the transition into a clip on top of its own picture, in the
// preview (player.ts) and in the exporter (export.worker.ts) alike. The last
// frame of the previous clip is kept with capture() (before overlays and
// subtitles are drawn), compose() then mixes it with the current picture that
// is already on the canvas. "morph" estimates the motion between the two
// frames once per cut (core/flow.ts) and warps both with WebGL (morphGL.ts);
// when the two frames are different shots or WebGL is missing it cross-fades.
import { estimateFlow, morphVerdict, toGray } from '../core/flow';
import { smoothstep } from '../core/fx';
import type { ClipTransition } from '../core/types';
import { MorphGL } from './morphGL';

type AnyCanvas = HTMLCanvasElement | OffscreenCanvas;
type Ctx = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

function makeCanvas(w: number, h: number): OffscreenCanvas {
  return new OffscreenCanvas(Math.max(2, Math.round(w)), Math.max(2, Math.round(h)));
}

/** Long side of the images the motion is measured on (px). */
const FLOW_SIZE = 192;

export interface ComposeInfo {
  /** What was drawn ("morph" can fall back to "dissolve"). */
  drawn: ClipTransition['kind'] | 'none' | 'same';
}

export class TransitionCompositor {
  private prev: OffscreenCanvas | null = null;
  private prevKey = '';
  private tmp: OffscreenCanvas | null = null;
  private morph: MorphGL | null | undefined;
  private flowKey = '';
  private verdict: 'morph' | 'dissolve' | 'same' = 'dissolve';
  private small: OffscreenCanvas | null = null;
  /** Counts what compose() drew (tests / statistics). */
  readonly stats = { morph: 0, dissolve: 0, other: 0, fallback: 0 };

  /** Keep the current picture of `src` as the last frame of clip `key`. */
  capture(src: AnyCanvas, key: string): void {
    if (!this.prev || this.prev.width !== src.width || this.prev.height !== src.height) this.prev = makeCanvas(src.width, src.height);
    const c = this.prev.getContext('2d')!;
    c.drawImage(src, 0, 0);
    if (this.prevKey !== key) this.flowKey = '';
    this.prevKey = key;
  }

  /** The last frame of clip `key` is available. */
  has(key: string): boolean {
    return !!this.prev && this.prevKey === key;
  }

  clear(): void {
    this.prevKey = '';
    this.flowKey = '';
  }

  private tmpCanvas(w: number, h: number): OffscreenCanvas {
    if (!this.tmp || this.tmp.width !== w || this.tmp.height !== h) this.tmp = makeCanvas(w, h);
    return this.tmp;
  }

  private gray(src: AnyCanvas, w: number, h: number): Uint8Array {
    if (!this.small || this.small.width !== w || this.small.height !== h) this.small = makeCanvas(w, h);
    const c = this.small.getContext('2d', { willReadFrequently: true })!;
    c.drawImage(src, 0, 0, w, h);
    return toGray(c.getImageData(0, 0, w, h).data, w, h);
  }

  /**
   * Draw transition `tr` at clip-local time t over `canvas` (whose context is
   * `ctx` and which already shows the current clip). `prevKey` = id of the
   * clip before, `curKey` = id of this clip.
   */
  compose(ctx: Ctx, canvas: AnyCanvas, tr: ClipTransition, t: number, prevKey: string, curKey: string): ComposeInfo {
    if (!this.prev || this.prevKey !== prevKey || tr.dur <= 0 || t < 0 || t >= tr.dur) return { drawn: 'none' };
    const W = canvas.width;
    const H = canvas.height;
    const p = t / tr.dur;
    const e = smoothstep(p);
    const prev = this.prev;
    const drawPrev = (alpha: number, filter = '') => {
      ctx.save();
      ctx.globalAlpha = Math.max(0, Math.min(1, alpha));
      if (filter) ctx.filter = filter;
      ctx.drawImage(prev, 0, 0, W, H);
      ctx.restore();
    };
    const veil = (color: string, alpha: number) => {
      ctx.save();
      ctx.globalAlpha = Math.max(0, Math.min(1, alpha));
      ctx.fillStyle = color;
      ctx.fillRect(0, 0, W, H);
      ctx.restore();
    };
    switch (tr.kind) {
      case 'morph': {
        const key = `${prevKey}>${curKey}`;
        if (this.flowKey !== key) {
          this.flowKey = key;
          const k = FLOW_SIZE / Math.max(W, H);
          const fw = Math.max(16, Math.round(W * k));
          const fh = Math.max(16, Math.round(H * k));
          const f = estimateFlow(this.gray(prev, fw, fh), this.gray(canvas, fw, fh), fw, fh);
          this.verdict = morphVerdict(f);
          if (this.verdict === 'morph') {
            if (this.morph === undefined) this.morph = MorphGL.create(W, H);
            if (this.morph && this.morph.ok) {
              this.morph.resize(W, H);
              this.morph.setFrameA(prev);
              this.morph.setFlow(f);
            } else {
              this.verdict = 'dissolve';
              this.stats.fallback++;
            }
          }
        }
        if (this.verdict === 'same') return { drawn: 'same' };
        if (this.verdict === 'morph' && this.morph?.ok) {
          // the warp needs the current picture as a texture: copy it first
          const cur = this.tmpCanvas(W, H);
          cur.getContext('2d')!.drawImage(canvas, 0, 0);
          const out = this.morph.render(cur, e);
          ctx.drawImage(out, 0, 0, W, H);
          this.stats.morph++;
          return { drawn: 'morph' };
        }
        drawPrev(1 - e);
        this.stats.dissolve++;
        return { drawn: 'dissolve' };
      }
      case 'dissolve':
        drawPrev(1 - e);
        this.stats.dissolve++;
        return { drawn: 'dissolve' };
      case 'fade':
        if (p < 0.5) {
          drawPrev(1);
          veil('#000', p / 0.5);
        } else veil('#000', (1 - p) / 0.5);
        break;
      case 'flash':
        if (p < 0.5) {
          drawPrev(1);
          veil('#fff', (p / 0.5) ** 1.5);
        } else veil('#fff', ((1 - p) / 0.5) ** 1.5);
        break;
      case 'blur': {
        const max = Math.max(4, Math.round(Math.min(W, H) * 0.035));
        if (p < 0.5) {
          drawPrev(1, `blur(${((p / 0.5) * max).toFixed(1)}px)`);
        } else {
          const cur = this.tmpCanvas(W, H);
          cur.getContext('2d')!.drawImage(canvas, 0, 0);
          const r = ((1 - p) / 0.5) * max;
          ctx.save();
          ctx.filter = `blur(${r.toFixed(1)}px)`;
          ctx.drawImage(cur, -r, -r, W + 2 * r, H + 2 * r);
          ctx.restore();
        }
        break;
      }
      case 'whip': {
        const cur = this.tmpCanvas(W, H);
        cur.getContext('2d')!.drawImage(canvas, 0, 0);
        const r = Math.sin(Math.PI * p) * W * 0.03;
        ctx.save();
        ctx.fillStyle = '#000';
        ctx.fillRect(0, 0, W, H);
        if (r > 0.5) ctx.filter = `blur(${r.toFixed(1)}px)`;
        ctx.drawImage(prev, -e * W, 0, W, H);
        ctx.drawImage(cur, W * (1 - e), 0, W, H);
        ctx.restore();
        break;
      }
      case 'zoom':
        // the punch-in itself is part of the clip's layout (core/fx.ts); a short fade hides the cut
        if (p < 0.35) drawPrev(1 - p / 0.35);
        break;
    }
    this.stats.other++;
    return { drawn: tr.kind };
  }
}
