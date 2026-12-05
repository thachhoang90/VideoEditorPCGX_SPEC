// 2.4 B — graphics model: template library, template validator, parameters
// with defaults, scene building for the runtime (graphics of the "Đồ họa" lane
// and HTML subtitle presets), splitting. Pure (no DOM): unit-tested.
import { isSfxKind, SFX_KINDS } from '../core/sfx';
import type { GraphicClip, GraphicParamValue, ProjectDoc, SubtitleCue, SubtitlePreset, SubtitleStyle, TranscriptWord } from '../core/types';
import { uid } from '../core/timeline';
import { imagesInDrawOrder, items, getTrack, subtitleStyle } from '../core/tracks';
import type { ParamSpec, Scene, SceneItem, SceneSubItem, SubWord, TemplateDef, TemplateMeta, TemplateSchema, Theme } from './types';
import { STAGE_W } from './types';
import { subtitlePosX } from '../core/overlays';
import { markupFamilies, plainText } from './runtime/richtext';
import { expandSchema, THEME_VAR } from './common';
import { cssFamily, DEFAULT_THEME, mixHex, onBackgroundVars } from './theme';

const TYPES = ['text', 'richtext', 'number', 'color', 'select', 'bool', 'font', 'list'];
const THEME_KEYS = ['primary', 'accent', 'accent2', 'text', 'card', 'cardText', 'muted', 'bg', 'bg2', 'titleFont', 'bodyFont'];
const KEY = /^[a-zA-Z][a-zA-Z0-9_]{0,39}$/;
const HEX = /^#[0-9a-f]{6}$/i;

// ---------------- template library ----------------

