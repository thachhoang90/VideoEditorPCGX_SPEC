// 2.4 C — "phòng thử đồ họa": the app opened with ?gfxlab shows one stage of
// the graphics runtime and nothing else. Used by the thumbnail script
// (scripts/gen-thumbs.mjs), the E2E tests and the Electron smoke test to
// render a template / preset at a time t with a theme, the same way the
// export does (same host page, same runtime API window.__gfx).
import { hostHtml } from './host';
import { applyBackgroundContrast, paramVars, resolveParams, sceneFamilies, stageHeight, templateById, TEMPLATES, TEMPLATE_PROBLEMS } from './model';
import { DEFAULT_THEME, kitById, STYLE_KITS } from './theme';
import { sceneFonts } from '../fonts/library';
import type { GraphicParamValue } from '../core/types';
import type { Scene, SceneFont, SceneItem, Theme } from './types';
import { STAGE_W } from './types';
import { graphicLayoutSegs } from './layout';
import { layoutAt } from './layoutState';
import { LayoutPainter } from '../media/layoutDraw';

export interface LabItem {
  templateId: string;
  presetId?: string;
  params?: Record<string, GraphicParamValue>;
  start?: number;
  duration?: number;
}

export interface LabRender {
  items: LabItem[];
  t: number;
  /** Style kit id (theme); none = default theme. */
  kit?: string;
  theme?: Theme;
  /** Stage size in CSS px. */
  w?: number;
  h?: number;
  /** Backdrop under the graphics: none (transparent), video (dark photo-like), cream; "speaker" = a drawn stand-in for a talking-head video (canvas layouts apply to it). */
  bg?: 'none' | 'video' | 'cream' | 'dark' | 'speaker';
  /** Emphasised words (timeline s) for the punch-in layout. */
  hits?: Array<[number, number]>;
}

/**
 * A stand-in for a talking-head video (no real footage in the repo): a room
 * gradient, a window light and a person (head and shoulders) that moves a
 * little with t. Same pixels for the same t.
 */
export function drawSpeaker(c: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D, W: number, H: number, t: number): void {
  const g = c.createLinearGradient(0, 0, W, H);
  g.addColorStop(0, '#5b6b78');
  g.addColorStop(0.55, '#3b4650');
  g.addColorStop(1, '#20262c');
  c.fillStyle = g;
  c.fillRect(0, 0, W, H);
  c.fillStyle = 'rgba(255,240,210,0.18)';
  c.fillRect(W * 0.62, H * 0.08, W * 0.3, H * 0.34);
  c.fillStyle = 'rgba(30,36,42,0.6)';
  c.fillRect(W * 0.76, H * 0.08, W * 0.02, H * 0.34);
  const cx = W * 0.5 + Math.sin(t * 1.3) * W * 0.012;
  const cy = H * 0.36 + Math.sin(t * 2.1) * H * 0.004;
  c.fillStyle = '#2d3e57';
  c.beginPath();
  c.ellipse(cx, H * 0.86, W * 0.42, H * 0.3, 0, Math.PI, 0);
  c.fill();
  c.fillStyle = '#d9a789';
  c.fillRect(cx - W * 0.06, cy + H * 0.08, W * 0.12, H * 0.08);
  c.beginPath();
  c.ellipse(cx, cy, W * 0.15, H * 0.105, 0, 0, Math.PI * 2);
  c.fill();
  c.fillStyle = '#2a1d16';
  c.beginPath();
  c.ellipse(cx, cy - H * 0.05, W * 0.16, H * 0.07, 0, Math.PI, 0);
  c.fill();
  c.fillStyle = '#1b1b1b';
  for (const dx of [-0.05, 0.05]) {
    c.beginPath();
    c.ellipse(cx + W * dx, cy, W * 0.012, H * 0.006, 0, 0, Math.PI * 2);
    c.fill();
  }
  c.strokeStyle = '#8a4a3a';
  c.lineWidth = W * 0.008;
  c.beginPath();
  c.arc(cx, cy + H * 0.035, W * 0.04, 0.15 * Math.PI, 0.85 * Math.PI);
  c.stroke();
}

