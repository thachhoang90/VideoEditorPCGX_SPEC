// 2.4 E — graphics plan (".graphics.json"): a list of graphics to put on the
// "Đồ họa" lane, written by "AI đạo diễn đồ họa" (Gemini or the mock) or by
// hand, exported from a project and imported into another. Pure: unit-tested.
//
// The plan is never trusted: every item is checked and clamped before it
// touches the project (validatePlan):
// - the template (and preset) must exist; unknown parameters are dropped,
//   values are coerced to the template's schema (type, limits, options);
// - texts are kept short (a graphic is read in a glance), lists ≤ 6 lines;
// - timing comes from the transcript words (word index) or from seconds,
//   is clamped inside the timeline and to a sensible length;
// - density per style ("Ít" / "Vừa" / "Dày"): items per minute, gap between
//   two graphics, at most N graphics on screen together (layer limit);
//   layouts (split / full screen / blur) never overlap each other;
// - "tránh mặt": a graphic placed on a face (faces from the video analysis)
//   is moved above or below it, off the subtitle band.
// applyPlan then replaces the previous AI graphics (and their sounds) with the
// new ones, marks the emphasised words in the subtitles, in ONE document
// change (one undo step).
import type { AspectSetting, Clip, CropKeyframe, GraphicClip, GraphicParamValue, ProjectDoc, SfxClip, SfxKind, SubjectSample, TranscriptWord } from '../core/types';
import { frameLayout } from '../core/crop';
import { addSfxClips, isSfxKind } from '../core/sfx';
import { uid } from '../core/timeline';
import { getTrack, items, MAX_GRAPHIC_ROWS, withTrack } from '../core/tracks';
import { soundsForGraphic, type SfxSetDef, type TemplateInfo } from '../audio/sfxSets';
import { coerceParam, cueWordTimes, templateById, TEMPLATES } from './model';
import { plainText } from './runtime/richtext';
import type { TemplateDef } from './types';

export const PLAN_VERSION = 1;

export type PlanDensity = 'low' | 'mid' | 'high';
export const PLAN_DENSITIES: PlanDensity[] = ['low', 'mid', 'high'];
export const DENSITY_LABEL: Record<PlanDensity, string> = { low: 'Ít', mid: 'Vừa', high: 'Dày' };

/** Limits of a density: graphics per minute, seconds between two entrances, graphics on screen together, punch-in zooms per minute. */
export interface DensityRule {
  perMin: number;
  gap: number;
  layers: number;
  zoomsPerMin: number;
}
export const DENSITY_RULES: Record<PlanDensity, DensityRule> = {
  low: { perMin: 3, gap: 6, layers: 1, zoomsPerMin: 2 },
  mid: { perMin: 6, gap: 3, layers: 2, zoomsPerMin: 4 },
  high: { perMin: 10, gap: 1.5, layers: 2, zoomsPerMin: 6 },
};

/** Length limits (s): a card, a layout (split / full screen), a punch-in zoom. */
export const PLAN_MIN_DUR = 0.8;
export const PLAN_MAX_DUR = 8;
export const PLAN_MAX_LAYOUT_DUR = 12;
export const PLAN_MAX_ZOOM_DUR = 20;
/** Characters of a text / rich text (plain text), lines of a list. */
export const PLAN_TEXT_MAX = 48;
export const PLAN_RICH_MAX = 90;
export const PLAN_LIST_LINES = 6;
/** Most items read from one plan. */
export const PLAN_MAX_ITEMS = 200;

export type PlanPosition = 'top' | 'middle' | 'bottom';
const POSITION_Y: Record<PlanPosition, number> = { top: 20, middle: 50, bottom: 70 };

/** One graphic of a plan. Timing: `word` (index in the transcript words of the timeline) or `start` (s). */
export interface PlanItem {
  template: string;
  preset?: string;
  start?: number;
  duration?: number;
  word?: number;
  /** Last word the graphic stays for (index). */
  wordEnd?: number;
  params?: Record<string, GraphicParamValue>;
  /** Words of the graphic's text drawn in the accent colour of the style kit. */
  emphasis?: string[];
  position?: PlanPosition;
  /** "blur": blur and darken the video behind the card while it shows. */
  layout?: 'blur';
  /** Entrance sound: a generated kind, "auto" (the template's suggestion, default) or "none". */
  sfx?: SfxKind | 'auto' | 'none';
  /** 1 (nice to have) .. 3 (must have): kept first when the density is too high. */
  priority?: number;
  row?: number;
  /** Why the graphic is there (shown in the report). */
  note?: string;
  /** Made by "AI đạo diễn đồ họa" (replaced when it runs again). */
  auto?: 'ai';
}

/** A word to stress in the subtitles (and the punch-in zooms that follow them). */
export interface PlanEmphasis {
  word?: number;
  start?: number;
  end?: number;
}