const htmlFiles = import.meta.glob('./templates/*/template.html', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;
const schemaFiles = import.meta.glob('./templates/*/schema.json', { import: 'default', eager: true }) as Record<string, TemplateSchema>;
const metaFiles = import.meta.glob('./templates/*/meta.json', { import: 'default', eager: true }) as Record<string, TemplateMeta>;

function folderOf(p: string): string {
  return p.split('/').slice(-2, -1)[0];
}

export interface TemplateProblem {
  templateId: string;
  message: string;
}

/** Bundled templates that pass the validator, and the problems of the others. */
function loadTemplates(): { list: TemplateDef[]; problems: TemplateProblem[] } {
  const list: TemplateDef[] = [];
  const problems: TemplateProblem[] = [];
  for (const [p, html] of Object.entries(htmlFiles)) {
    const id = folderOf(p);
    const schema = Object.entries(schemaFiles).find(([q]) => folderOf(q) === id)?.[1];
    const meta = Object.entries(metaFiles).find(([q]) => folderOf(q) === id)?.[1];
    if (!schema || !meta) {
      problems.push({ templateId: id, message: 'thiếu schema.json hoặc meta.json' });
      continue;
    }
    const def: TemplateDef = { id, html, schema: expandSchema(schema), meta };
    const errs = validateTemplate(def);
    if (errs.length) problems.push(...errs.map((message) => ({ templateId: id, message })));
    else list.push(def);
  }
  return { list: list.sort((a, b) => a.meta.name.localeCompare(b.meta.name, 'vi')), problems };
}

const LOADED = loadTemplates();
export const TEMPLATES: TemplateDef[] = LOADED.list;
export const TEMPLATE_PROBLEMS: TemplateProblem[] = LOADED.problems;

export function templateById(id: string): TemplateDef | undefined {
  return TEMPLATES.find((t) => t.id === id);
}

// ---------------- validator ----------------

/**
 * Problems of a template (empty = usable):
 * - meta: id = folder, name, group, duration > 0, licence and source given;
 * - schema: unique keys, known types, defaults of the right type and inside the limits;
 * - html: no <script> (only the runtime runs code), nothing loaded from outside
 *   (http, //, url() to a file: the export must not depend on the network),
 *   every {{key}} / data-text names a parameter;
 * - CSS animations that end hidden (exits) must not fill "both" / "backwards"
 *   (their first keyframe would hide the item from second 0 — spike lesson 4).
 */
export function validateTemplate(def: TemplateDef): string[] {
  const e: string[] = [];
  const m = def.meta;
  if (!m || m.id !== def.id) e.push(`meta.json: "id" phải là "${def.id}" (tên thư mục)`);
  if (!m?.name?.trim()) e.push('meta.json: thiếu "name"');
  if (!m?.group?.trim()) e.push('meta.json: thiếu "group"');
  if (!(typeof m?.defaultDuration === 'number' && m.defaultDuration > 0 && m.defaultDuration <= 600)) e.push('meta.json: "defaultDuration" phải trong 0–600 giây');
  if (!m?.license?.trim() || !m?.source?.trim()) e.push('meta.json: thiếu "license" hoặc "source"');
  if (m?.sfx !== undefined) {
    const s = m.sfx as unknown;
    const ok = isSfxKind(s) || (!!s && typeof s === 'object' && Object.entries(s).every(([k, v]) => (k === 'in' || k === 'out') && isSfxKind(v)));
    if (!ok) e.push(`meta.json: "sfx" phải là một tiếng (${SFX_KINDS.join(', ')}) hoặc { "in": …, "out": … }`);
  }
  const params = def.schema?.params;
  if (!Array.isArray(params)) {
    e.push('schema.json: thiếu "params"');
    return e;
  }
  const keys = new Set<string>();
  for (const p of params) {
    const where = `schema.json "${p?.key}"`;
    if (!p || !KEY.test(p.key)) {
      e.push(`schema.json: khóa không hợp lệ ${JSON.stringify(p?.key)}`);
      continue;
    }
    if (keys.has(p.key)) e.push(`${where}: khóa bị trùng`);
    keys.add(p.key);
    if (!TYPES.includes(p.type)) e.push(`${where}: kiểu "${p.type}" không có`);
    if (!p.label?.trim()) e.push(`${where}: thiếu "label"`);
    const d = p.default;
    switch (p.type) {
      case 'number':
        if (typeof d !== 'number') e.push(`${where}: mặc định phải là số`);
        else if ((p.min !== undefined && d < p.min) || (p.max !== undefined && d > p.max)) e.push(`${where}: mặc định ngoài giới hạn`);
        if (p.min !== undefined && p.max !== undefined && p.min > p.max) e.push(`${where}: min > max`);
        break;
      case 'bool':
        if (typeof d !== 'boolean') e.push(`${where}: mặc định phải là true/false`);
        break;
      case 'color':
        if (typeof d !== 'string' || !(HEX.test(d) || (p.theme && d === ''))) e.push(`${where}: mặc định phải là màu #rrggbb${p.theme ? ' hoặc "" (theo bộ phong cách)' : ''}`);
        break;
      case 'select':
        if (!Array.isArray(p.options) || !p.options.length) e.push(`${where}: thiếu "options"`);
        else if (!p.options.some((o) => o.value === String(d))) e.push(`${where}: mặc định không có trong "options"`);
        break;
      default:
        if (typeof d !== 'string') e.push(`${where}: mặc định phải là chữ`);
    }
  }
  for (const p of params) if (p?.showIf && !keys.has(p.showIf.key)) e.push(`schema.json "${p.key}": showIf trỏ tới "${p.showIf.key}" không có`);
  for (const p of params) {
    if (p?.theme === undefined) continue;
    if (!THEME_KEYS.includes(p.theme)) e.push(`schema.json "${p.key}": theme "${p.theme}" không có`);
    else if (p.type !== 'color' && p.type !== 'font') e.push(`schema.json "${p.key}": chỉ tham số màu / font mới theo bộ phong cách`);
  }
  for (const k of ['_offset']) if (keys.has(k)) e.push(`schema.json: "${k}" là khóa riêng của app`);
  const html = def.html ?? '';
  if (/<script\b/i.test(html)) e.push('template.html: không được có <script> (hoạt ảnh do runtime chạy)');
  if (/\bon[a-z]+\s*=/i.test(html)) e.push('template.html: không được có thuộc tính sự kiện (onclick=…)');
  if (/(https?:)?\/\/[a-z0-9.-]+\.[a-z]{2,}/i.test(html) || /@import/i.test(html) || /url\(\s*['"]?(?!data:|#)/i.test(html)) e.push('template.html: không được tải gì từ ngoài (http, //, @import, url(file)) — xuất video phải chạy không cần mạng');
  for (const m2 of html.matchAll(/\{\{\s*([a-zA-Z][\w]*)\s*\}\}/g)) if (!keys.has(m2[1])) e.push(`template.html: {{${m2[1]}}} không có trong schema.json`);
  for (const m2 of html.matchAll(/data-text\s*=\s*["']([^"']+)["']/g)) {
    const p = params.find((x) => x.key === m2[1]);
    if (!p) e.push(`template.html: data-text="${m2[1]}" không có trong schema.json`);
    else if (p.type !== 'text' && p.type !== 'richtext') e.push(`template.html: data-text="${m2[1]}" phải là tham số kiểu chữ`);
  }
  // 2.4 C directives: a parameter key, "$n" (field n of a list line) or "@literal"
  for (const m2 of html.matchAll(/data-(rich|count|icon|list|color|num)\s*=\s*["']([^"']*)["']/g)) {
    const [, dir, ref] = m2;
    if (ref.startsWith('$') && dir !== 'list') {
      if (!/^\$[0-9]$/.test(ref)) e.push(`template.html: data-${dir}="${ref}" phải là $0…$9`);
      continue;
    }
    if (ref.startsWith('@') && dir === 'icon') continue;
    const p = params.find((x) => x.key === ref);
    if (!p) e.push(`template.html: data-${dir}="${ref}" không có trong schema.json`);
    else if (dir === 'list' && p.type !== 'list') e.push(`template.html: data-list="${ref}" phải là tham số kiểu danh sách`);
    else if (dir !== 'list' && !['text', 'richtext', 'list', 'select', ...(dir === 'count' || dir === 'num' ? ['number'] : []), ...(dir === 'color' ? ['color'] : [])].includes(p.type)) e.push(`template.html: data-${dir}="${ref}" không dùng được với tham số kiểu ${p.type}`);
  }
  e.push(...exitFillProblems(html));
  return e;
}

/** CSS animations whose keyframes end hidden (opacity 0) must not fill backwards. */
export function exitFillProblems(css: string): string[] {
  const out: string[] = [];
  const exits = new Set<string>();
  for (const m of css.matchAll(/@keyframes\s+([\w-]+)\s*\{([\s\S]*?\}\s*)\}/g)) {
    const body = m[2];
    const last = /(?:to|100%)\s*\{([^}]*)\}/.exec(body);
    if (last && /opacity\s*:\s*0(?:\.0+)?\s*(;|$)/.test(last[1])) exits.add(m[1]);
  }
  if (!exits.size) return out;
  for (const m of css.matchAll(/animation(?:-name)?\s*:\s*([^;}]+)/g)) {
    const decl = m[1];
    const names = [...exits].filter((n) => new RegExp(`(^|[\\s,])${n}([\\s,]|$)`).test(decl));
    if (!names.length) continue;
    const fillDecl = /animation-fill-mode\s*:\s*([^;}]+)/.exec(css.slice(m.index ?? 0, (m.index ?? 0) + 400))?.[1] ?? '';
    if (/\b(both|backwards)\b/.test(decl) || /\b(both|backwards)\b/.test(fillDecl)) out.push(`template.html: hoạt ảnh ra "${names.join(', ')}" phải dùng fill "forwards", không dùng "both"/"backwards" (mục 7.1, bài học 4)`);
  }
  return out;
}

// ---------------- parameters ----------------

/** Value of a parameter checked against its spec (wrong type / out of range → default). */
export function coerceParam(spec: ParamSpec, v: GraphicParamValue | undefined): GraphicParamValue {
  if (v === undefined) return spec.default;
  switch (spec.type) {
    case 'number': {
      const n = typeof v === 'number' ? v : Number(v);
      if (!Number.isFinite(n)) return spec.default;
      return Math.min(spec.max ?? Infinity, Math.max(spec.min ?? -Infinity, n));
    }
    case 'bool':
      return typeof v === 'boolean' ? v : v === 'true';
    case 'color':
      return typeof v === 'string' && (HEX.test(v) || (spec.theme && v === '')) ? v : spec.default;
    case 'select':
      return spec.options?.some((o) => o.value === String(v)) ? String(v) : spec.default;
    default:
      return typeof v === 'string' ? v : String(v);
  }
}

/**
 * All parameters of a graphic: its own values (checked) over the defaults;
 * extra keys (e.g. _offset) kept. 2.4 C: a theme-linked parameter left empty
 * takes the value of the theme (style kit).
 */
export function resolveParams(def: TemplateDef | undefined, params: Record<string, GraphicParamValue>, theme: Theme = DEFAULT_THEME): Record<string, GraphicParamValue> {
  if (!def) return { ...params };
  const out: Record<string, GraphicParamValue> = {};
  for (const [k, v] of Object.entries(params)) if (k.startsWith('_')) out[k] = v;
  for (const spec of def.schema.params) {
    let v = coerceParam(spec, params[spec.key]);
    if (spec.theme && v === '') v = theme[spec.theme] as GraphicParamValue;
    out[spec.key] = v;
  }
  return out;
}

/**
 * CSS variables and data attributes of a graphic for the runtime:
 * --p-<key> for numbers (unitless), colours, fonts (family list), bools (1/0)
 * and selects; theme-linked parameters also set their --th-* variable so the
 * template's CSS (which reads the theme) follows the override.
 */
export function paramVars(def: TemplateDef | undefined, params: Record<string, GraphicParamValue>, raw?: Record<string, GraphicParamValue>): { vars: Record<string, string>; attrs: Record<string, string> } {
  const vars: Record<string, string> = {};
  const attrs: Record<string, string> = {};
  for (const spec of def?.schema.params ?? []) {
    const v = params[spec.key];
    if (v === undefined) continue;
    switch (spec.type) {
      case 'number':
        vars[`--p-${spec.key}`] = String(v);
        break;
      case 'color':
        if (typeof v === 'string' && HEX.test(v)) vars[`--p-${spec.key}`] = v;
        break;
      case 'font':
        if (typeof v === 'string' && v) vars[`--p-${spec.key}`] = cssFamily(v);
        break;
      case 'bool':
        vars[`--p-${spec.key}`] = v === true ? '1' : '0';
        attrs[`data-p-${spec.key.toLowerCase()}`] = v === true ? '1' : '0';
        break;
      case 'select':
        attrs[`data-p-${spec.key.toLowerCase()}`] = String(v);
        break;
    }
    // a theme-linked value the user set overrides the theme variable on this item
    // (raw given and empty = it follows the kit: the stage variable applies)
    const own = !raw || (raw[spec.key] !== undefined && raw[spec.key] !== '');
    if (spec.theme && THEME_VAR[spec.theme] && vars[`--p-${spec.key}`] && own) vars[THEME_VAR[spec.theme]] = vars[`--p-${spec.key}`];
  }
  return { vars, attrs };
}

/** Should the field be shown (showIf)? */
export function paramVisible(spec: ParamSpec, values: Record<string, GraphicParamValue>): boolean {
  const c = spec.showIf;
  if (!c) return true;
  const v = values[c.key];
  if (c.in && !c.in.some((x) => String(x) === String(v))) return false;
  if (c.not && c.not.some((x) => String(x) === String(v))) return false;
  return true;
}

/** New graphic from a template (and a preset) at timeline time `start`. */
export function makeGraphicClip(def: TemplateDef, start: number, presetId?: string, row = 0): GraphicClip {
  const preset = def.meta.presets?.find((p) => p.id === presetId);
  return {
    id: uid('g'),
    templateId: def.id,
    start: Math.max(0, start),
    duration: preset?.duration ?? def.meta.defaultDuration,
    row,
    params: { ...(preset?.params ?? {}) },
  };
}

/** Label of a graphic on the timeline: its text without markup. */
export function graphicLabel(c: GraphicClip): string {
  const def = templateById(c.templateId);
  const textKey = def?.schema.params.find((p) => p.type === 'richtext' || p.type === 'text')?.key;
  const raw = textKey ? (c.params[textKey] ?? def?.schema.params.find((p) => p.key === textKey)?.default) : undefined;
  const txt = typeof raw === 'string' ? plainText(raw).replace(/\s+/g, ' ').trim() : '';
  return txt || def?.meta.name || `Mẫu thiếu: ${c.templateId}`;
}

/**
 * Split a graphic at timeline time t: the first part does not exit, the second
 * does not enter again and continues the animations where they were (_offset).
 */
export function splitGraphicClip(c: GraphicClip, t: number): GraphicClip[] {
  if (t <= c.start + 0.05 || t >= c.start + c.duration - 0.05) return [c];
  const cut = t - c.start;
  const offset = (typeof c.params._offset === 'number' ? c.params._offset : 0) + cut;
  return [
    { ...c, duration: cut, params: { ...c.params, out: 'none' } },
    { ...c, id: uid('g'), start: t, duration: c.duration - cut, params: { ...c.params, in: 'none', _offset: Math.round(offset * 1000) / 1000 } },
  ];
}

// ---------------- subtitles drawn by the runtime ----------------

export const PRESET_LABEL: Record<SubtitlePreset, string> = {
  classic: 'Cổ điển (vẽ canvas, xuất được trên web)',
  highlight: 'Đánh dấu vàng',
  serif: 'Serif nhấn (2 tầng, mờ → nét)',
  karaoke: 'Karaoke',
  follow: 'Chữ đuổi',
};

export const PRESET_ACCENT: Record<Exclude<SubtitlePreset, 'classic'>, string> = { highlight: '#F2E36B', serif: '#FFD9A8', karaoke: '#F2E36B', follow: '#4ADE80' };

export function isHtmlPreset(style: Pick<SubtitleStyle, 'preset'>): boolean {
  return !!style.preset && style.preset !== 'classic';
}

/** Words of a cue as the presets see them (split on spaces; "\n" = line break before the next word). */
export function cueWords(text: string): Array<{ text: string; br: boolean }> {
  const out: Array<{ text: string; br: boolean }> = [];
  let br = false;
  for (const part of text.replace(/\r\n?/g, '\n').split(/( |\n|\t)/)) {
    if (part === '\n') {
      br = out.length > 0;
      continue;
    }
    if (!part.trim()) continue;
    out.push({ text: part.trim(), br });
    br = false;
  }
  return out;
}

const norm = (s: string) =>
  s
    .normalize('NFC')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]/gu, '');

