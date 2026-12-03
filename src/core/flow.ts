// 2.3.8 "Morph cut": dense motion (optical flow) between the last frame of a
// clip and the first frame of the next one, on small grey images. Coarse-to-
// fine block matching on an image pyramid with sub-pixel refinement, then a
// median + texture-weighted smoothing. The renderer (media/morphGL.ts) warps
// both frames along this field while blending them, so a head that jumped a
// few centimetres between two takes slides into place instead of popping.
// Pure: no DOM, runs in the page and in the export worker.

export interface FlowField {
  /** Size of the analysed image (px). */
  w: number;
  h: number;
  /** Grid size and spacing (px of the analysed image). Grid point (i, j) sits at ((i + 0.5)·step, (j + 0.5)·step). */
  gw: number;
  gh: number;
  step: number;
  /** Motion A → B in px of the analysed image, row-major gw × gh. */
  dx: Float32Array;
  dy: Float32Array;
  /** Mean |A − B| without and with motion compensation (0..255). */
  err0: number;
  err1: number;
}

/** Luma of an RGBA buffer. */
export function toGray(rgba: Uint8ClampedArray | Uint8Array, w: number, h: number): Uint8Array {
  const out = new Uint8Array(w * h);
  for (let i = 0, j = 0; i < out.length; i++, j += 4) out[i] = (rgba[j] * 77 + rgba[j + 1] * 150 + rgba[j + 2] * 29) >> 8;
  return out;
}

interface Level {
  img: Uint8Array;
  w: number;
  h: number;
}

function down(l: Level): Level {
  const w = Math.max(1, l.w >> 1);
  const h = Math.max(1, l.h >> 1);
  const out = new Uint8Array(w * h);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const x0 = Math.min(l.w - 1, 2 * x);
      const y0 = Math.min(l.h - 1, 2 * y);
      const x1 = Math.min(l.w - 1, x0 + 1);
      const y1 = Math.min(l.h - 1, y0 + 1);
      out[y * w + x] = (l.img[y0 * l.w + x0] + l.img[y0 * l.w + x1] + l.img[y1 * l.w + x0] + l.img[y1 * l.w + x1] + 2) >> 2;
    }
  return { img: out, w, h };
}

/** Mean |A(p) − B(p + v)| over a (2r+1)² block centred on (cx, cy); out-of-frame pixels of B are clamped. */
function sad(a: Level, b: Level, cx: number, cy: number, r: number, vx: number, vy: number): number {
  let sum = 0;
  let n = 0;
  const ix = Math.round(vx);
  const iy = Math.round(vy);
  for (let y = cy - r; y <= cy + r; y++) {
    if (y < 0 || y >= a.h) continue;
    const by = Math.min(b.h - 1, Math.max(0, y + iy));
    for (let x = cx - r; x <= cx + r; x++) {
      if (x < 0 || x >= a.w) continue;
      const bx = Math.min(b.w - 1, Math.max(0, x + ix));
      const d = a.img[y * a.w + x] - b.img[by * b.w + bx];
      sum += d < 0 ? -d : d;
      n++;
    }
  }
  return n ? sum / n : 255;
}

/** Standard deviation of a block (texture: flat areas cannot be matched). */
function texture(a: Level, cx: number, cy: number, r: number): number {
  let s = 0;
  let s2 = 0;
  let n = 0;
  for (let y = Math.max(0, cy - r); y <= Math.min(a.h - 1, cy + r); y++)
    for (let x = Math.max(0, cx - r); x <= Math.min(a.w - 1, cx + r); x++) {
      const v = a.img[y * a.w + x];
      s += v;
      s2 += v * v;
      n++;
    }
  if (!n) return 0;
  const m = s / n;
  return Math.sqrt(Math.max(0, s2 / n - m * m));
}

export interface FlowOptions {
  /** Grid spacing at full size (px). */
  step: number;
  /** Block radius (px) at every level. */
  radius: number;
  /** Search radius around the prediction (px) at every level. */
  search: number;
  /** Pyramid levels. */
  levels: number;
  /** Cost added per px of motion (prefers "no motion" on flat or ambiguous areas). */
  lambda: number;
}

export const DEFAULT_FLOW: FlowOptions = { step: 8, radius: 5, search: 3, levels: 4, lambda: 0.12 };

