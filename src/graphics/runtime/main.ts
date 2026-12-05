// 2.4 B — HTML graphics runtime. Bundled to one IIFE script (vite plugin
// "graphics-runtime") and embedded in the host page:
//   - preview: a sandboxed <iframe srcdoc> over the preview canvas, driven by
//     postMessage (scene, fonts, view size, seek);
//   - desktop export: an offscreen transparent Electron window, driven by
//     window.__gfx.load() / seek(t, seq) and captured frame by frame.
// Only Web Animations, created paused, seeked from the timeline time; nothing
// reads a clock, so the same t always gives the same pixels.
import type { NormBox, RuntimeIn, RuntimeOut, Scene, SceneFont, SceneItem, SceneSubItem, SceneTplItem, TemplateProperty } from '../types';
import { STAGE_W } from '../types';
import { findNumbers, formatLike, graphemes, parseRich, plainText, toWords, type Run, type RunStyle, type Word } from './richtext';
import { EASE, easeOutCubic, evenWordTimes, itemAnimations, unitKeyframes, unitsNeedBox, unitStarts, type AnimBy, type AnimSpec, type EmphKind, type InKind, type TextAnimKind } from './anims';
import { DEFAULT_THEME, themeVars } from '../theme';
import { ICONS } from '../icons.generated';

type Params = Record<string, string | number | boolean>;

interface Built {
  key: string;
  item: SceneItem;
  root: HTMLElement;
  anims: Animation[];
  /** Per-seek updates (counters, clocks); they return what they showed (state key). */
  tickers: Array<(local: number) => string | void>;
  tickerOut: string[];
  offset: number;
}

const BASE_CSS = `
html,body{margin:0;padding:0;background:transparent;overflow:hidden}
#stage{position:absolute;left:0;top:0;transform-origin:0 0;overflow:hidden;font-family:var(--th-body-font,"Be Vietnam Pro",sans-serif);text-wrap:pretty}
#seq{position:absolute;left:0;width:4px;height:1px;background:#000;display:none}
.g-pos{position:absolute;box-sizing:border-box}
.g-in,.g-emph{position:relative;transform-origin:50% 50%}
.rt-w{display:inline-block;white-space:pre}
.rt-c.box{display:inline-block}
.rt-hl{position:relative;display:inline-block;isolation:isolate;padding:0 .2em;margin:0 .02em}
.sub .rt-hl,.sub .rt-hl *{-webkit-text-stroke:0 !important;text-shadow:none !important}
.rt-hlbg{position:absolute;left:0;right:0;top:.04em;bottom:0;border-radius:.14em;z-index:-1;transform-origin:0 50%}
.rt-del{position:relative;display:inline-block}
.rt-delline{position:absolute;left:-.04em;right:-.04em;top:50%;height:.09em;border-radius:.05em;transform-origin:0 50%}
.rt-box{display:inline-block;box-sizing:border-box}
.rt-num{display:inline-block;font-variant-numeric:tabular-nums}
.sub{text-align:center}
.sub-l1,.sub-l2{display:block}
.sub-cursor{position:absolute;z-index:-1;display:block;pointer-events:none}
.g-icon{display:inline-flex;align-items:center;justify-content:center;line-height:1}
.g-icon svg{width:100%;height:100%;display:block}
.g-icon-txt{font-weight:800;font-size:.42em;letter-spacing:-.02em;line-height:1}
.g-particles{position:absolute;inset:0;pointer-events:none}
.g-particles>i{position:absolute;left:calc(var(--x)*1%);top:calc(var(--y)*1%);display:block}
.g-missing{border:3px dashed rgba(255,80,80,.9);color:#fff;background:rgba(0,0,0,.5);padding:20px;font:600 32px sans-serif;text-align:center}
`;

const stage = document.getElementById('stage') as HTMLDivElement;
const seqEl = document.getElementById('seq') as HTMLDivElement;
let scene: Scene = { width: STAGE_W, height: 1920, templates: [], items: [] };
const tplMarkup = new Map<string, string>();
const registered = new Set<string>();
const built = new Map<string, Built>();
const fontKeys = new Set<string>();
let fontsVersion = 0;
let fontsPending: Promise<unknown> = Promise.resolve();
let view = { width: STAGE_W, height: 1920 };
let lastT = 0;
let exportMode = false;

{
  const st = document.createElement('style');
  st.textContent = BASE_CSS;
  document.head.append(st);
}

// ---------------- helpers ----------------

function num(v: unknown, d: number): number {
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) ? n : d;
}

function str(v: unknown, d: string): string {
  return typeof v === 'string' && v ? v : d;
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  return e;
}