/** Punch-in zoom ("Phóng to theo từ nhấn"). */
export interface PlanZoom {
  word?: number;
  wordEnd?: number;
  start?: number;
  end?: number;
  /** 1.02..2 (default 1.18). */
  zoom?: number;
  /** "emph": zoom on the stressed words inside; "hold": stay zoomed. */
  mode?: 'emph' | 'hold';
}

export interface GraphicsPlan {
  app?: 'video-editor-pcgx';
  kind?: 'graphics-plan';
  version?: number;
  createdAt?: string;
  /** Style kit the plan was made for. */
  styleKit?: string;
  density?: PlanDensity;
  /** Timeline the plan was made on (length in s, video name). */
  timeline?: { duration: number; name?: string };
  items: PlanItem[];
  emphasis?: PlanEmphasis[];
  zooms?: PlanZoom[];
}

// ---------------- reading ----------------

const num = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) ? v : typeof v === 'string' && v.trim() !== '' && Number.isFinite(Number(v)) ? Number(v) : undefined);
const int = (v: unknown): number | undefined => {
  const n = num(v);
  return n === undefined ? undefined : Math.round(n);
};
const str = (v: unknown, max = 200): string | undefined => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : undefined);

function readParams(v: unknown): Record<string, GraphicParamValue> | undefined {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return undefined;
  const out: Record<string, GraphicParamValue> = {};
  for (const [k, x] of Object.entries(v as Record<string, unknown>)) {
    if (!/^_?[a-zA-Z][a-zA-Z0-9_]{0,39}$/.test(k)) continue;
    if (typeof x === 'string') out[k] = x.slice(0, 2000);
    else if (typeof x === 'number' && Number.isFinite(x)) out[k] = x;
    else if (typeof x === 'boolean') out[k] = x;
  }
  return out;
}

function readItem(v: unknown): PlanItem | null {
  if (!v || typeof v !== 'object') return null;
  const r = v as Record<string, unknown>;
  const template = str(r.template ?? r.templateId, 60);
  if (!template) return null;
  const it: PlanItem = { template };
  const preset = str(r.preset, 60);
  if (preset) it.preset = preset;
  for (const k of ['start', 'duration'] as const) {
    const n = num(r[k]);
    if (n !== undefined) it[k] = n;
  }
  for (const k of ['word', 'wordEnd', 'priority', 'row'] as const) {
    const n = int(r[k]);
    if (n !== undefined) it[k] = n;
  }
  const params = readParams(r.params);
  if (params) it.params = params;
  if (Array.isArray(r.emphasis)) it.emphasis = r.emphasis.map((x) => str(x, 40)).filter((x): x is string => !!x).slice(0, 6);
  if (r.position === 'top' || r.position === 'middle' || r.position === 'bottom') it.position = r.position;
  if (r.layout === 'blur') it.layout = 'blur';
  if (r.sfx === 'auto' || r.sfx === 'none' || isSfxKind(r.sfx)) it.sfx = r.sfx as PlanItem['sfx'];
  const note = str(r.note ?? r.reason, 200);
  if (note) it.note = note;
  if (r.auto === 'ai') it.auto = 'ai';
  return it;
}

function readTimes<T extends PlanEmphasis | PlanZoom>(v: unknown, zoom: boolean): T[] {
  if (!Array.isArray(v)) return [];
  const out: T[] = [];
  for (const x of v.slice(0, PLAN_MAX_ITEMS)) {
    if (!x || typeof x !== 'object') continue;
    const r = x as Record<string, unknown>;
    const e: PlanZoom = {};
    const w = int(r.word);
    if (w !== undefined) e.word = w;
    const s = num(r.start);
    if (s !== undefined) e.start = s;
    const en = num(r.end);
    if (en !== undefined) e.end = en;
    if (zoom) {
      const we = int(r.wordEnd);
      if (we !== undefined) e.wordEnd = we;
      const z = num(r.zoom);
      if (z !== undefined) e.zoom = z;
      if (r.mode === 'emph' || r.mode === 'hold') e.mode = r.mode;
    }
    if (e.word === undefined && e.start === undefined) continue;
    out.push(e as T);
  }
  return out;
}

/**
 * A plan read from a file or from the AI answer (structure only; the values
 * are checked by validatePlan). Error text in Vietnamese.
 */