/**
 * Timing of the words of a cue (seconds from the cue start): from the
 * transcript words (timeline time) inside the cue when they match the text
 * word for word, otherwise spread over the cue by word length.
 */
export function cueWordTimes(cue: Pick<SubtitleCue, 'start' | 'end' | 'text'>, timelineWords?: TranscriptWord[] | null): Array<{ start: number; end: number }> {
  const words = cueWords(cue.text);
  const dur = Math.max(0.1, cue.end - cue.start);
  if (timelineWords?.length && words.length) {
    const inside = timelineWords.filter((w) => w.end > cue.start + 0.01 && w.start < cue.end - 0.01 && w.text.trim());
    if (inside.length === words.length && inside.every((w, i) => norm(w.text) === norm(words[i].text) || !norm(words[i].text))) {
      return inside.map((w) => ({ start: clamp(w.start - cue.start, 0, dur), end: clamp(w.end - cue.start, 0, dur) }));
    }
  }
  // spread: leave the last 15 % of the cue with every word shown
  const span = dur * 0.85;
  const lens = words.map((w) => Math.max(2, w.text.length));
  const total = lens.reduce((a, b) => a + b, 0) || 1;
  let acc = 0;
  return lens.map((l) => {
    const s = (acc / total) * span;
    acc += l;
    return { start: s, end: (acc / total) * span };
  });
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v));
}