interface GfxApi {
  load(s: Scene, fonts: SceneFont[], w: number, h: number): Promise<number>;
  seek(t: number, seq: number, force?: boolean): Promise<{ n: number; same: boolean }>;
  keyAt(t: number): string;
}

const BG: Record<string, string> = {
  none: 'transparent',
  video: 'radial-gradient(120% 80% at 50% 35%, #6d7a86 0%, #3a434c 45%, #1b1f24 100%)',
  dark: 'linear-gradient(160deg, #26262c, #0c0c0e)',
  cream: 'linear-gradient(160deg, #f7efe2, #eeddc4)',
};

function sceneOf(o: LabRender): Scene {
  const w = o.w ?? 360;
  const h = o.h ?? 640;
  const theme = o.theme ?? kitById(o.kit)?.theme ?? DEFAULT_THEME;
  const used = new Set<string>();
  const items: SceneItem[] = o.items.map((it, i) => {
    const def = templateById(it.templateId);
    if (!def) throw new Error(`Không có mẫu ${it.templateId}`);
    used.add(def.id);
    const preset = def.meta.presets?.find((p) => p.id === it.presetId);
    const raw = { ...(preset?.params ?? {}), ...(it.params ?? {}) };
    const params = resolveParams(def, raw, theme);
    const { vars, attrs } = paramVars(def, params, raw);
    return { kind: 'tpl', id: `lab${i}`, start: it.start ?? 0, duration: it.duration ?? preset?.duration ?? def.meta.defaultDuration, z: 100 + i, templateId: def.id, params, vars, attrs };
  });
  applyBackgroundContrast(items, theme);
  return {
    width: STAGE_W,
    height: stageHeight(w, h),
    theme,
    templates: TEMPLATES.filter((t) => used.has(t.id)).map((t) => ({ id: t.id, html: t.html, properties: t.meta.properties })),
    items,
  };
}