/** Flow A → B between two grey images of the same size. */
export function estimateFlow(a: Uint8Array, b: Uint8Array, w: number, h: number, opt: Partial<FlowOptions> = {}): FlowField {
  const o = { ...DEFAULT_FLOW, ...opt };
  const pa: Level[] = [{ img: a, w, h }];
  const pb: Level[] = [{ img: b, w, h }];
  for (let l = 1; l < o.levels && pa[l - 1].w >= 24 && pa[l - 1].h >= 24; l++) {
    pa.push(down(pa[l - 1]));
    pb.push(down(pb[l - 1]));
  }
  const gw = Math.max(1, Math.ceil(w / o.step));
  const gh = Math.max(1, Math.ceil(h / o.step));
  const dx = new Float32Array(gw * gh);
  const dy = new Float32Array(gw * gh);
  const tex = new Float32Array(gw * gh);
  // coarse → fine: vectors are kept in full-size px and scaled per level
  for (let l = pa.length - 1; l >= 0; l--) {
    const A = pa[l];
    const B = pb[l];
    const k = 2 ** l;
    const r = l === 0 ? o.radius : Math.max(2, o.radius - 1);
    for (let j = 0; j < gh; j++)
      for (let i = 0; i < gw; i++) {
        const g = j * gw + i;
        const cx = Math.min(A.w - 1, Math.round(((i + 0.5) * o.step) / k));
        const cy = Math.min(A.h - 1, Math.round(((j + 0.5) * o.step) / k));
        const px = dx[g] / k;
        const py = dy[g] / k;
        let best = { vx: Math.round(px), vy: Math.round(py), c: Infinity };
        for (let sy = -o.search; sy <= o.search; sy++)
          for (let sx = -o.search; sx <= o.search; sx++) {
            const vx = Math.round(px) + sx;
            const vy = Math.round(py) + sy;
            const c = sad(A, B, cx, cy, r, vx, vy) + o.lambda * Math.hypot(vx * k, vy * k) * (l === 0 ? 1 : 0.5);
            if (c < best.c - 1e-6) best = { vx, vy, c };
          }
        let fx = best.vx;
        let fy = best.vy;
        if (l === 0) {
          // sub-pixel: parabola through the costs around the best integer vector
          const c0 = best.c;
          const cxm = sad(A, B, cx, cy, r, best.vx - 1, best.vy);
          const cxp = sad(A, B, cx, cy, r, best.vx + 1, best.vy);
          const cym = sad(A, B, cx, cy, r, best.vx, best.vy - 1);
          const cyp = sad(A, B, cx, cy, r, best.vx, best.vy + 1);
          const den = (m: number, p: number) => m - 2 * c0 + p;
          if (den(cxm, cxp) > 1e-3) fx += Math.max(-0.5, Math.min(0.5, (cxm - cxp) / (2 * den(cxm, cxp))));
          if (den(cym, cyp) > 1e-3) fy += Math.max(-0.5, Math.min(0.5, (cym - cyp) / (2 * den(cym, cyp))));
          tex[g] = texture(A, cx, cy, r);
        }
        dx[g] = fx * k;
        dy[g] = fy * k;
      }
    if (l > 0) {
      median3(dx, gw, gh);
      median3(dy, gw, gh);
    }
  }
  median3(dx, gw, gh);
  median3(dy, gw, gh);
  smoothByTexture(dx, dy, tex, gw, gh);
  const err0 = meanDiff(a, b, w, h, null);
  const err1 = meanDiff(a, b, w, h, { dx, dy, gw, gh, step: o.step });
  return { w, h, gw, gh, step: o.step, dx, dy, err0, err1 };
}

function median3(v: Float32Array, gw: number, gh: number): void {
  const src = v.slice();
  const buf: number[] = [];
  for (let j = 0; j < gh; j++)
    for (let i = 0; i < gw; i++) {
      buf.length = 0;
      for (let y = Math.max(0, j - 1); y <= Math.min(gh - 1, j + 1); y++) for (let x = Math.max(0, i - 1); x <= Math.min(gw - 1, i + 1); x++) buf.push(src[y * gw + x]);
      buf.sort((p, q) => p - q);
      v[j * gw + i] = buf[buf.length >> 1];
    }
}