/** Toggle the emphasis of word `index` of a cue. */
export function toggleEmph(cue: SubtitleCue, index: number): SubtitleCue {
  const set = new Set(cue.emph ?? []);
  if (set.has(index)) set.delete(index);
  else set.add(index);
  const emph = [...set].filter((i) => i >= 0).sort((a, b) => a - b);
  const { emph: _old, ...rest } = cue;
  return emph.length ? { ...rest, emph } : rest;
}

// ---------------- scene ----------------

/** Stage height (design px) for an output of outW × outH. */
export function stageHeight(outW: number, outH: number): number {
  return Math.round((STAGE_W * outH) / Math.max(1, outW));
}

export interface SceneOptions {
  /** Output size (aspect of the stage). */
  outW: number;
  outH: number;
  /** Transcript words mapped to the timeline (for the subtitle presets). */
  timelineWords?: TranscriptWord[] | null;
  /** Include the subtitle cues (HTML presets only). */
  subtitles?: boolean;
}

/** Theme of a project (style kit values; the stage B look when none). */
export function docTheme(doc: Pick<ProjectDoc, 'theme'>): Theme {
  return doc.theme ?? DEFAULT_THEME;
}

/**
 * 2.4 C: graphics shown while a light full-screen background is on (template
 * with meta.layout "fullscreen") take dark text (see onBackgroundVars), unless
 * their own "Chữ trên video / nền" colour is set. Changes the items in place.
 */