export function mountLab(): void {
  document.title = 'Phòng thử đồ họa';
  document.body.innerHTML = '';
  document.documentElement.style.background = 'transparent';
  // same colour scheme as the host page, else Chromium paints the iframe opaque
  document.documentElement.style.colorScheme = 'normal';
  document.body.style.cssText = 'margin:0;background:transparent;overflow:hidden';
  const box = document.createElement('div');
  box.id = 'lab-stage';
  box.style.cssText = 'position:relative;overflow:hidden';
  const video = document.createElement('canvas');
  video.id = 'lab-video';
  video.style.cssText = 'position:absolute;left:0;top:0;display:none';
  box.append(video);
  const painter = new LayoutPainter();
  const frame = document.createElement('iframe');
  frame.id = 'lab-frame';
  frame.setAttribute('scrolling', 'no');
  frame.style.cssText = 'position:absolute;left:0;top:0;border:0;background:transparent;display:block';
  box.append(frame);
  document.body.append(box);

  let api: GfxApi | null = null;
  let seq = 0;
  let shown = '';
  const fontsSent = new Set<string>();

  const lab = {
    templates: () =>
      TEMPLATES.map((t) => ({ id: t.id, name: t.meta.name, group: t.meta.group, duration: t.meta.defaultDuration, thumbAt: t.meta.thumbAt, thumbFrame: !!t.meta.thumbFrame, layout: t.meta.layout ?? null, presets: (t.meta.presets ?? []).map((p) => ({ id: p.id, name: p.name, duration: p.duration })) })),
    problems: () => TEMPLATE_PROBLEMS,
    kits: () => STYLE_KITS.map((k) => k.id),
    /** Show the items at time t; resolves once the frame is painted. */
    async render(o: LabRender): Promise<{ n: number; key: string }> {
      const w = o.w ?? 360;
      const h = o.h ?? 640;
      box.style.width = frame.style.width = `${w}px`;
      box.style.height = frame.style.height = `${h}px`;
      box.style.background = BG[o.bg ?? 'video'] ?? BG.video;
      const scene = sceneOf(o);
      // the speaker stand-in and the canvas layouts (same painter as the preview / export)
      video.style.display = o.bg === 'speaker' ? 'block' : 'none';
      if (o.bg === 'speaker') {
        const dpr = 1;
        video.width = w * dpr;
        video.height = h * dpr;
        video.style.width = `${w}px`;
        video.style.height = `${h}px`;
        const c = video.getContext('2d')!;
        drawSpeaker(c, video.width, video.height, o.t);
        const segs = graphicLayoutSegs(
          o.items.map((it, i) => ({ templateId: it.templateId, params: { ...(templateById(it.templateId)?.meta.presets?.find((p) => p.id === it.presetId)?.params ?? {}), ...(it.params ?? {}) }, start: it.start ?? 0, duration: scene.items[i].duration, row: i })),
          scene.theme ?? DEFAULT_THEME,
          () => o.hits ?? [],
        );
        painter.paint(c, layoutAt(segs, o.t), video.width, video.height);
      }
      const fams = sceneFamilies(scene);
      const sig = JSON.stringify([w, h, scene]);
      if (!api || sig !== shown) {
        // a fresh page per scene: templates' <style> and fonts start clean
        await new Promise<void>((ok) => {
          frame.onload = () => ok();
          frame.srcdoc = hostHtml();
        });
        api = (frame.contentWindow as unknown as { __gfx: GfxApi }).__gfx;
        fontsSent.clear();
        const { fonts } = await sceneFonts(fams, 'bytes');
        for (const f of fams) fontsSent.add(f);
        await api.load(scene, fonts, w, h);
        shown = sig;
      }
      const r = await api.seek(o.t, ++seq, true);
      return { n: r.n, key: api.keyAt(o.t) };
    },
    /** State key at t of the scene shown (frame reuse tests). */
    keyAt: (t: number) => api?.keyAt(t) ?? '',
    /**
     * Thumbnail from a screenshot of the stage with a transparent backdrop:
     * the drawn box (alpha), with a margin, centred on a 320×200 card
     * (fit = the whole frame, for the layouts drawn on the video).
     */
    async thumb(png: string, bg: 'dark' | 'cream' | 'video', quality = 0.8, fit = false): Promise<string> {
      const img = await createImageBitmap(await (await fetch(png)).blob());
      const c = new OffscreenCanvas(img.width, img.height);
      const cx = c.getContext('2d')!;
      cx.drawImage(img, 0, 0);
      const px = cx.getImageData(0, 0, img.width, img.height).data;
      let x0 = fit ? 0 : img.width;
      let y0 = fit ? 0 : img.height;
      let x1 = fit ? img.width - 1 : -1;
      let y1 = fit ? img.height - 1 : -1;
      if (!fit)
        for (let y = 0; y < img.height; y++)
        for (let x = 0; x < img.width; x++)
          if (px[(y * img.width + x) * 4 + 3] > 10) {
            if (x < x0) x0 = x;
            if (x > x1) x1 = x;
            if (y < y0) y0 = y;
            if (y > y1) y1 = y;
          }
      const out = document.createElement('canvas');
      out.width = 320;
      out.height = 200;
      const o = out.getContext('2d')!;
      const g = o.createLinearGradient(0, 0, 320, 200);
      const stops = bg === 'cream' ? ['#f7efe2', '#eeddc4'] : bg === 'dark' ? ['#2a2a31', '#0c0c0e'] : ['#5d6873', '#1b1f24'];
      g.addColorStop(0, stops[0]);
      g.addColorStop(1, stops[1]);
      o.fillStyle = g;
      o.fillRect(0, 0, 320, 200);
      if (x1 >= x0) {
        const bw = x1 - x0 + 1;
        const bh = y1 - y0 + 1;
        const k = fit ? 200 / bh : Math.min(296 / bw, 176 / bh, 1.4);
        const dw = bw * k;
        const dh = bh * k;
        o.imageSmoothingQuality = 'high';
        o.drawImage(img, x0, y0, bw, bh, (320 - dw) / 2, (200 - dh) / 2, dw, dh);
      }
      return out.toDataURL('image/webp', quality);
    },
  };
  (window as unknown as { __lab: typeof lab }).__lab = lab;
}