/** Flat blocks (no texture) take the texture-weighted mean of their neighbours, a few passes. */
function smoothByTexture(dx: Float32Array, dy: Float32Array, tex: Float32Array, gw: number, gh: number): void {
  const w = new Float32Array(tex.length);
  for (let g = 0; g < tex.length; g++) w[g] = Math.min(1, Math.max(0, (tex[g] - 3) / 9));
  for (let pass = 0; pass < 3; pass++) {
    const sx = dx.slice();
    const sy = dy.slice();
    for (let j = 0; j < gh; j++)
      for (let i = 0; i < gw; i++) {
        const g = j * gw + i;
        let ax = 0;
        let ay = 0;
        let aw = 0;
        for (let y = Math.max(0, j - 1); y <= Math.min(gh - 1, j + 1); y++)
          for (let x = Math.max(0, i - 1); x <= Math.min(gw - 1, i + 1); x++) {
            const q = y * gw + x;
            const ww = (q === g ? 2 : 1) * (0.05 + w[q]);
            ax += sx[q] * ww;
            ay += sy[q] * ww;
            aw += ww;
          }
        // keep confident vectors mostly as they are
        const keep = w[g];
        dx[g] = sx[g] * keep + (ax / aw) * (1 - keep);
        dy[g] = sy[g] * keep + (ay / aw) * (1 - keep);
      }
  }
}

/** Flow vector at a pixel (bilinear between grid points). */
export function flowAt(f: Pick<FlowField, 'dx' | 'dy' | 'gw' | 'gh' | 'step'>, x: number, y: number): { x: number; y: number } {
  const gx = Math.min(f.gw - 1, Math.max(0, x / f.step - 0.5));
  const gy = Math.min(f.gh - 1, Math.max(0, y / f.step - 0.5));
  const i0 = Math.floor(gx);
  const j0 = Math.floor(gy);
  const i1 = Math.min(f.gw - 1, i0 + 1);
  const j1 = Math.min(f.gh - 1, j0 + 1);
  const u = gx - i0;
  const v = gy - j0;
  const at = (arr: Float32Array) =>
    arr[j0 * f.gw + i0] * (1 - u) * (1 - v) + arr[j0 * f.gw + i1] * u * (1 - v) + arr[j1 * f.gw + i0] * (1 - u) * v + arr[j1 * f.gw + i1] * u * v;
  return { x: at(f.dx), y: at(f.dy) };
}

function meanDiff(a: Uint8Array, b: Uint8Array, w: number, h: number, f: Pick<FlowField, 'dx' | 'dy' | 'gw' | 'gh' | 'step'> | null): number {
  let sum = 0;
  let n = 0;
  for (let y = 0; y < h; y += 2)
    for (let x = 0; x < w; x += 2) {
      let bx = x;
      let by = y;
      if (f) {
        const v = flowAt(f, x, y);
        bx = Math.min(w - 1, Math.max(0, Math.round(x + v.x)));
        by = Math.min(h - 1, Math.max(0, Math.round(y + v.y)));
      }
      const d = a[y * w + x] - b[by * w + bx];
      sum += d < 0 ? -d : d;
      n++;
    }
  return n ? sum / n : 0;
}

/**
 * Is a morph a good idea between these two frames? Same shot, a visible jump
 * (otherwise nothing to hide), and the motion explains most of the difference
 * (a cut to another scene cannot be morphed: the renderer cross-fades it).
 */
export function morphVerdict(f: FlowField): 'morph' | 'dissolve' | 'same' {
  if (f.err0 < 1.5) return 'same';
  if (f.err1 > 22 || f.err1 > f.err0 * 0.95) return 'dissolve';
  return 'morph';
}

/**
 * The morphed picture at blend position s (0 = frame A, 1 = frame B) on grey
 * images — the CPU reference of the WebGL shader (used by the unit tests and
 * as the fallback when WebGL is missing).
 */
export function morphGray(a: Uint8Array, b: Uint8Array, w: number, h: number, f: FlowField, s: number): Uint8Array {
  const out = new Uint8Array(w * h);
  const sx = w / f.w;
  const sy = h / f.h;
  const sample = (img: Uint8Array, x: number, y: number) => img[Math.min(h - 1, Math.max(0, Math.round(y))) * w + Math.min(w - 1, Math.max(0, Math.round(x)))];
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const v = flowAt(f, x / sx, y / sy);
      const vx = v.x * sx;
      const vy = v.y * sy;
      const pa = sample(a, x - s * vx, y - s * vy);
      const pb = sample(b, x + (1 - s) * vx, y + (1 - s) * vy);
      out[y * w + x] = Math.round(pa * (1 - s) + pb * s);
    }
  return out;
}