export function applyBackgroundContrast(list: SceneItem[], theme: Theme): void {
  const bgs: Array<{ start: number; end: number; vars: Record<string, string> }> = [];
  for (const it of list) {
    if (it.kind !== 'tpl' || templateById(it.templateId)?.meta.layout !== 'fullscreen') continue;
    const from = typeof it.params.bgFrom === 'string' ? it.params.bgFrom : theme.bg;
    const to = typeof it.params.bgTo === 'string' && it.params.kind !== 'solid' ? it.params.bgTo : from;
    const vars = onBackgroundVars(theme, mixHex(from, to, 0.5));
    if (Object.keys(vars).length) bgs.push({ start: it.start, end: it.start + it.duration, vars });
  }
  if (!bgs.length) return;
  for (const it of list) {
    if (it.kind !== 'tpl' || templateById(it.templateId)?.meta.layout) continue;
    const bg = bgs.find((b) => it.start < b.end - 0.05 && it.start + it.duration > b.start + 0.05);
    if (!bg) continue;
    // a colour the user set (thText…) wins: paramVars put its --th-* in the item's vars
    const own = it.vars ?? {};
    it.vars = { ...bg.vars, ...own };
  }
}

/** Scene of the whole project for the runtime (graphics + HTML subtitles). */
export function buildScene(doc: ProjectDoc, o: SceneOptions): Scene {
  const height = stageHeight(o.outW, o.outH);
  const theme = docTheme(doc);
  const sceneItems: SceneItem[] = [];
  const used = new Set<string>();
  if (!getTrack(doc, 'graphic')?.hidden) {
    imagesInDrawOrder(items(doc, 'graphic')).forEach((c, i) => {
      const def = templateById(c.templateId);
      if (def) used.add(def.id);
      const params = resolveParams(def, c.params, theme);
      const { vars, attrs } = paramVars(def, params, c.params);
      sceneItems.push({ kind: 'tpl', id: c.id, start: c.start, duration: c.duration, z: 100 + c.row * 1000 + i, templateId: c.templateId, params, vars, attrs });
    });
    applyBackgroundContrast(sceneItems, theme);
  }
  if (o.subtitles !== false) sceneItems.push(...subtitleItems(doc, height, o.timelineWords));
  return {
    width: STAGE_W,
    height,
    theme,
    templates: TEMPLATES.filter((t) => used.has(t.id)).map((t) => ({ id: t.id, html: t.html, properties: t.meta.properties })),
    items: sceneItems,
  };
}

