// 2.4 B — HTML graphics runtime. Bundled to one IIFE script (vite plugin
// "graphics-runtime") and embedded in the host page:
//   - preview: a sandboxed <iframe srcdoc> over the preview canvas, driven by
//     postMessage (scene, fonts, view size, seek);
//   - desktop export: an offscreen transparent Electron window, driven by
//     window.__gfx.load() / seek(t, seq) and captured frame by frame.
// Only Web Animations, created paused, seeked from the timeline time; nothing
// reads a clock, so the same t always gives the same pixels.
import type { RuntimeIn, RuntimeOut, Scene, SceneFont, SceneItem, SceneSubItem, SceneTplItem, TemplateProperty } from '../types';
import { STAGE_W } from '../types';
import { findNumbers, formatLike, graphemes, parseRich, plainText, toWords, type Run, type RunStyle, type Word } from './richtext';
import { EASE, easeOutCubic, evenWordTimes, itemAnimations, unitKeyframes, unitsNeedBox, unitStarts, type AnimBy, type AnimSpec, type EmphKind, type InKind, type TextAnimKind } from './anims';

type Params = Record<string, string | number | boolean>;

interface Built {
  key: string;
  item: SceneItem;
  root: HTMLElement;
  anims: Animation[];
  tickers: Array<(local: number) => void>;
  offset: number;
}

const BASE_CSS = `
html,body{margin:0;padding:0;background:transparent;overflow:hidden}
#stage{position:absolute;left:0;top:0;transform-origin:0 0;overflow:hidden;font-family:"Be Vietnam Pro",sans-serif}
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

function setScene(s: Scene): void {
  scene = s;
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
  const b: Built = { key, item, root, anims: [], tickers: [], offset: 0 };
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
  r.transform = `translate(-50%, -50%) rotate(${num(p.rotate, 0)}deg)`;
  const markup = tplMarkup.get(item.templateId);
  if (markup === undefined) {
    emph.className += ' g-missing';
    emph.textContent = `Thiếu mẫu đồ họa "${item.templateId}"`;
    return;
  }
  emph.innerHTML = markup.replace(/\{\{\s*([a-zA-Z][\w]*)\s*\}\}/g, (_m, k: string) => escapeHtml(plainText(String(p[k] ?? ''))));
  for (const t of Array.from(emph.querySelectorAll<HTMLElement>('[data-text]'))) renderText(t, String(p[t.dataset.text!] ?? ''), p, item, b);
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

/** Style of a run of the markup on its span. */
function styleRun(s: HTMLElement, st: RunStyle, baseWeight: number): void {
  if (st.w) s.style.fontWeight = String(st.w);
  else if (st.b) s.style.fontWeight = String(Math.max(800, baseWeight));
  if (st.i) s.style.fontStyle = 'italic';
  if (st.c) s.style.color = st.c;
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
          bg.style.background = hl === true ? o.hlColor : hl;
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
  const kf = unitKeyframes(anim, size * 0.28);
  if (kf) {
    const units: HTMLElement[][] = chars ? u.chars.map((c) => [c]) : by === 'line' ? linesOf(u.words) : u.words.map((w) => [w]);
    const starts = unitStarts(units.length, delay, anim === 'typewriter' ? Math.max(0.01, stagger) : stagger, latest);
    units.forEach((list, i) => {
      for (const e of list) animate(b, e, { keyframes: kf, delay: starts[i], duration: anim === 'typewriter' ? 0.001 : textDur, fill: 'both', easing: anim === 'pop' ? 'ease-out' : EASE });
    });
  }
  if (anim === 'sweep') {
    u.hlBgs.forEach((bg, i) => animate(b, bg, { keyframes: [{ transform: 'scaleX(0)' }, { transform: 'scaleX(1)' }], delay: delay + i * textDur * 0.8, duration: textDur, fill: 'both', easing: EASE }));
  }
  if (anim === 'strike') {
    u.delLines.forEach((ln, i) => animate(b, ln, { keyframes: [{ transform: 'scaleX(0)' }, { transform: 'scaleX(1)' }], delay: delay + i * textDur * 0.8, duration: textDur, fill: 'both', easing: EASE }));
  }
  if (anim === 'count' && u.nums.length) {
    // the final width is kept so the text does not jump while counting
    for (const n of u.nums) n.el.style.minWidth = `${n.el.getBoundingClientRect().width / (view.width / scene.width || 1)}px`;
    b.tickers.push((local) => {
      const k = easeOutCubic((local - delay) / textDur);
      for (const n of u.nums) n.el.textContent = formatLike(n.tok, n.tok.value * k);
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

// ---------------- subtitles (HTML presets) ----------------

function buildSub(item: SceneSubItem, b: Built, emph: HTMLElement): void {
  const st = item.style;
  const W = scene.width;
  const H = scene.height;
  const r = b.root.style;
  r.left = `${W / 2}px`;
  r.top = `${st.posY * H}px`;
  r.width = `${W * 0.9}px`;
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
    // the box of an emphasised word sweeps in when its word is said
    let k = 0;
    item.words.forEach((w, i) => {
      if (!w.emph) return;
      const bg = u.hlBgs[k];
      const prevEmph = i > 0 && item.words[i - 1].emph && !w.br;
      if (!prevEmph && bg) {
        animate(b, bg, { keyframes: [{ transform: 'scaleX(0)' }, { transform: 'scaleX(1)' }], delay: w.start, duration: 0.22, fill: 'both', easing: EASE });
        k++;
      }
    });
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

// ---------------- seeking ----------------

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
    for (const f of b.tickers) f(local);
  }
  return built.size;
}

const raf = () => new Promise<void>((r) => requestAnimationFrame(() => r()));

/** Export window API (called by the main process with executeJavaScript). */
const api = {
  /** Scene + fonts (base64), stage size in device px, marker row on. */
  async load(s: Scene, fonts: SceneFont[], width: number, height: number): Promise<number> {
    exportMode = true;
    seqEl.style.display = 'block';
    view = { width, height };
    scene = s;
    setTemplates(s.templates);
    setView(width, height);
    await addFonts(fonts);
    await fontsPending;
    await document.fonts.ready;
    return s.items.length;
  },
  /**
   * Show time t; the marker row below the picture carries `seq` (RGB) so the
   * capture keeps only a frame painted after this seek (spike lesson 1).
   */
  async seek(t: number, seq: number): Promise<number> {
    await fontsPending;
    const n = applySeek(t);
    seqEl.style.background = `rgb(${(seq >> 16) & 255},${(seq >> 8) & 255},${seq & 255})`;
    await document.fonts.ready;
    await raf();
    await raf();
    return n;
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
    }
  } catch (err) {
    post({ type: 'error', message: (err as Error)?.message ?? String(err) });
  }
});

setView(view.width, view.height);
post({ type: 'ready' });