export function parseGraphicsPlan(raw: unknown): { plan: GraphicsPlan | null; error?: string } {
  let v = raw;
  if (typeof v === 'string') {
    try {
      v = JSON.parse(v);
    } catch {
      return { plan: null, error: 'File không phải JSON hợp lệ.' };
    }
  }
  if (!v || typeof v !== 'object' || Array.isArray(v)) return { plan: null, error: 'Không đọc được kế hoạch đồ họa (không phải đối tượng JSON).' };
  const r = v as Record<string, unknown>;
  if (r.kind !== undefined && r.kind !== 'graphics-plan') {
    return { plan: null, error: r.kind === 'style-formula' ? 'Đây là file phong cách (.style.json), không phải kế hoạch đồ họa. Mở nó bằng "AI học phong cách".' : 'Không phải file kế hoạch đồ họa (.graphics.json).' };
  }
  if (r.app === 'video-editor-pcgx' && Array.isArray(r.tracks)) return { plan: null, error: 'Đây là file dự án (.timeline.json), không phải kế hoạch đồ họa.' };
  const version = int(r.version);
  if (version !== undefined && version > PLAN_VERSION) return { plan: null, error: `Kế hoạch được tạo bằng bản mới hơn (phiên bản ${version}). Hãy cập nhật ứng dụng.` };
  if (!Array.isArray(r.items)) return { plan: null, error: 'Kế hoạch đồ họa thiếu danh sách "items".' };
  const plan: GraphicsPlan = { items: r.items.slice(0, PLAN_MAX_ITEMS).map(readItem).filter((x): x is PlanItem => !!x) };
  const kit = str(r.styleKit, 60);
  if (kit) plan.styleKit = kit;
  if (r.density === 'low' || r.density === 'mid' || r.density === 'high') plan.density = r.density;
  const tl = r.timeline as Record<string, unknown> | undefined;
  const tlDur = num(tl?.duration);
  if (tlDur !== undefined && tlDur > 0) plan.timeline = { duration: tlDur, ...(str(tl?.name) ? { name: str(tl?.name) } : {}) };
  const em = readTimes<PlanEmphasis>(r.emphasis, false);
  if (em.length) plan.emphasis = em;
  const zs = readTimes<PlanZoom>(r.zooms, true);
  if (zs.length) plan.zooms = zs;
  const created = str(r.createdAt, 40);
  if (created) plan.createdAt = created;
  return { plan };
}

// ---------------- checking / clamping ----------------

/** A face centre in the output frame at a timeline time (0..1, top = 0). */
export interface FaceAt {
  t: number;
  y: number;
}

export interface PlanContext {
  /** Timeline length (s). */
  duration: number;
  /** Transcript words in timeline time (the indices the plan refers to). */
  words?: TranscriptWord[] | null;
  /** Density rules; null = none (a plan file: the graphics are kept as they were). */
  density: PlanDensity | null;
  /** Mark every graphic as made by the AI (the director). */
  markAi?: boolean;
  /** Faces of the video (timeline time); none = no face avoidance. */
  faces?: FaceAt[];
  /** Vertical band of the subtitles (0..1), kept free when moving off a face. */
  subBand?: [number, number] | null;
  /** Graphics that stay on the lane (count for the layer limit). */
  keep?: GraphicClip[];
  /** Template lookup (tests). */
  templates?: TemplateDef[];
}

/** A graphic the plan will add, with its sound choice. */
export interface PlannedGraphic {
  clip: GraphicClip;
  sfx: SfxKind | 'auto' | 'none';
  priority: number;
  note?: string;
}

export interface ValidatedPlan {
  graphics: PlannedGraphic[];
  /** Stressed words (timeline time ranges). */
  emphasis: Array<[number, number]>;
  /** What was changed or dropped, one line each (Vietnamese). */
  problems: string[];
  dropped: number;
  clamped: number;
}

const r3 = (v: number) => Math.round(v * 1000) / 1000;
/** Seconds with one decimal, Vietnamese comma (messages). */
const f1 = (v: number) => v.toFixed(1).replace('.', ',');

/** Cut a text to `max` characters on a word boundary ("…" added). */
export function shortText(s: string, max: number): string {
  const t = s.replace(/[ \t]+/g, ' ').replace(/ *\n */g, '\n').trim();
  if (t.length <= max) return t;
  const cut = t.slice(0, max - 1);
  const sp = cut.lastIndexOf(' ');
  return `${(sp > max * 0.5 ? cut.slice(0, sp) : cut).replace(/[\s,.;:–-]+$/, '')}…`;
}

/** Rich text kept short: markup kept when the plain text fits, else plain text cut. */
function shortRich(s: string, max: number): string {
  const plain = plainText(s);
  if (plain.replace(/\s+/g, ' ').trim().length <= max) return s.trim();
  return shortText(plain, max);
}

/** Wrap the emphasis words (whole words, any case, not already in markup) in [c=accent]. */
export function emphasize(text: string, words: string[]): string {
  let out = text;
  for (const w of words) {
    const clean = w.replace(/[[\]\\]/g, '').trim();
    if (!clean || out.toLowerCase().includes(`[c=accent]${clean.toLowerCase()}`)) continue;
    const esc = clean.replace(/[.*+?^${}()|]/g, '\\$&');
    const re = new RegExp(`(^|[^\\p{L}\\p{N}\\]=])(${esc})(?=$|[^\\p{L}\\p{N}\\[])`, 'iu');
    out = out.replace(re, (_m, a: string, b: string) => `${a}[c=accent]${b}[/c]`);
  }
  return out;
}