/** CSS font-family list: the family, then the app font, then sans-serif. */
function fam(f: string): string {
  const clean = f.replace(/["\\;{}<>]/g, '').trim();
  return clean ? `"${clean}", "Be Vietnam Pro", sans-serif` : '"Be Vietnam Pro", sans-serif';
}

const COLOR = /^(#[0-9a-f]{3,8}|[a-z]{3,20})$/i;
function color(v: unknown, d: string): string {
  return typeof v === 'string' && COLOR.test(v) ? v : d;
}

/** "#rrggbb" + alpha → rgba(). */
function rgba(hex: string, a: number): string {
  const m = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(hex);
  if (!m) return hex;
  const h = m[1].length === 3 ? m[1].replace(/./g, (c) => c + c) : m[1];
  const n = parseInt(h, 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${Math.min(1, Math.max(0, a))})`;
}

function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}

function animate(b: Built, target: Element, spec: AnimSpec | null): void {
  if (!spec) return;
  const a = target.animate(spec.keyframes, { delay: spec.delay * 1000, duration: Math.max(1, spec.duration * 1000), fill: spec.fill, easing: spec.easing });
  a.pause();
  b.anims.push(a);
}

function post(msg: RuntimeOut): void {
  if (window.parent && window.parent !== window) window.parent.postMessage(msg, '*');
}

// ---------------- templates, fonts, view ----------------

function registerProperty(p: TemplateProperty): void {
  if (registered.has(p.name)) return;
  registered.add(p.name);
  try {
    // must run before an animation uses the property (spike lesson 3)
    (CSS as unknown as { registerProperty(o: object): void }).registerProperty({ name: p.name, syntax: p.syntax, inherits: p.inherits, initialValue: p.initial });
  } catch {
    /* already registered */
  }
}

function setTemplates(list: Scene['templates']): void {
  for (const t of list) {
    if (tplMarkup.has(t.id)) continue;
    for (const p of t.properties ?? []) registerProperty(p);
    // <style> blocks go to the head once; the rest is the markup of an item
    const holder = document.createElement('template');
    holder.innerHTML = t.html;
    for (const s of Array.from(holder.content.querySelectorAll('style'))) {
      const st = document.createElement('style');
      st.dataset.tpl = t.id;
      st.textContent = s.textContent;
      document.head.append(st);
      s.remove();
    }
    for (const s of Array.from(holder.content.querySelectorAll('script'))) s.remove();
    tplMarkup.set(t.id, holder.innerHTML.trim());
  }
}

function b64(data: string): ArrayBuffer {
  const bin = atob(data);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out.buffer;
}

function addFonts(fonts: SceneFont[]): Promise<void> {
  const jobs: Array<Promise<unknown>> = [];
  for (const f of fonts) {
    const key = `${f.family}|${f.weight}|${f.style}|${f.unicodeRange ?? ''}`;
    if (fontKeys.has(key)) continue;
    fontKeys.add(key);
    try {
      const face = new FontFace(f.family, typeof f.data === 'string' ? b64(f.data) : f.data, { weight: f.weight, style: f.style, ...(f.unicodeRange ? { unicodeRange: f.unicodeRange } : {}) });
      document.fonts.add(face);
      jobs.push(face.load().catch((e) => post({ type: 'error', message: `Không nạp được font ${f.family}: ${(e as Error)?.message ?? e}` })));
    } catch (e) {
      post({ type: 'error', message: `Font ${f.family} lỗi: ${(e as Error)?.message ?? e}` });
    }
  }
  if (!jobs.length) return Promise.resolve();
  const p = Promise.all(jobs).then(() => {
    // measurements (lines, counters) depend on the fonts: build again
    fontsVersion++;
    for (const b of built.values()) destroy(b);
    built.clear();
    applySeek(lastT);
  });
  fontsPending = Promise.all([fontsPending, p]);
  return p;
}

function setView(w: number, h: number): void {
  view = { width: Math.max(1, w), height: Math.max(1, h) };
  const k = view.width / scene.width;
  stage.style.width = `${scene.width}px`;
  stage.style.height = `${scene.height}px`;
  stage.style.transform = `scale(${k})`;
  seqEl.style.top = `${view.height}px`;
  document.documentElement.style.width = document.body.style.width = `${view.width}px`;
  document.documentElement.style.height = document.body.style.height = `${view.height + (exportMode ? 1 : 0)}px`;
}

function setTheme(s: Scene): void {
  for (const [k, v] of Object.entries(themeVars(s.theme ?? DEFAULT_THEME))) stage.style.setProperty(k, v);
}

function setScene(s: Scene): void {
  scene = s;
  setTheme(s);
  setTemplates(s.templates);
  setView(view.width, view.height);
  applySeek(lastT);
}

// ---------------- building items ----------------

function destroy(b: Built): void {
  for (const a of b.anims) a.cancel();
  b.root.remove();
}

function build(item: SceneItem, key: string): Built {
  const root = el('div', 'g-pos');
  root.style.zIndex = String(1 + Math.max(0, Math.round(item.z)));
  const inner = el('div', 'g-in');
  const emph = el('div', 'g-emph');
  inner.append(emph);
  root.append(inner);
  stage.append(root);
  const b: Built = { key, item, root, anims: [], tickers: [], tickerOut: [], offset: 0 };
  try {
    if (item.kind === 'tpl') buildTpl(item, b, inner, emph);
    else buildSub(item, b, emph);
  } catch (e) {
    post({ type: 'error', message: `Lỗi dựng đồ họa ${item.id}: ${(e as Error)?.message ?? e}` });
  }
  // CSS animations a template may declare: seeked like the rest
  for (const a of root.getAnimations({ subtree: true })) {
    if (!b.anims.includes(a)) {
      a.pause();
      b.anims.push(a);
    }
  }
  return b;
}

function buildTpl(item: SceneTplItem, b: Built, inner: HTMLElement, emph: HTMLElement): void {
  const p = item.params as Params;
  const W = scene.width;
  const H = scene.height;
  b.offset = Math.max(0, num(p._offset, 0));
  const r = b.root.style;
  r.left = `${(num(p.x, 50) / 100) * W}px`;
  r.top = `${(num(p.y, 50) / 100) * H}px`;
  r.width = `${(num(p.width, 86) / 100) * W}px`;
  const sc = num(p.scale, 1);
  r.transform = `translate(-50%, -50%) rotate(${num(p.rotate, 0)}deg)${sc !== 1 ? ` scale(${sc})` : ''}`;
  r.setProperty('--dur', `${item.duration + b.offset}s`);
  r.setProperty('--dur-n', String(item.duration + b.offset));
  r.setProperty('--stage-h', String(H));
  for (const [k, v] of Object.entries(item.vars ?? {})) if (/^--[\w-]+$/.test(k)) r.setProperty(k, v);
  for (const [k, v] of Object.entries(item.attrs ?? {})) if (/^data-p-[a-z0-9_]+$/.test(k)) b.root.setAttribute(k, v);
  b.root.dataset.tpl = item.templateId;
  const markup = tplMarkup.get(item.templateId);
  if (markup === undefined) {
    emph.className += ' g-missing';
    emph.textContent = `Thiếu mẫu đồ họa "${item.templateId}"`;
    return;
  }
  emph.innerHTML = markup.replace(/\{\{\s*([a-zA-Z][\w]*)\s*\}\}/g, (_m, k: string) => escapeHtml(plainText(String(p[k] ?? ''))));
  for (const t of Array.from(emph.querySelectorAll<HTMLElement>('[data-text]'))) renderText(t, String(p[t.dataset.text!] ?? ''), p, item, b);
  expandLists(emph, p);
  runDirectives(emph, p, b);
  const spec = itemAnimations({
    duration: item.duration,
    offset: b.offset,
    in: str(p.in, 'none') as InKind,
    inDur: num(p.inDur, 0.3),
    out: str(p.out, 'none') as InKind,
    outDur: num(p.outDur, 0.3),
    emph: str(p.emph, 'none') as EmphKind,
    emphAt: num(p.emphAt, 1),
    emphDur: num(p.emphDur, 0.6),
  });
  animate(b, inner, spec.in);
  animate(b, inner, spec.out);
  animate(b, emph, spec.emph);
}

/** 2.4 C: "[c=accent]", "[hl=accent2]"… = colour of the style kit. */
const THEME_COLORS: Record<string, string> = { accent: 'var(--th-accent)', accent2: 'var(--th-accent2)', primary: 'var(--th-primary)', text: 'var(--th-text)', muted: 'var(--th-muted)', card: 'var(--th-card)' };
function markColor(c: string): string {
  return THEME_COLORS[c.toLowerCase()] ?? c;
}

/** Style of a run of the markup on its span. */
function styleRun(s: HTMLElement, st: RunStyle, baseWeight: number): void {
  if (st.w) s.style.fontWeight = String(st.w);
  else if (st.b) s.style.fontWeight = String(Math.max(800, baseWeight));
  if (st.i) s.style.fontStyle = 'italic';
  if (st.c) s.style.color = markColor(st.c);
  if (st.f) s.style.fontFamily = fam(st.f);
  if (st.s) s.style.fontSize = `${st.s}em`;
}

interface TextUnits {
  words: HTMLElement[];
  chars: HTMLElement[];
  hlBgs: HTMLElement[];
  delLines: HTMLElement[];
  nums: Array<{ el: HTMLElement; tok: ReturnType<typeof findNumbers>[number] }>;
}

/**
 * Rich text into `host`: words (span.rt-w) made of styled pieces, highlight
 * boxes ([hl]) and strike-throughs ([del]) as groups of words.
 */
function layoutWords(host: HTMLElement, words: Word[], o: { chars: boolean; charBox: boolean; count: boolean; baseWeight: number; hlColor: string; hlText: string; delColor: string; wordBox?: (w: HTMLElement) => void; colorOf?: (w: Word) => string | undefined }): TextUnits {
  const u: TextUnits = { words: [], chars: [], hlBgs: [], delLines: [], nums: [] };
  let group: HTMLElement | null = null;
  let groupKey = '';
  let first = true;
  const closeGroup = () => {
    group = null;
    groupKey = '';
  };
  for (const w of words) {
    if (w.br) {
      closeGroup();
      host.append(el('br'));
      first = true;
    }
    const hl = w.pieces.find((p) => p.style.hl)?.style.hl;
    const del = w.pieces.some((p) => p.style.del);
    const key = hl ? `hl:${hl}` : del ? 'del' : '';
    if (key !== groupKey) {
      if (!first) host.append(' ');
      closeGroup();
      if (key) {
        const g: HTMLElement = el('span', hl ? 'rt-hl' : 'rt-del');
        if (hl) {
          const bg = el('i', 'rt-hlbg');
          bg.style.background = hl === true ? o.hlColor : markColor(hl);
          g.append(bg);
          g.style.color = o.hlText;
          u.hlBgs.push(bg);
        }
        host.append(g);
        group = g;
        groupKey = key;
      }
    } else if (!first) {
      (group ?? host).append(' ');
    }
    first = false;
    const ws = el('span', 'rt-w');
    const c = o.colorOf?.(w);
    if (c) ws.style.color = c;
    for (const piece of w.pieces) {
      const ps = el('span');
      styleRun(ps, piece.style, o.baseWeight);
      fillPiece(ps, piece, o, u);
      ws.append(ps);
    }
    o.wordBox?.(ws);
    (group ?? host).append(ws);
    u.words.push(ws);
    if (group && groupKey === 'del' && !group.querySelector('.rt-delline')) {
      const line = el('i', 'rt-delline');
      line.style.background = o.delColor;
      group.append(line);
      u.delLines.push(line);
    } else if (group && groupKey === 'del') {
      group.append(group.querySelector('.rt-delline')!); // keep the line last
    }
  }
  return u;
}

function fillPiece(ps: HTMLElement, piece: Run, o: { chars: boolean; charBox: boolean; count: boolean }, u: TextUnits): void {
  if (o.count) {
    const toks = findNumbers(piece.text);
    let pos = 0;
    for (const tok of toks) {
      if (tok.at > pos) ps.append(piece.text.slice(pos, tok.at));
      const n = el('span', 'rt-num');
      n.textContent = tok.raw;
      ps.append(n);
      u.nums.push({ el: n, tok });
      pos = tok.at + tok.raw.length;
    }
    if (pos < piece.text.length) ps.append(piece.text.slice(pos));
    return;
  }
  if (!o.chars) {
    ps.textContent = piece.text;
    return;
  }
  for (const g of graphemes(piece.text)) {
    const c = el('span', o.charBox ? 'rt-c box' : 'rt-c');
    c.textContent = g;
    ps.append(c);
    u.chars.push(c);
  }
}

/** Words grouped by visual line (after layout). */
function linesOf(words: HTMLElement[]): HTMLElement[][] {
  const lines: HTMLElement[][] = [];
  const k = view.width / scene.width || 1;
  let top = NaN;
  for (const w of words) {
    const y = w.getBoundingClientRect().top / k;
    if (!lines.length || Math.abs(y - top) > 6) {
      lines.push([w]);
      top = y;
    } else lines[lines.length - 1].push(w);
  }
  return lines;
}

function renderText(host: HTMLElement, src: string, p: Params, item: SceneTplItem, b: Built): void {
  const size = Math.max(4, num(p.size, 96));
  const weight = Math.round(num(p.weight, 700));
  const baseColor = color(p.color, '#ffffff');
  const s = host.style;
  s.fontFamily = fam(str(p.font, 'Be Vietnam Pro'));
  s.fontWeight = String(weight);
  s.fontStyle = p.italic === true ? 'italic' : 'normal';
  s.fontSize = `${size}px`;
  s.color = baseColor;
  s.lineHeight = String(num(p.lineHeight, 1.15));
  s.letterSpacing = `${num(p.letterSpacing, 0) / 100}em`;
  s.textAlign = str(p.align, 'center');
  if (p.uppercase === true) s.textTransform = 'uppercase';
  // effects
  const outline = num(p.outline, 0);
  if (outline > 0) {
    // stroke centred on the outline: twice as wide, painted under the fill
    s.setProperty('-webkit-text-stroke', `${outline * 2}px ${color(p.outlineColor, '#000000')}`);
    s.setProperty('paint-order', 'stroke fill');
  }
  const shadows: string[] = [];
  const shadow = num(p.shadow, 0);
  const glow = num(p.glow, 0);
  const gradient = p.gradient === true;
  if (shadow > 0 && !gradient) shadows.push(`0 ${size * 0.05}px ${size * 0.22}px ${rgba(color(p.shadowColor, '#000000'), shadow)}`);
  if (glow > 0) {
    const gc = color(p.glowColor, '#ffffff');
    shadows.push(`0 0 ${glow / 2}px ${gc}`, `0 0 ${glow}px ${gc}`, `0 0 ${glow * 2}px ${rgba(gc, 0.6)}`);
  }
  if (shadows.length) s.textShadow = shadows.join(', ');
  if (shadow > 0 && gradient) s.filter = `drop-shadow(0 ${size * 0.05}px ${size * 0.18}px ${rgba(color(p.shadowColor, '#000000'), shadow)})`;

  const anim = str(p.textAnim, 'none') as TextAnimKind;
  const by = str(p.animBy, 'word') as AnimBy;
  let runs = parseRich(src);
  if (anim === 'sweep' && !runs.some((r) => r.style.hl)) runs = runs.map((r) => ({ ...r, style: { ...r.style, hl: true as const } }));
  if (anim === 'strike' && !runs.some((r) => r.style.del)) runs = runs.map((r) => ({ ...r, style: { ...r.style, del: true } }));
  if (gradient) {
    const g = `linear-gradient(${num(p.gradAngle, 90)}deg, ${baseColor}, ${color(p.gradTo, '#ffb36b')})`;
    host.dataset.gradient = g;
  }
  const words = toWords(runs);

  // box behind the text
  const box = str(p.box, 'none');
  const boxColor = rgba(color(p.boxColor, '#000000'), num(p.boxOpacity, 0.6));
  const pad = num(p.boxPad, 24);
  const radius = num(p.boxRadius, 18);
  let target: HTMLElement = host;
  if (box === 'box' || box === 'pill') {
    const bx = el('span', 'rt-box');
    bx.style.background = boxColor;
    bx.style.padding = `${pad * 0.6}px ${pad}px`;
    bx.style.borderRadius = box === 'pill' ? '999px' : `${radius}px`;
    host.append(bx);
    target = bx;
  } else if (box === 'line') {
    const ln = el('span');
    ln.style.background = boxColor;
    ln.style.padding = `${pad * 0.25}px ${pad * 0.6}px`;
    ln.style.borderRadius = `${radius}px`;
    ln.style.setProperty('box-decoration-break', 'clone');
    ln.style.setProperty('-webkit-box-decoration-break', 'clone');
    host.append(ln);
    target = ln;
  }
  const chars = by === 'char' || anim === 'typewriter';
  const u = layoutWords(target, words, {
    chars,
    charBox: unitsNeedBox(anim),
    count: anim === 'count',
    baseWeight: weight,
    hlColor: color(p.hlColor, '#F2E36B'),
    hlText: color(p.hlText, '#111111'),
    delColor: color(p.strikeColor, '#ff4d4f'),
    wordBox:
      box === 'word'
        ? (w) => {
            w.style.background = boxColor;
            w.style.padding = `${pad * 0.2}px ${pad * 0.45}px`;
            w.style.borderRadius = `${radius}px`;
            w.style.margin = `${pad * 0.12}px ${pad * 0.08}px`;
          }
        : undefined,
  });
  if (gradient) {
    for (const w of u.words) {
      if (w.closest('.rt-hl')) continue;
      for (const piece of Array.from(w.children) as HTMLElement[]) {
        if (piece.style.color) continue;
        piece.style.backgroundImage = host.dataset.gradient!;
        piece.style.setProperty('-webkit-background-clip', 'text');
        piece.style.setProperty('background-clip', 'text');
        piece.style.setProperty('-webkit-text-fill-color', 'transparent');
      }
    }
  }

  // ---- text animation ----
  const total = item.duration + b.offset;
  const textDur = Math.max(0.01, num(p.textDur, 0.45));
  const delay = Math.max(0, num(p.textDelay, 0));
  const stagger = Math.max(0, num(p.stagger, 0.08));
  const latest = Math.max(delay, total - num(p.outDur, 0.3) - textDur);
  animateUnits(b, u, { anim, by, chars, delay, stagger, dur: textDur, latest, size });
  if (anim === 'count' && u.nums.length) {
    // the final width is kept so the text does not jump while counting
    for (const n of u.nums) n.el.style.minWidth = `${n.el.getBoundingClientRect().width / (view.width / scene.width || 1)}px`;
    b.tickers.push((local) => {
      const k = easeOutCubic((local - delay) / textDur);
      let out = '';
      for (const n of u.nums) {
        const v = formatLike(n.tok, n.tok.value * k);
        n.el.textContent = v;
        out += v + ';';
      }
      return out;
    });
  }
  if (anim === 'karaoke') {
    const span = Math.max(0.1, total - num(p.outDur, 0.3) - delay);
    const times = evenWordTimes(
      u.words.map((w) => (w.textContent ?? '').length),
      span,
    );
    const hc = color(p.hlColor, '#F2E36B');
    u.words.forEach((w, i) => {
      const t = times[i];
      animate(b, w, { keyframes: [{ color: baseColor }, { color: hc }], delay: delay + t.start, duration: 0.06, fill: 'forwards', easing: 'linear' });
      animate(b, w, { keyframes: [{ transform: 'scale(1)' }, { transform: 'scale(1.12)' }, { transform: 'scale(1)' }], delay: delay + t.start, duration: Math.min(0.35, Math.max(0.1, t.end - t.start)), fill: 'none', easing: 'ease-in-out' });
    });
  }
}

// ---------------- 2.4 C directives ----------------

/** "0.3" or "0.3+0.15i" (i = index of the list line the element is in). */
function timeAttr(v: string | undefined, i: number, d: number): number {
  if (!v) return d;
  const m = /^\s*(-?[\d.]+)\s*(?:\+\s*([\d.]+)\s*i)?\s*$/.exec(v);
  if (!m) return d;
  return Math.max(0, Number(m[1]) + (m[2] ? Number(m[2]) * i : 0));
}

function rowIndex(e: HTMLElement): number {
  const r = e.closest<HTMLElement>('[data-i]');
  return r ? Number(r.dataset.i) || 0 : 0;
}

/** Source text of a directive: "$n" field of the list line (data-src), "@literal" or a parameter. */
function directiveSrc(e: HTMLElement, ref: string, p: Params): string {
  if (ref.startsWith('$')) return e.dataset.src ?? '';
  if (ref.startsWith('@')) return ref.slice(1);
  return String(p[ref] ?? '');
}

/**
 * data-list="key": one copy of the inner <template> per line of the list
 * parameter (at most 16). In the copy {{$1}}…{{$9}} are the fields of the line
 * (split on "|"), {{$0}} the whole line, {{$i}} its number; each top-level
 * element gets --i (0-based) and data-i, the list gets --n.
 */
function expandLists(scope: HTMLElement, p: Params): void {
  for (const host of Array.from(scope.querySelectorAll<HTMLElement>('[data-list]'))) {
    const tpl = Array.from(host.children).find((c): c is HTMLTemplateElement => c instanceof HTMLTemplateElement);
    if (!tpl) continue;
    const lines = String(p[host.dataset.list!] ?? '')
      .split(/\r?\n/)
      .map((x) => x.trim())
      .filter(Boolean)
      .slice(0, 16);
    host.style.setProperty('--n', String(lines.length));
    const markup = tpl.innerHTML;
    tpl.remove();
    lines.forEach((raw, i) => {
      // leading "-" / ">" = level (folder trees, sub-items): --lv, data-lv
      const lv = /^[->]*/.exec(raw)![0].length;
      const line = raw.slice(lv).trim();
      const fields = line.split('|').map((x) => x.trim());
      const field = (d: string) => (d === '0' ? line : (fields[Number(d) - 1] ?? ''));
      const holder = document.createElement('template');
      holder.innerHTML = markup.replace(/\{\{\s*\$([0-9i])\s*\}\}/g, (_m, d: string) => (d === 'i' ? String(i + 1) : escapeHtml(plainText(field(d)))));
      for (const child of Array.from(holder.content.children) as HTMLElement[]) {
        child.style.setProperty('--i', String(i));
        child.style.setProperty('--lv', String(lv));
        child.dataset.i = String(i);
        child.dataset.lv = String(lv);
        const refs = [child, ...Array.from(child.querySelectorAll<HTMLElement>('[data-rich],[data-icon],[data-count],[data-color],[data-num]'))];
        for (const e of refs) {
          const ref = e.dataset.rich ?? e.dataset.icon ?? e.dataset.count;
          if (ref && /^\$[0-9]$/.test(ref)) e.dataset.src = field(ref.slice(1));
          for (const k of ['color', 'num'] as const) {
            const r2 = e.dataset[k];
            if (r2 && /^\$[0-9]$/.test(r2)) e.dataset[`${k}Src`] = field(r2.slice(1));
          }
        }
      }
      host.append(holder.content);
    });
  }
}

function runDirectives(scope: HTMLElement, p: Params, b: Built): void {
  // data-color="$3" / "key": a colour (#hex or a kit colour name) as --c; data-num="$2": a number as --v
  for (const e of Array.from(scope.querySelectorAll<HTMLElement>('[data-color]'))) {
    const v = (e.dataset.color!.startsWith('$') ? (e.dataset.colorSrc ?? '') : String(p[e.dataset.color!] ?? '')).trim();
    if (/^#[0-9a-f]{3,8}$/i.test(v)) e.style.setProperty('--c', v);
    else if (THEME_COLORS[v.toLowerCase()]) e.style.setProperty('--c', THEME_COLORS[v.toLowerCase()]);
  }
  for (const e of Array.from(scope.querySelectorAll<HTMLElement>('[data-num]'))) {
    const raw = e.dataset.num!.startsWith('$') ? (e.dataset.numSrc ?? '') : String(p[e.dataset.num!] ?? '');
    const n = Number(raw.replace(',', '.').replace(/[^\d.-]/g, ''));
    if (Number.isFinite(n)) e.style.setProperty('--v', String(n));
  }
  for (const e of Array.from(scope.querySelectorAll<HTMLElement>('[data-icon]'))) renderIcon(e, directiveSrc(e, e.dataset.icon!, p));
  for (const e of Array.from(scope.querySelectorAll<HTMLElement>('[data-particles]'))) renderParticles(e);
  for (const e of Array.from(scope.querySelectorAll<HTMLElement>('[data-rich]'))) renderRich(e, directiveSrc(e, e.dataset.rich!, p), b, rowIndex(e));
  for (const e of Array.from(scope.querySelectorAll<HTMLElement>('[data-count]'))) renderCount(e, directiveSrc(e, e.dataset.count!, p), b, rowIndex(e));
  for (const e of Array.from(scope.querySelectorAll<HTMLElement>('[data-clock]'))) renderClock(e, b);
}

/** Lucide icon (inline SVG, stroke = currentColor); an unknown name shows as a text tile ("Ae", "Pr"). */
function renderIcon(e: HTMLElement, name: string): void {
  const n = name.trim();
  e.classList.add('g-icon');
  e.textContent = '';
  const inner = ICONS[n.toLowerCase()];
  if (inner) {
    e.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${num(e.dataset.stroke, 2)}" stroke-linecap="round" stroke-linejoin="round">${inner}</svg>`;
    return;
  }
  if (!n) return;
  const t = el('span', 'g-icon-txt');
  t.textContent = graphemes(n).slice(0, 3).join('');
  e.append(t);
}

/** Deterministic pseudo-random numbers (mulberry32). */
function rng(seed: number): () => number {
  let a = seed >>> 0 || 1;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** data-particles="N": N <i> with --x --y (0..100), --s (0.4..1.4), --d (0..1), --r (0..360), --k (0..1); same seed → same places. */
function renderParticles(e: HTMLElement): void {
  const n = Math.min(80, Math.max(0, Math.round(num(e.dataset.particles, 12))));
  const r = rng(num(e.dataset.seed, 7) * 9973 + n);
  e.classList.add('g-particles');
  for (let i = 0; i < n; i++) {
    const d = el('i');
    d.style.setProperty('--x', (r() * 100).toFixed(2));
    d.style.setProperty('--y', (r() * 100).toFixed(2));
    d.style.setProperty('--s', (0.4 + r()).toFixed(3));
    d.style.setProperty('--d', r().toFixed(3));
    d.style.setProperty('--r', String(Math.round(r() * 360)));
    d.style.setProperty('--k', r().toFixed(3));
    d.style.setProperty('--i', String(i));
    e.append(d);
  }
}

/**
 * data-rich: rich text styled by the template's CSS, animated by
 * data-anim (blur, slideUp, pop, typewriter, sweep, strike), data-by (word,
 * char, line), data-delay ("0.3" or "0.3+0.15i"), data-stagger, data-dur.
 * Highlight box colour: --hl-bg (default theme accent), its text --hl-text.
 */
function renderRich(host: HTMLElement, src: string, b: Built, rowI: number): void {
  host.textContent = '';
  const anim = (host.dataset.anim ?? 'none') as TextAnimKind;
  const by = (host.dataset.by ?? 'word') as AnimBy;
  let runs = parseRich(src);
  if (anim === 'sweep' && !runs.some((r) => r.style.hl)) runs = runs.map((r) => ({ ...r, style: { ...r.style, hl: true as const } }));
  if (anim === 'strike' && !runs.some((r) => r.style.del)) runs = runs.map((r) => ({ ...r, style: { ...r.style, del: true } }));
  const cs = getComputedStyle(host);
  const chars = by === 'char' || anim === 'typewriter';
  const u = layoutWords(host, toWords(runs), {
    chars,
    charBox: unitsNeedBox(anim),
    count: false,
    baseWeight: parseInt(cs.fontWeight, 10) || 700,
    hlColor: 'var(--hl-bg, var(--th-accent))',
    hlText: 'var(--hl-text, #111111)',
    delColor: 'var(--del-color, var(--th-accent))',
  });
  const size = parseFloat(cs.fontSize) || 60;
  const delay = timeAttr(host.dataset.delay, rowI, 0);
  const total = b.item.duration + b.offset;
  animateUnits(b, u, { anim, by, chars, delay, stagger: num(host.dataset.stagger, 0.06), dur: Math.max(0.01, num(host.dataset.dur, 0.45)), latest: Math.max(delay, total - 0.6), size });
  // data-strike="t": the [del] parts are struck through at t (after another animation)
  if (host.dataset.strike && anim !== 'strike') {
    const at = timeAttr(host.dataset.strike, rowI, 1);
    u.delLines.forEach((ln, i) => animate(b, ln, { keyframes: [{ transform: 'scaleX(0)' }, { transform: 'scaleX(1)' }], delay: at + i * 0.3, duration: 0.4, fill: 'both', easing: EASE }));
  }
}

/** Word / char / line animations, highlight sweep, strike-through (shared by data-text and data-rich). */
function animateUnits(b: Built, u: TextUnits, o: { anim: TextAnimKind; by: AnimBy; chars: boolean; delay: number; stagger: number; dur: number; latest: number; size: number }): void {
  const kf = unitKeyframes(o.anim, o.size * 0.28);
  if (kf) {
    const units: HTMLElement[][] = o.chars ? u.chars.map((c) => [c]) : o.by === 'line' ? linesOf(u.words) : u.words.map((w) => [w]);
    const starts = unitStarts(units.length, o.delay, o.anim === 'typewriter' ? Math.max(0.01, o.stagger) : o.stagger, o.latest);
    units.forEach((list, i) => {
      for (const e of list) animate(b, e, { keyframes: kf, delay: starts[i], duration: o.anim === 'typewriter' ? 0.001 : o.dur, fill: 'both', easing: o.anim === 'pop' ? 'ease-out' : EASE });
    });
  }
  if (o.anim === 'sweep') {
    u.hlBgs.forEach((bg, i) => animate(b, bg, { keyframes: [{ transform: 'scaleX(0)' }, { transform: 'scaleX(1)' }], delay: o.delay + i * o.dur * 0.8, duration: o.dur, fill: 'both', easing: EASE }));
  }
  if (o.anim === 'strike') {
    u.delLines.forEach((ln, i) => animate(b, ln, { keyframes: [{ transform: 'scaleX(0)' }, { transform: 'scaleX(1)' }], delay: o.delay + i * o.dur * 0.8, duration: o.dur, fill: 'both', easing: EASE }));
  }
}

/** data-count: the numbers of the text count from data-from (default 0) over data-dur after data-delay. */
function renderCount(host: HTMLElement, src: string, b: Built, rowI: number): void {
  host.textContent = '';
  const text = plainText(src);
  const toks = findNumbers(text);
  const nums: Array<{ el: HTMLElement; tok: (typeof toks)[number] }> = [];
  let pos = 0;
  for (const tok of toks) {
    if (tok.at > pos) host.append(text.slice(pos, tok.at));
    const n = el('span', 'rt-num');
    n.textContent = tok.raw;
    host.append(n);
    nums.push({ el: n, tok });
    pos = tok.at + tok.raw.length;
  }
  if (pos < text.length) host.append(text.slice(pos));
  if (!nums.length) return;
  const from = num(host.dataset.from, 0);
  const delay = timeAttr(host.dataset.delay, rowI, 0.2);
  const dur = Math.max(0.01, num(host.dataset.dur, 1.2));
  // 2.4 C: keep the final width so the layout does not jump while counting,
  // without a gap inside the text ("+0  %"): a host as wide as its text
  // reserves the width itself and grows away from its neighbour; inside a
  // longer text each number keeps its width and grows to the left.
  const k0 = view.width / scene.width || 1;
  const hostW = host.getBoundingClientRect().width;
  const range = document.createRange();
  range.selectNodeContents(host);
  const textW = range.getBoundingClientRect().width;
  if (textW > 0 && hostW - textW < 2 * k0) {
    if (getComputedStyle(host).display === 'inline') host.style.display = 'inline-block';
    host.style.minWidth = `${hostW / k0}px`;
    host.style.whiteSpace = 'nowrap';
    const solid = (x: Node | null): boolean => !!x && (x.nodeType === 1 || !!x.textContent?.trim());
    let next: Node | null = host.nextSibling;
    while (next && !solid(next)) next = next.nextSibling;
    let prev: Node | null = host.previousSibling;
    while (prev && !solid(prev)) prev = prev.previousSibling;
    if (next) host.style.textAlign = 'right';
    else if (prev) host.style.textAlign = 'left';
  } else if (range.getBoundingClientRect().height > parseFloat(getComputedStyle(host).fontSize) * k0 * 1.8) {
    // several lines: keep each number's width so the line breaks never move
    for (const n of nums) {
      n.el.style.display = 'inline-block';
      n.el.style.textAlign = 'right';
      n.el.style.minWidth = `${n.el.getBoundingClientRect().width / k0}px`;
    }
  }
  b.tickers.push((local) => {
    const k = easeOutCubic((local - delay) / dur);
    let out = '';
    for (const n of nums) {
      const v = formatLike(n.tok, from + (n.tok.value - from) * k);
      n.el.textContent = v;
      out += v + ';';
    }
    return out;
  });
}

/** data-clock="mm:ss" | "h:mm:ss": time since the item started (+ data-from seconds). */
function renderClock(host: HTMLElement, b: Built): void {
  const fmt = host.dataset.clock === 'h:mm:ss' ? 'h' : 'm';
  const from = num(host.dataset.from, 0);
  const two = (v: number) => String(v).padStart(2, '0');
  b.tickers.push((local) => {
    const s = Math.max(0, Math.floor(from + Math.max(0, local)));
    const v = fmt === 'h' ? `${Math.floor(s / 3600)}:${two(Math.floor(s / 60) % 60)}:${two(s % 60)}` : `${two(Math.floor(s / 60))}:${two(s % 60)}`;
    if (host.textContent !== v) host.textContent = v;
    return v;
  });
}

// ---------------- subtitles (HTML presets) ----------------

/**
 * 2.4 C — the cue keeps its lines: when shrinking the font (down to 75 %)
 * makes the longest line fit the box, it shrinks; otherwise the size stays and
 * the lines wrap evenly (text-wrap: balance), never leaving one word alone.
 */
function fitSubBox(box: HTMLElement, size: number, maxW: number): void {
  box.style.textWrap = 'balance';
  const keep = { w: box.style.width, ws: box.style.whiteSpace, d: box.style.display };
  box.style.width = 'max-content';
  box.style.whiteSpace = 'nowrap';
  box.style.display = 'block';
  const natural = box.offsetWidth;
  box.style.width = keep.w;
  box.style.whiteSpace = keep.ws;
  box.style.display = keep.d;
  if (natural > maxW && maxW / natural >= 0.75) box.style.fontSize = `${(size * maxW) / natural}px`;
}

function buildSub(item: SceneSubItem, b: Built, emph: HTMLElement): void {
  const st = item.style;
  const W = scene.width;
  const H = scene.height;
  const r = b.root.style;
  // 2.4 E (việc 0): the block can be moved sideways; it stays inside the frame
  const cx = Math.min(0.95, Math.max(0.05, st.posX ?? 0.5)) * W;
  const subW = Math.max(W * 0.3, Math.min(W * 0.9, 2 * Math.min(cx, W - cx) - W * 0.02));
  r.left = `${cx}px`;
  r.top = `${st.posY * H}px`;
  r.width = `${subW}px`;
  r.transform = 'translate(-50%, -50%)';
  const box = el('div', `sub sub-${item.preset}`);
  emph.append(box);
  const size = Math.max(8, st.size);
  box.style.fontSize = `${size}px`;
  box.style.fontFamily = fam(st.font);
  box.style.color = st.color;
  box.style.lineHeight = '1.18';
  if (st.uppercase) box.style.textTransform = 'uppercase';
  if (st.outline) {
    box.style.setProperty('-webkit-text-stroke', `${Math.max(3, size * 0.12)}px ${st.outlineColor}`);
    box.style.setProperty('paint-order', 'stroke fill');
  }
  box.style.textShadow = `0 ${size * 0.06}px ${size * 0.3}px rgba(0,0,0,.45)`;
  const words: Word[] = item.words.map((w, i) => ({ pieces: [{ text: w.text, style: w.emph && item.preset === 'highlight' ? { hl: true } : {} }], br: w.br, index: i }));
  const opts = { chars: false, charBox: false, count: false, baseWeight: 800, hlColor: st.accent, hlText: '#111111', delColor: st.accent };

  if (item.preset === 'serif') {
    const firstEmph = item.words.findIndex((w) => w.emph);
    const l1Words = (firstEmph < 0 ? words : words.slice(0, firstEmph)).map((w) => ({ ...w, br: false }));
    const l2Words = firstEmph < 0 ? [] : words.slice(firstEmph).map((w) => ({ ...w, br: false }));
    const l1 = el('div', 'sub-l1');
    l1.style.fontWeight = '600';
    if (l2Words.length) l1.style.fontSize = '0.62em';
    const l2 = el('div', 'sub-l2');
    l2.style.fontFamily = fam(st.emphFont);
    l2.style.fontStyle = 'italic';
    l2.style.fontWeight = '700';
    l2.style.fontSize = '1.5em';
    l2.style.lineHeight = '1.05';
    const u1 = layoutWords(l1, l1Words, opts);
    const u2 = layoutWords(l2, l2Words, { ...opts, colorOf: (w) => (item.words[w.index]?.emph ? st.accent : undefined) });
    box.append(l1);
    if (l2Words.length) box.append(l2);
    fitSubBox(box, size, subW);
    const all = [...u1.words, ...u2.words];
    all.forEach((w, i) => {
      const fs = i < u1.words.length ? size * (l2Words.length ? 0.62 : 1) : size * 1.5;
      const t = item.words[i]?.start ?? 0;
      animate(b, w, {
        keyframes: [
          { opacity: 0, filter: `blur(${fs * 0.22}px)`, transform: 'translateY(.12em)' },
          { opacity: 1, filter: 'blur(0px)', transform: 'none' },
        ],
        delay: t,
        duration: 0.4,
        fill: 'both',
        easing: EASE,
      });
    });
    return;
  }

  box.style.fontWeight = '800';
  const u = layoutWords(box, words, opts);
  fitSubBox(box, size, subW - size * 0.5);
  if (item.preset === 'highlight') {
    u.words.forEach((w, i) => {
      const t = item.words[i]?.start ?? 0;
      animate(b, w, {
        keyframes: [
          { opacity: 0, transform: 'scale(.6) translateY(.15em)' },
          { opacity: 1, transform: 'scale(1.06)', offset: 0.7 },
          { opacity: 1, transform: 'none' },
        ],
        delay: t,
        duration: 0.18,
        fill: 'both',
        easing: 'ease-out',
      });
    });
    // the box of emphasised words grows word by word as they are said (2.4 C:
    // a run of several words no longer shows an empty box past the last word said)
    let k = 0;
    const SWEEP = 0.22;
    for (let i = 0; i < item.words.length; i++) {
      if (!item.words[i].emph || (i > 0 && item.words[i - 1].emph && !item.words[i].br)) continue;
      const run = [i];
      while (run[run.length - 1] + 1 < item.words.length && item.words[run[run.length - 1] + 1].emph && !item.words[run[run.length - 1] + 1].br) run.push(run[run.length - 1] + 1);
      const bg = u.hlBgs[k++];
      if (!bg) continue;
      // width reached after each word ~ its share of the characters
      const lens = run.map((j) => Array.from(item.words[j].text).length + (j === run[0] ? 0 : 1));
      const total = lens.reduce((a, x) => a + x, 0) || 1;
      const t0 = item.words[run[0]].start;
      const D = Math.max(SWEEP, item.words[run[run.length - 1]].start - t0 + SWEEP);
      const frames: Keyframe[] = [{ offset: 0, transform: 'scaleX(0)' }];
      let acc = 0;
      let last = 0;
      run.forEach((j, n) => {
        const from = acc / total;
        acc += lens[n];
        const a = Math.max(last, Math.min(1, (item.words[j].start - t0) / D));
        const z = Math.max(a, Math.min(1, (item.words[j].start - t0 + SWEEP) / D));
        if (n > 0) frames.push({ offset: a, transform: `scaleX(${from.toFixed(4)})` });
        frames.push({ offset: z, transform: `scaleX(${(acc / total).toFixed(4)})` });
        last = z;
      });
      if (frames[frames.length - 1].offset !== 1) frames.push({ offset: 1, transform: 'scaleX(1)' });
      animate(b, bg, { keyframes: frames, delay: t0, duration: D, fill: 'both', easing: 'linear' });
    }
    return;
  }
  if (item.preset === 'follow') {
    buildFollow(item, b, box, u.words);
    return;
  }
  // karaoke: every word shown, the spoken one (and those before) in the accent colour
  animate(b, box, { keyframes: [{ opacity: 0 }, { opacity: 1 }], delay: 0, duration: 0.12, fill: 'both', easing: 'linear' });
  u.words.forEach((w, i) => {
    const wd = item.words[i];
    if (!wd) return;
    animate(b, w, { keyframes: [{ color: st.color }, { color: st.accent }], delay: wd.start, duration: 0.05, fill: 'forwards', easing: 'linear' });
    animate(b, w, { keyframes: [{ transform: 'scale(1)' }, { transform: 'scale(1.12)' }, { transform: 'scale(1)' }], delay: wd.start, duration: Math.min(0.4, Math.max(0.12, wd.end - wd.start)), fill: 'none', easing: 'ease-in-out' });
  });
}

/** Dark or white text, whichever reads better on `hex`. */
function textOn(hex: string): string {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex);
  if (!m) return '#111111';
  const v = parseInt(m[1], 16);
  const lin = (c: number) => {
    const x = c / 255;
    return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
  };
  const L = 0.2126 * lin((v >> 16) & 255) + 0.7152 * lin((v >> 8) & 255) + 0.0722 * lin(v & 255);
  return L > 0.36 ? '#111111' : '#ffffff';
}

/**
 * 2.4 C — "Chữ đuổi": each word appears when it is said, a box in the accent
 * colour slides from word to word under the word being said, starting when
 * the word is said (jumps when the line changes); words already said go back
 * to the text colour.
 */
function buildFollow(item: SceneSubItem, b: Built, box: HTMLElement, wordEls: HTMLElement[]): void {
  const st = item.style;
  box.style.position = 'relative';
  box.style.isolation = 'isolate';
  const fs = parseFloat(box.style.fontSize) || st.size;
  const cursor = el('i', 'sub-cursor');
  cursor.style.background = st.accent;
  cursor.style.borderRadius = `${fs * 0.2}px`;
  box.prepend(cursor);
  const padX = fs * 0.14;
  const padY = fs * 0.02;
  const rects = wordEls.map((w) => ({ left: w.offsetLeft - padX, top: w.offsetTop - padY, width: w.offsetWidth + padX * 2, height: w.offsetHeight + padY * 2 }));
  const times = wordEls.map((_, i) => item.words[i]?.start ?? 0);
  const n = Math.min(rects.length, times.length);
  if (!n) return;
  const active = textOn(st.accent);
  wordEls.forEach((w, i) => {
    const t = times[i] ?? 0;
    animate(b, w, {
      keyframes: [
        { opacity: 0, transform: 'translateY(.22em) scale(.92)' },
        { opacity: 1, transform: 'none' },
      ],
      delay: t,
      duration: 0.14,
      fill: 'both',
      easing: EASE,
    });
    animate(b, w, { keyframes: [{ color: active, textShadow: 'none' }, { color: active, textShadow: 'none' }], delay: t, duration: 0.01, fill: 'forwards', easing: 'linear' });
    if (i + 1 < n) animate(b, w, { keyframes: [{ color: st.color }, { color: st.color }], delay: times[i + 1], duration: 0.01, fill: 'forwards', easing: 'linear' });
  });
  const px = (r: (typeof rects)[number]) => ({ left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px` });
  const D = Math.max(item.duration, times[n - 1] + 0.3);
  const off = (t: number) => Math.min(1, Math.max(0, t / D));
  const frames: Keyframe[] = [{ offset: 0, ...px(rects[0]) }];
  let last = 0;
  const push = (o: number, r: (typeof rects)[number]) => {
    o = Math.max(last, o);
    frames.push({ offset: o, ...px(r) });
    last = o;
  };
  push(off(times[0]), rects[0]);
  // the box leaves a word when the next one is said and reaches it 0.08 s later
  // (never ahead of the voice); on a new line it jumps
  for (let i = 1; i < n; i++) {
    const gap = i + 1 < n ? Math.max(0, times[i + 1] - times[i]) : 1;
    const sameLine = Math.abs(rects[i].top - rects[i - 1].top) < fs * 0.3;
    const slide = sameLine ? Math.min(0.08, gap / 2) : 0.001;
    push(off(times[i]), rects[i - 1]);
    push(off(times[i] + slide), rects[i]);
  }
  if (last < 1) frames.push({ offset: 1, ...px(rects[n - 1]) });
  animate(b, cursor, { keyframes: frames, delay: 0, duration: D, fill: 'both', easing: 'linear' });
  animate(b, cursor, { keyframes: [{ opacity: 0, transform: 'scale(.8)' }, { opacity: 1, transform: 'none' }], delay: times[0], duration: 0.12, fill: 'both', easing: EASE });
}

// ---------------- seeking ----------------

/** 2.4 C — visible box of an item (union of its content), 0..1 of the frame; null when not shown. */
function itemBox(id: string): NormBox | null {
  const b = built.get(id);
  if (!b) return null;
  const host = stage.getBoundingClientRect();
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  const parts = b.root.querySelectorAll<HTMLElement>('.g-emph > *');
  for (const e of Array.from(parts.length ? parts : [b.root])) {
    const r = e.getBoundingClientRect();
    if (r.width < 1 || r.height < 1) continue;
    x0 = Math.min(x0, r.left);
    y0 = Math.min(y0, r.top);
    x1 = Math.max(x1, r.right);
    y1 = Math.max(y1, r.bottom);
  }
  if (!Number.isFinite(x0) || host.width < 1 || host.height < 1) return null;
  return { x: (x0 - host.left) / host.width, y: (y0 - host.top) / host.height, w: (x1 - x0) / host.width, h: (y1 - y0) / host.height };
}

function applySeek(t: number): number {
  lastT = t;
  const active = new Set<string>();
  const order = scene.items.slice().sort((a, b) => a.z - b.z);
  for (const it of order) {
    if (!(t >= it.start && t < it.start + it.duration)) continue;
    active.add(it.id);
    const key = `${fontsVersion}|${JSON.stringify(it)}`;
    let b = built.get(it.id);
    if (b && b.key !== key) {
      destroy(b);
      b = undefined;
    }
    if (!b) built.set(it.id, build(it, key));
  }
  for (const [id, b] of built) {
    if (!active.has(id)) {
      destroy(b);
      built.delete(id);
    }
  }
  for (const b of built.values()) {
    const local = t - b.item.start + b.offset;
    for (const a of b.anims) a.currentTime = Math.max(0, local) * 1000;
    b.tickerOut = b.tickers.map((f) => f(local) ?? '');
  }
  return built.size;
}

/**
 * 2.4 C — what the graphics layer shows at the last seek: items, the progress
 * of each animation (null outside its active phase), counters / clocks. Two
 * seeks with the same key give the same pixels, so the export can reuse the
 * previous frame (§ C5) instead of waiting for a new paint.
 */
function stateKey(): string {
  const parts: string[] = [String(fontsVersion), `${view.width}x${view.height}`];
  for (const [id, b] of built) {
    parts.push(id);
    for (const a of b.anims) {
      const ct = a.effect?.getComputedTiming();
      parts.push(ct?.progress == null ? 'n' : `${ct.progress.toFixed(4)}:${ct.currentIteration ?? 0}`);
    }
    parts.push(...b.tickerOut);
  }
  return parts.join('|');
}
let lastKey = '';

const raf = () => new Promise<void>((r) => requestAnimationFrame(() => r()));

/** Export window API (called by the main process with executeJavaScript). */
const api = {
  /** Scene + fonts (base64), stage size in device px, marker row on. */
  async load(s: Scene, fonts: SceneFont[], width: number, height: number): Promise<number> {
    exportMode = true;
    seqEl.style.display = 'block';
    view = { width, height };
    scene = s;
    setTheme(s);
    setTemplates(s.templates);
    setView(width, height);
    lastKey = '';
    await addFonts(fonts);
    await fontsPending;
    await document.fonts.ready;
    return s.items.length;
  },
  /**
   * Show time t; the marker row below the picture carries `seq` (RGB) so the
   * capture keeps only a frame painted after this seek (spike lesson 1).
   */
  async seek(t: number, seq: number, force = false): Promise<{ n: number; same: boolean }> {
    await fontsPending;
    const n = applySeek(t);
    const key = stateKey();
    if (key === lastKey && !force) return { n, same: true };
    lastKey = key;
    seqEl.style.background = `rgb(${(seq >> 16) & 255},${(seq >> 8) & 255},${seq & 255})`;
    await document.fonts.ready;
    await raf();
    await raf();
    return { n, same: false };
  },
  /** State key at time t (tests). */
  keyAt(t: number): string {
    applySeek(t);
    return stateKey();
  },
};
(window as unknown as { __gfx: typeof api }).__gfx = api;

window.addEventListener('message', (e: MessageEvent<RuntimeIn>) => {
  const m = e.data;
  if (!m || typeof m !== 'object') return;
  try {
    switch (m.type) {
      case 'scene':
        setScene(m.scene);
        break;
      case 'fonts':
        void addFonts(m.fonts);
        break;
      case 'view':
        setView(m.width, m.height);
        applySeek(lastT);
        break;
      case 'seek': {
        const n = applySeek(m.t);
        post({ type: 'seeked', t: m.t, active: n });
        break;
      }
      case 'bounds': {
        const keep = lastT;
        applySeek(m.t);
        const box = itemBox(m.id);
        applySeek(keep);
        post({ type: 'bounds', req: m.req, box });
        break;
      }
    }
  } catch (err) {
    post({ type: 'error', message: (err as Error)?.message ?? String(err) });
  }
});

setView(view.width, view.height);
post({ type: 'ready' });
