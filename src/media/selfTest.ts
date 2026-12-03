// 2.3.8: self-check of the morph-cut renderer in the real browser (WebGL2 +
// flow + compositor), used by the automated tests: a textured square moves
// 7 % of the frame between frame A and frame B; half-way through the
// transition it must sit half-way, not show as a double image.
import { TransitionCompositor } from './transitions';
import { MorphGL } from './morphGL';

function paint(c: OffscreenCanvas, x: number, y: number): void {
  const ctx = c.getContext('2d')!;
  const W = c.width;
  const H = c.height;
  // still textured background
  for (let j = 0; j < H; j += 8)
    for (let i = 0; i < W; i += 8) {
      const v = 70 + 40 * Math.sin(i * 0.05) * Math.cos(j * 0.04) + 20 * Math.sin((i + j) * 0.02);
      ctx.fillStyle = `rgb(${v},${v},${v + 10})`;
      ctx.fillRect(i, j, 8, 8);
    }
  // moving "head": a textured square
  const s = Math.round(W * 0.35);
  for (let j = 0; j < s; j += 4)
    for (let i = 0; i < s; i += 4) {
      const v = 150 + 60 * Math.sin(i * 0.12 + 1) * Math.cos(j * 0.1 - 1);
      ctx.fillStyle = `rgb(${v},${v * 0.8},${v * 0.6})`;
      ctx.fillRect(x + i, y + j, 4, 4);
    }
}

export async function morphSelfTest(): Promise<{ gl: boolean; drawn: string; errMorph: number; errCross: number }> {
  const W = 216;
  const H = 384;
  const a = new OffscreenCanvas(W, H);
  const b = new OffscreenCanvas(W, H);
  const want = new OffscreenCanvas(W, H);
  const x0 = 50;
  const y0 = 120;
  const d = Math.round(W * 0.07);
  paint(a, x0, y0);
  paint(b, x0 + d, y0 + d);
  paint(want, x0 + d / 2, y0 + d / 2);
  const gl = !!MorphGL.create(4, 4);
  const tc = new TransitionCompositor();
  tc.capture(a, 'A');
  const out = new OffscreenCanvas(W, H);
  const octx = out.getContext('2d')!;
  octx.drawImage(b, 0, 0);
  const tr = { kind: 'morph' as const, dur: 1 };
  // first call measures the motion on the first frame of B; then draw at s = 0.5
  tc.compose(octx, out, tr, 0, 'A', 'B');
  octx.drawImage(b, 0, 0);
  const info = tc.compose(octx, out, tr, 0.5, 'A', 'B');
  const cross = new OffscreenCanvas(W, H);
  const cctx = cross.getContext('2d')!;
  cctx.drawImage(a, 0, 0);
  cctx.globalAlpha = 0.5;
  cctx.drawImage(b, 0, 0);
  const px = (c: OffscreenCanvas) => c.getContext('2d', { willReadFrequently: true })!.getImageData(0, 0, W, H).data;
  const pm = px(out);
  const pc = px(cross);
  const pw = px(want);
  let em = 0;
  let ec = 0;
  let n = 0;
  const s = Math.round(W * 0.35);
  for (let y = y0 + d; y < y0 + s - d; y++)
    for (let x = x0 + d; x < x0 + s - d; x++) {
      const i = (y * W + x) * 4;
      em += Math.abs(pm[i] - pw[i]);
      ec += Math.abs(pc[i] - pw[i]);
      n++;
    }
  return { gl, drawn: info.drawn, errMorph: em / n, errCross: ec / n };
}