function isLayout(def: TemplateDef): boolean {
  return !!def.meta.layout && def.meta.layout !== 'punch';
}
function isZoom(def: TemplateDef): boolean {
  return def.meta.layout === 'punch';
}
function hasParam(def: TemplateDef, key: string): boolean {
  return def.schema.params.some((p) => p.key === key);
}
function canMove(def: TemplateDef, params: Record<string, GraphicParamValue>): boolean {
  if (def.meta.layout) return false;
  if (Number(params.bgBlur ?? 0) > 0 || Number(params.bgDim ?? 0) > 0) return false;
  return def.schema.params.some((p) => p.key === 'y' && p.group === 'Vị trí') || hasParam(def, 'y');
}

/** Rough height (0..1 of the frame) of a graphic, for face avoidance. */
function roughHeight(def: TemplateDef): number {
  if (def.meta.group === 'Chữ & tiêu đề') return 0.16;
  if (def.meta.group === 'Số liệu' || def.meta.group === 'Thẻ & danh sách' || def.meta.group === 'Sơ đồ & quy trình') return 0.3;
  return 0.22;
}

/**
 * Faces of the video analysis (source time, source frame) as the output frame
 * shows them on the timeline: through each clip's crop (or its "fit" box).
 */
export function facesOnTimeline(
  samples: SubjectSample[],
  clips: Clip[],
  src: { width: number; height: number },
  aspect: Pick<AspectSetting, 'w' | 'h'>,
  autoKeyframes?: CropKeyframe[],
): FaceAt[] {
  const out: FaceAt[] = [];
  const outW = 1000;
  const outH = (1000 * aspect.h) / Math.max(0.01, aspect.w);
  for (const c of clips) {
    if (c.kind === 'image') continue;
    const sp = c.speed || 1;
    for (const s of samples) {
      if (s.kind !== 'f' || s.y == null || s.t < c.sourceStart || s.t > c.sourceEnd) continue;
      const L = frameLayout(src.width, src.height, aspect, c, s.t, autoKeyframes, outW, outH);
      const y = L.kind === 'crop' ? (s.y * src.height - L.src.y) / L.src.h : (L.fg.y + s.y * L.fg.h) / outH;
      if (y < -0.1 || y > 1.1) continue;
      out.push({ t: r3(c.start + (s.t - c.sourceStart) / sp), y: r3(y) });
    }
  }
  return out.sort((a, b) => a.t - b.t);
}

/** Faces seen while a graphic shows. */
function facesDuring(faces: FaceAt[], a: number, b: number): number[] {
  return faces.filter((f) => f.t >= a - 0.25 && f.t <= b + 0.25).map((f) => f.y);
}

/**
 * New vertical position (percent) of a graphic of height h centred at y so it
 * does not cover a face (face box ≈ ±0.13 around its centre); null = fine.
 */
export function faceSafeY(yPct: number, h: number, faceYs: number[], subBand?: [number, number] | null): number | null {
  if (!faceYs.length) return null;
  const top = Math.min(...faceYs) - 0.13;
  const bot = Math.max(...faceYs) + 0.13;
  const y = yPct / 100;
  const covers = (c: number) => c + h / 2 > top && c - h / 2 < bot;
  if (!covers(y)) return null;
  const low = subBand ? Math.min(0.94, subBand[0] - 0.02) : 0.94;
  const above = Math.max(0.06 + h / 2, top - 0.02 - h / 2);
  const below = Math.min(low - h / 2, bot + 0.02 + h / 2);
  const fitsAbove = above - h / 2 >= 0.04 && !covers(above);
  const fitsBelow = below + h / 2 <= low + 0.001 && !covers(below);
  let pick: number | null = null;
  if (fitsAbove && fitsBelow) pick = Math.abs(above - y) <= Math.abs(below - y) ? above : below;
  else if (fitsAbove) pick = above;
  else if (fitsBelow) pick = below;
  if (pick === null) return null;
  return Math.round(pick * 200) / 2;
}

/** Timeline time range of a word range (null when out of the list). */
function wordSpan(words: TranscriptWord[] | null | undefined, a?: number, b?: number): [number, number] | null {
  if (!words?.length || a === undefined) return null;
  if (a < 0 || a >= words.length) return null;
  const end = b !== undefined && b >= a && b < words.length ? b : a;
  return [words[a].start, words[end].end];
}