/** Subtitle cues as runtime items when the style uses an HTML preset (else none). */
export function subtitleItems(doc: ProjectDoc, stageH: number, timelineWords?: TranscriptWord[] | null): SceneSubItem[] {
  const track = getTrack(doc, 'subtitle');
  const style = subtitleStyle(doc);
  if (!track || track.hidden || !isHtmlPreset(style)) return [];
  const preset = style.preset as Exclude<SubtitlePreset, 'classic'>;
  const st = {
    size: style.size * stageH,
    posY: style.posY,
    posX: subtitlePosX(style),
    color: style.color,
    accent: style.accent ?? PRESET_ACCENT[preset],
    font: style.font ?? 'Be Vietnam Pro',
    emphFont: style.emphFont ?? 'Playfair Display',
    uppercase: !!style.uppercase,
    outline: !!style.outline && preset !== 'serif' && preset !== 'follow',
    outlineColor: style.outlineColor ?? '#000000',
  };
  return track.clips.map((cue) => {
    const ws = cueWords(cue.text);
    const times = cueWordTimes(cue, timelineWords);
    const emph = new Set(cue.emph ?? []);
    const words: SubWord[] = ws.map((w, i) => ({ text: w.text, br: w.br, emph: emph.has(i), start: times[i]?.start ?? 0, end: times[i]?.end ?? 0 }));
    return { kind: 'sub', id: `sub_${cue.id}`, start: cue.start, duration: Math.max(0.05, cue.end - cue.start), z: 50, preset, words, style: st };
  });
}