/** Check and clamp a plan for a timeline (see the header). */
export function validatePlan(plan: GraphicsPlan, ctx: PlanContext): ValidatedPlan {
  const defs = ctx.templates ?? TEMPLATES;
  const byId = (id: string) => defs.find((d) => d.id === id);
  const rule = ctx.density ? DENSITY_RULES[ctx.density] : null;
  const dLabel = ctx.density ? DENSITY_LABEL[ctx.density] : '';
  const problems: string[] = [];
  let dropped = 0;
  let clamped = 0;
  const D = Math.max(0, ctx.duration);
  const drop = (msg: string) => {
    dropped++;
    if (problems.length < 40) problems.push(msg);
  };
  const note = (msg: string) => {
    clamped++;
    if (problems.length < 40) problems.push(msg);
  };
  if (plan.timeline && Math.abs(plan.timeline.duration - D) > 1) {
    problems.push(`Kế hoạch được làm cho timeline dài ${f1(plan.timeline.duration)} s, timeline hiện tại ${f1(D)} s: đồ họa quá thời lượng bị cắt hoặc bỏ.`);
  }

  // 1. each item on its own
  const cand: PlannedGraphic[] = [];
  plan.items.forEach((it, i) => {
    const label = `Mục ${i + 1} ("${it.template}")`;
    const def = byId(it.template);
    if (!def) return drop(`${label}: không có mẫu đồ họa này — bỏ.`);
    let preset = it.preset ? def.meta.presets?.find((p) => p.id === it.preset) : undefined;
    if (it.preset && !preset) {
      note(`${label}: mẫu không có kiểu "${it.preset}" — dùng kiểu mặc định.`);
      preset = undefined;
    }
    // timing
    let start: number | undefined;
    let end: number | undefined;
    if (it.word !== undefined) {
      const span = wordSpan(ctx.words, it.word, it.wordEnd);
      if (!span) {
        if (it.start === undefined) return drop(`${label}: từ số ${it.word} không có trong bản chép lời — bỏ.`);
      } else {
        start = Math.max(0, span[0] - 0.12);
        if (it.wordEnd !== undefined) end = span[1] + 0.3;
      }
    }
    if (start === undefined) {
      if (it.start === undefined || it.start < -1) return drop(`${label}: thiếu thời điểm — bỏ.`);
      start = Math.max(0, it.start);
    }
    const maxDur = isZoom(def) ? PLAN_MAX_ZOOM_DUR : isLayout(def) ? PLAN_MAX_LAYOUT_DUR : PLAN_MAX_DUR;
    let dur = end !== undefined ? end - start : (it.duration ?? preset?.duration ?? def.meta.defaultDuration);
    if (!(dur >= PLAN_MIN_DUR) || dur > maxDur) {
      const d2 = Math.min(maxDur, Math.max(PLAN_MIN_DUR, Number.isFinite(dur) ? dur : def.meta.defaultDuration));
      note(`${label}: thời lượng ${Number.isFinite(dur) ? f1(dur) : '?'} s → ${f1(d2)} s.`);
      dur = d2;
    }
    if (start > D - PLAN_MIN_DUR) return drop(`${label}: bắt đầu ở ${f1(start)} s, quá cuối timeline (${f1(D)} s) — bỏ.`);
    if (start + dur > D) {
      note(`${label}: cắt cho vừa cuối timeline.`);
      dur = D - start;
    }
    // parameters: preset under the item's own, unknown keys dropped, values coerced
    const raw: Record<string, GraphicParamValue> = { ...(preset?.params ?? {}), ...(it.params ?? {}) };
    const params: Record<string, GraphicParamValue> = {};
    let unknown = 0;
    let cut = 0;
    for (const [k, v] of Object.entries(raw)) {
      if (k === '_offset' && typeof v === 'number' && v >= 0) {
        params[k] = r3(v);
        continue;
      }
      const spec = def.schema.params.find((p) => p.key === k);
      if (!spec) {
        unknown++;
        continue;
      }
      let val = coerceParam(spec, v);
      // a select option written as a number (presets do it) stays as written
      if (spec.type === 'select' && typeof v === 'number' && val === String(v)) val = v;
      if (typeof val === 'string') {
        if (spec.type === 'text' && spec.key !== 'icon') {
          const s2 = shortText(val, PLAN_TEXT_MAX);
          if (s2 !== val.trim()) cut++;
          val = s2;
        } else if (spec.type === 'richtext') {
          const s2 = shortRich(val, PLAN_RICH_MAX);
          if (s2 !== val.trim()) cut++;
          val = s2;
        } else if (spec.type === 'list') {
          const lines = val.split('\n').map((l) => l.trim()).filter(Boolean);
          const s2 = lines.slice(0, PLAN_LIST_LINES).map((l) => shortText(l, PLAN_TEXT_MAX + 12)).join('\n');
          if (s2 !== val.trim()) cut++;
          val = s2;
        }
      }
      if (val !== v) clamped++;
      params[k] = val;
    }
    if (unknown) note(`${label}: bỏ ${unknown} tham số mẫu không có.`);
    if (cut) note(`${label}: rút gọn ${cut} đoạn chữ dài.`);
    // emphasis words → accent colour in the first rich text
    if (it.emphasis?.length) {
      const rk = def.schema.params.find((p) => p.type === 'richtext')?.key;
      if (rk) {
        const base = typeof params[rk] === 'string' ? (params[rk] as string) : String(def.schema.params.find((p) => p.key === rk)?.default ?? '');
        params[rk] = emphasize(base, it.emphasis);
      }
    }
    // position, blurred background
    if (it.position && hasParam(def, 'y') && !def.meta.layout) params.y = POSITION_Y[it.position];
    if (it.layout === 'blur' && hasParam(def, 'bgBlur')) {
      params.bgBlur = params.bgBlur && Number(params.bgBlur) > 0 ? params.bgBlur : 14;
      if (hasParam(def, 'bgDim')) params.bgDim = params.bgDim && Number(params.bgDim) > 0 ? params.bgDim : 0.35;
    }
    const clip: GraphicClip = { id: uid('g'), templateId: def.id, start: r3(start), duration: r3(dur), row: Math.min(MAX_GRAPHIC_ROWS - 1, Math.max(0, it.row ?? 0)), params, ...(it.auto === 'ai' || ctx.markAi ? { auto: 'ai' as const } : {}) };
    cand.push({ clip, sfx: it.sfx ?? 'auto', priority: Math.min(3, Math.max(1, it.priority ?? 2)), ...(it.note ? { note: it.note } : {}) });
  });

  // 2. punch-in zooms of the plan → "Phóng to theo từ nhấn" graphics
  const zoomDef = byId('phong-to');
  for (const [i, z] of (plan.zooms ?? []).entries()) {
    if (!zoomDef) break;
    const span = z.word !== undefined ? wordSpan(ctx.words, z.word, z.wordEnd) : null;
    let a = span ? Math.max(0, span[0] - 0.1) : z.start;
    let b = span ? span[1] + 0.25 : z.end;
    if (a === undefined) {
      drop(`Phóng to ${i + 1}: từ số ${z.word} không có trong bản chép lời — bỏ.`);
      continue;
    }
    a = Math.max(0, a);
    if (b === undefined || b - a < PLAN_MIN_DUR) b = a + Math.max(PLAN_MIN_DUR, 1.2);
    if (b - a > PLAN_MAX_ZOOM_DUR) b = a + PLAN_MAX_ZOOM_DUR;
    if (a > D - PLAN_MIN_DUR) {
      drop(`Phóng to ${i + 1}: quá cuối timeline — bỏ.`);
      continue;
    }
    b = Math.min(D, b);
    const spec = zoomDef.schema.params.find((p) => p.key === 'zoom');
    const params: Record<string, GraphicParamValue> = { mode: z.mode ?? 'hold' };
    if (z.zoom !== undefined && spec) params.zoom = coerceParam(spec, z.zoom);
    cand.push({ clip: { id: uid('g'), templateId: 'phong-to', start: r3(a), duration: r3(b - a), row: 0, params, ...(ctx.markAi ? { auto: 'ai' as const } : {}) }, sfx: 'none', priority: 2 });
  }

  // 3. density, gap, layers, layouts that would overlap
  const keep = (ctx.keep ?? []).map((c) => ({ c, def: byId(c.templateId) }));
  const overlaps = (x: GraphicClip, y: GraphicClip) => x.start < y.start + y.duration - 0.01 && y.start < x.start + x.duration - 0.01;
  const span = Math.max(60, D);
  const maxCards = rule ? Math.max(1, Math.round((rule.perMin * span) / 60)) : Infinity;
  const maxZooms = rule ? Math.max(1, Math.round((rule.zoomsPerMin * span) / 60)) : Infinity;
  const accepted: PlannedGraphic[] = [];
  const order = cand.map((g, i) => ({ g, i })).sort((p, q) => q.g.priority - p.g.priority || p.g.clip.start - q.g.clip.start || p.i - q.i);
  let cards = 0;
  let zooms = 0;
  for (const { g } of order) {
    const def = byId(g.clip.templateId)!;
    const name = `"${def.meta.name}" ở ${f1(g.clip.start)} s`;
    if (!rule) {
      accepted.push(g);
      continue;
    }
    if (isZoom(def)) {
      if (zooms >= maxZooms) {
        drop(`${name}: quá số lần phóng to của mật độ "${dLabel}" — bỏ.`);
        continue;
      }
      const clash = [...accepted.map((a) => a.clip), ...keep.map((k) => k.c)].some((o) => o.templateId === 'phong-to' && overlaps(o, g.clip));
      if (clash) {
        drop(`${name}: trùng một lần phóng to khác — bỏ.`);
        continue;
      }
      zooms++;
      accepted.push(g);
      continue;
    }
    if (cards >= maxCards) {
      drop(`${name}: vượt ${rule.perMin} đồ họa/phút của mật độ "${dLabel}" — bỏ.`);
      continue;
    }
    const others = [...accepted.map((a) => ({ c: a.clip, def: byId(a.clip.templateId) })), ...keep].filter((o) => o.def && !isZoom(o.def));
    // no minute (60 s around any graphic's entrance) may hold more than perMin graphics
    const pool = [...others.map((o) => o.c.start), g.clip.start];
    const near = (t: number) => pool.filter((x) => Math.abs(x - t) < 30).length;
    if (pool.some((t) => Math.abs(t - g.clip.start) < 30 && near(t) > rule.perMin)) {
      drop(`${name}: quá dày trong một phút — bỏ.`);
      continue;
    }
    if (others.some((o) => Math.abs(o.c.start - g.clip.start) < rule.gap)) {
      drop(`${name}: cách đồ họa khác dưới ${rule.gap} s — bỏ.`);
      continue;
    }
    if (isLayout(def) || Number(g.clip.params.bgBlur ?? 0) > 0) {
      const clash = others.some((o) => (isLayout(o.def!) || Number(o.c.params.bgBlur ?? 0) > 0) && overlaps(o.c, g.clip));
      if (clash) {
        drop(`${name}: trùng một bố cục khác (chia đôi / nền / làm mờ) — bỏ.`);
        continue;
      }
    }
    const together = others.filter((o) => overlaps(o.c, g.clip) && !(isLayout(o.def!) && !isLayout(def))).length;
    if (together >= rule.layers) {
      drop(`${name}: đã có ${rule.layers} đồ họa cùng lúc — bỏ.`);
      continue;
    }
    cards++;
    accepted.push(g);
  }

  // 4. off the faces
  if (ctx.faces?.length) {
    for (const g of accepted) {
      const def = byId(g.clip.templateId)!;
      if (!canMove(def, g.clip.params)) continue;
      const ys = facesDuring(ctx.faces, g.clip.start, g.clip.start + g.clip.duration);
      const yNow = typeof g.clip.params.y === 'number' ? g.clip.params.y : Number(def.schema.params.find((p) => p.key === 'y')?.default ?? 50);
      const ny = faceSafeY(yNow, roughHeight(def), ys, ctx.subBand);
      if (ny !== null && ny !== yNow) {
        g.clip = { ...g.clip, params: { ...g.clip.params, y: ny } };
        note(`"${def.meta.name}" ở ${f1(g.clip.start)} s: dời lên/xuống để không che mặt.`);
      }
    }
  }

  // 5. stressed words
  const emphasis: Array<[number, number]> = [];
  for (const e of plan.emphasis ?? []) {
    const sp = e.word !== undefined ? wordSpan(ctx.words, e.word) : e.start !== undefined ? ([e.start, e.end ?? e.start + 0.3] as [number, number]) : null;
    if (!sp || sp[0] >= D) continue;
    emphasis.push([r3(Math.max(0, sp[0])), r3(Math.min(D, Math.max(sp[1], sp[0] + 0.1)))]);
  }

  accepted.sort((a, b) => a.clip.start - b.clip.start);
  return { graphics: accepted, emphasis: emphasis.sort((a, b) => a[0] - b[0]), problems, dropped, clamped };
}

// ---------------- applying ----------------

export interface PlanApplyOptions {
  /** Which graphics go first: the AI ones (default), all, none. */
  replace?: 'ai' | 'all' | 'none';
  /** Sound set of the generated sounds. */
  sfxSet: SfxSetDef;
  /** Timeline words (stressed words in the subtitles). */
  words?: TranscriptWord[] | null;
  templates?: TemplateDef[];
}

export interface PlanApplyReport {
  /** Graphics added (punch-in zooms included). */
  added: number;
  /** Of which punch-in zooms ("Phóng to theo từ nhấn"). */
  zooms: number;
  removed: number;
  sounds: number;
  emphasized: number;
}

/** Template data with another entrance sound (the plan's choice). */
function withSound(def: TemplateDef | undefined, sfx: SfxKind | 'auto' | 'none'): TemplateInfo | undefined {
  if (!def || sfx === 'none') return undefined;
  if (sfx === 'auto') return def;
  return { ...def, meta: { ...def.meta, sfx: { in: sfx } } };
}

/** Put a checked plan on the project (pure; one document change). */
export function applyPlan(doc: ProjectDoc, v: ValidatedPlan, o: PlanApplyOptions): { doc: ProjectDoc; report: PlanApplyReport } {
  const defs = o.templates ?? TEMPLATES;
  const replace = o.replace ?? 'ai';
  const report: PlanApplyReport = { added: 0, zooms: 0, removed: 0, sounds: 0, emphasized: 0 };
  let d = doc;
  // the graphics that go, and the sounds attached to them
  const gone = new Set(items(d, 'graphic').filter((c) => replace === 'all' || (replace === 'ai' && c.auto === 'ai')).map((c) => c.id));
  report.removed = gone.size;
  if (!getTrack(d, 'graphic')) return { doc, report };
  // rows: free row nearest to 0, stacked in time order
  const placed: GraphicClip[] = items(d, 'graphic').filter((c) => !gone.has(c.id));
  const added: GraphicClip[] = [];
  for (const g of v.graphics) {
    // the row the plan asks for when it is free, else the lowest free one
    const busy = (r: number) => [...placed, ...added].some((c) => c.row === r && c.start < g.clip.start + g.clip.duration - 0.001 && g.clip.start < c.start + c.duration - 0.001);
    let row = g.clip.row;
    if (busy(row)) {
      row = 0;
      while (row < MAX_GRAPHIC_ROWS - 1 && busy(row)) row++;
    }
    added.push({ ...g.clip, row });
  }
  report.added = added.length;
  report.zooms = added.filter((c) => c.templateId === 'phong-to').length;
  d = withTrack(d, 'graphic', (t) => ({ ...t, clips: [...t.clips.filter((c) => !gone.has(c.id)), ...added].sort((a, b) => a.start - b.start) }));
  if (getTrack(d, 'sfx')) d = withTrack(d, 'sfx', (t) => ({ ...t, clips: t.clips.filter((s) => !s.graphicId || !gone.has(s.graphicId)) }));
  // sounds
  const sounds: SfxClip[] = [];
  added.forEach((c, i) => {
    const info = withSound(defs.find((x) => x.id === c.templateId) ?? templateById(c.templateId), v.graphics[i].sfx);
    sounds.push(...soundsForGraphic(c, info, o.sfxSet));
  });
  if (sounds.length) {
    d = addSfxClips(d, sounds);
    report.sounds = sounds.length;
  }
  // stressed words → emph of the subtitle cues
  if (v.emphasis.length && getTrack(d, 'subtitle')) {
    d = withTrack(d, 'subtitle', (t) => ({
      ...t,
      clips: t.clips.map((cue) => {
        const hits = v.emphasis.filter(([a, b]) => b > cue.start && a < cue.end);
        if (!hits.length) return cue;
        const times = cueWordTimes(cue, o.words);
        const set = new Set(cue.emph ?? []);
        const before = set.size;
        times.forEach((w, i) => {
          const mid = cue.start + (w.start + w.end) / 2;
          if (hits.some(([a, b]) => mid >= a - 0.05 && mid <= b + 0.05)) set.add(i);
        });
        if (set.size === before) return cue;
        report.emphasized += set.size - before;
        return { ...cue, emph: [...set].sort((a, b) => a - b) };
      }),
    }));
  }
  return { doc: d, report };
}