/** Font families a scene uses (template parameters, markup [f=…], subtitle fonts). */
export function sceneFamilies(scene: Scene): string[] {
  const out = new Set<string>(['Be Vietnam Pro']);
  if (scene.theme && scene.items.some((it) => it.kind === 'tpl')) {
    out.add(scene.theme.titleFont);
    out.add(scene.theme.bodyFont);
  }
  for (const it of scene.items) {
    if (it.kind === 'sub') {
      out.add(it.style.font);
      if (it.preset === 'serif') out.add(it.style.emphFont);
      continue;
    }
    const def = templateById(it.templateId);
    for (const spec of def?.schema.params ?? []) {
      const v = it.params[spec.key];
      if (spec.type === 'font' && typeof v === 'string' && v) out.add(v);
      if (spec.type === 'richtext' && typeof v === 'string') for (const f of markupFamilies(v)) out.add(f);
    }
  }
  return [...out];
}

/** Does the project have anything for the graphics layer between [0, until)? */
export function hasGraphics(scene: Scene, until = Infinity): boolean {
  return scene.items.some((it) => it.start < until);
}

/** Time ranges (s) where the graphics layer has something to draw (merged). */
export function graphicsRanges(scene: Scene): Array<[number, number]> {
  const r = scene.items.map((it) => [it.start, it.start + it.duration] as [number, number]).sort((a, b) => a[0] - b[0]);
  const out: Array<[number, number]> = [];
  for (const x of r) {
    const last = out[out.length - 1];
    if (last && x[0] <= last[1] + 1e-6) last[1] = Math.max(last[1], x[1]);
    else out.push([...x]);
  }
  return out;
}

/** Plain text of a parameter (for labels). */
export { plainText };