/** One line for the toast after a plan was applied. */
export function planReportText(r: PlanApplyReport, v: Pick<ValidatedPlan, 'dropped' | 'clamped'>): string {
  const cards = r.added - (r.zooms ?? 0);
  const parts = [`Đã thêm ${cards} đồ họa${r.zooms ? `, ${r.zooms} lần phóng to` : ''}`];
  if (r.sounds) parts.push(`${r.sounds} tiếng hiệu ứng`);
  if (r.emphasized) parts.push(`nhấn ${r.emphasized} từ trong phụ đề`);
  let s = parts.join(', ');
  if (r.removed) s += ` (thay ${r.removed} đồ họa AI cũ)`;
  if (v.dropped) s += `; bỏ ${v.dropped} mục không hợp lệ hoặc quá dày`;
  if (v.clamped) s += `; chỉnh ${v.clamped} giá trị cho vừa`;
  return `${s}. Ctrl+Z một lần để bỏ toàn bộ.`;
}

// ---------------- export ----------------

/** The project's graphics as a plan (".graphics.json"): seconds, rows, own parameters, entrance sounds, stressed words. */
export function planFromDoc(doc: ProjectDoc, o: { density?: PlanDensity; name?: string; duration: number; words?: TranscriptWord[] | null }): GraphicsPlan {
  const sfx = items(doc, 'sfx');
  const plan: GraphicsPlan = {
    app: 'video-editor-pcgx',
    kind: 'graphics-plan',
    version: PLAN_VERSION,
    createdAt: new Date().toISOString(),
    ...(doc.styleKit ? { styleKit: doc.styleKit } : {}),
    ...(o.density ? { density: o.density } : {}),
    timeline: { duration: r3(o.duration), ...(o.name ? { name: o.name } : {}) },
    items: [],
  };
  for (const c of items(doc, 'graphic')) {
    const att = sfx.find((s) => s.graphicId === c.id && s.at !== 'out');
    const kind = att && 'gen' in att.sound ? att.sound.gen : undefined;
    plan.items.push({
      template: c.templateId,
      start: r3(c.start),
      duration: r3(c.duration),
      row: c.row,
      params: { ...c.params },
      sfx: kind ?? 'none',
      ...(c.auto === 'ai' ? { auto: 'ai' as const } : {}),
    });
  }
  const emph: PlanEmphasis[] = [];
  for (const cue of items(doc, 'subtitle')) {
    if (!cue.emph?.length) continue;
    const times = cueWordTimes(cue, o.words);
    for (const i of cue.emph) {
      const w = times[i];
      if (w) emph.push({ start: r3(cue.start + w.start), end: r3(cue.start + w.end) });
    }
  }
  if (emph.length) plan.emphasis = emph;
  return plan;
}

/** File name of a plan: "<video>.graphics.json". */
export function planFileName(videoName: string | undefined): string {
  const base = (videoName ?? 'video').replace(/\.[^.]+$/, '').replace(/[\\/:*?"<>|]+/g, '_').slice(0, 80) || 'video';
  return `${base}.graphics.json`;
}
