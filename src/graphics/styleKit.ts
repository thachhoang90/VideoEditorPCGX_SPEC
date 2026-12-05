// 2.4 E.3 — "AI học phong cách" v3 → bộ phong cách (style kit). Pure:
// unit-tested. From the frames of the reference video the app MEASURES the
// colours (clusters), the AI READS the rest (which frames carry graphics, which
// template each looks like, layout, kind of font, subtitle preset) and the
// app turns both into a kit like the built-in ones: theme (colours, fonts),
// subtitle preset, preferred templates, density, sound set. Only numbers and
// labels are kept — never a picture, word or sound of the reference.
import type { GraphicsTheme, ProjectDoc, SubtitlePreset, TransitionKind } from '../core/types';
import type { LearnedKit, LearnedKitRole, LearnedLayout, StyleFormula, SubtitleLook, TransitionType } from '../core/styleMath';
import { TEMPLATES } from './model';
import { kitById, mixHex, STYLE_KITS, type StyleKit } from './theme';

/** Id of the learnt kit in doc.styleKit (its values live in doc.learnedStyle.formula.kit). */
export const LEARNED_KIT_ID = 'hoc';

// ---------------- colour space ----------------

const lin = (c: number) => {
  const v = c / 255;
  return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
};

/** OKLab of an sRGB colour (L 0..1, a / b about −0.4..0.4). */
export function oklab(r: number, g: number, b: number): [number, number, number] {
  const R = lin(r);
  const G = lin(g);
  const B = lin(b);
  const l = Math.cbrt(0.4122214708 * R + 0.5363325363 * G + 0.0514459929 * B);
  const m = Math.cbrt(0.2119034982 * R + 0.6806995451 * G + 0.1073969566 * B);
  const s = Math.cbrt(0.0883024619 * R + 0.2817188376 * G + 0.6299787005 * B);
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s];
}

export function hexToRgb(hex: string): [number, number, number] {
  const v = parseInt(hex.replace('#', ''), 16);
  return [(v >> 16) & 255, (v >> 8) & 255, v & 255];
}

export function rgbToHex(r: number, g: number, b: number): string {
  const h = (x: number) => Math.max(0, Math.min(255, Math.round(x))).toString(16).padStart(2, '0');
  return `#${h(r)}${h(g)}${h(b)}`.toUpperCase();
}

/** Perceptual distance of two colours (OKLab, ~0.02 = just visible, 0.1 = clearly different). */
export function colorDistance(a: string, b: string): number {
  const x = oklab(...hexToRgb(a));
  const y = oklab(...hexToRgb(b));
  return Math.hypot(x[0] - y[0], x[1] - y[1], x[2] - y[2]);
}

// ---------------- colour clusters ----------------

export interface ColorCluster {
  hex: string;
  /** Share of the pixels looked at. */
  share: number;
  /** Share of the frames where the colour covers at least 1,5 % of the picture. */
  presence: number;
  /** OKLab lightness, chroma, hue (degrees). */
  L: number;
  C: number;
  h: number;
}

/** A small RGBA picture (ImageData-like). */
export interface Swatch {
  rgba: Uint8Array | Uint8ClampedArray;
  w: number;
  h: number;
}

function describe(hex: string, share: number, presence: number): ColorCluster {
  const [L, a, b] = oklab(...hexToRgb(hex));
  const C = Math.hypot(a, b);
  const h = ((Math.atan2(b, a) * 180) / Math.PI + 360) % 360;
  return { hex, share, presence, L, C, h };
}

/**
 * Colour clusters of some frames: a 5-bit-per-channel histogram, seeds taken
 * from the busiest bins at least 0.04 apart (OKLab: white and cream stay
 * apart), then k-means on the bins (weighted by their pixel count).
 * Deterministic. Clusters closer than 0.03 are merged; clusters under 0,5 %
 * are dropped. Most used first.
 */
export function clusterColors(frames: Swatch[], k = 10): ColorCluster[] {
  const count = new Map<number, { n: number; r: number; g: number; b: number }>();
  const frameBins: Array<Map<number, number>> = [];
  let total = 0;
  for (const f of frames) {
    const fb = new Map<number, number>();
    const px = f.w * f.h;
    for (let i = 0; i < px; i++) {
      const r = f.rgba[i * 4];
      const g = f.rgba[i * 4 + 1];
      const b = f.rgba[i * 4 + 2];
      const key = ((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3);
      const e = count.get(key);
      if (e) {
        e.n++;
        e.r += r;
        e.g += g;
        e.b += b;
      } else count.set(key, { n: 1, r, g, b });
      fb.set(key, (fb.get(key) ?? 0) + 1);
    }
    total += px;
    frameBins.push(fb);
  }
  if (!total) return [];
  const bins = [...count.entries()].map(([key, e]) => ({ key, n: e.n, rgb: [e.r / e.n, e.g / e.n, e.b / e.n] as [number, number, number], lab: oklab(e.r / e.n, e.g / e.n, e.b / e.n) }));
  bins.sort((a, b) => b.n - a.n || a.key - b.key);
  const dist = (x: [number, number, number], y: [number, number, number]) => Math.hypot(x[0] - y[0], x[1] - y[1], x[2] - y[2]);

  // seeds: busiest bins, far enough apart
  let centres: Array<{ rgb: [number, number, number]; lab: [number, number, number] }> = [];
  for (const b of bins) {
    if (centres.length >= k) break;
    if (centres.every((c) => dist(c.lab, b.lab) >= 0.04)) centres.push({ rgb: b.rgb, lab: b.lab });
  }
  // k-means on the bins
  const assign = new Int32Array(bins.length);
  for (let it = 0; it < 12; it++) {
    const acc = centres.map(() => ({ n: 0, r: 0, g: 0, b: 0 }));
    bins.forEach((b, i) => {
      let best = 0;
      let bd = Infinity;
      centres.forEach((c, j) => {
        const d = dist(c.lab, b.lab);
        if (d < bd) {
          bd = d;
          best = j;
        }
      });
      assign[i] = best;
      const a = acc[best];
      a.n += b.n;
      a.r += b.rgb[0] * b.n;
      a.g += b.rgb[1] * b.n;
      a.b += b.rgb[2] * b.n;
    });
    let moved = false;
    centres = centres.map((c, j) => {
      const a = acc[j];
      if (!a.n) return c;
      const rgb: [number, number, number] = [a.r / a.n, a.g / a.n, a.b / a.n];
      const lab = oklab(...rgb);
      if (dist(lab, c.lab) > 1e-4) moved = true;
      return { rgb, lab };
    });
    if (!moved) break;
  }
  // pixels per cluster (overall and per frame)
  const binCluster = new Map<number, number>();
  bins.forEach((b, i) => binCluster.set(b.key, assign[i]));
  const n = centres.map(() => 0);
  const present = centres.map(() => 0);
  frameBins.forEach((fb, fi) => {
    const per = centres.map(() => 0);
    for (const [key, c] of fb) per[binCluster.get(key)!] += c;
    const px = frames[fi].w * frames[fi].h;
    per.forEach((v, j) => {
      n[j] += v;
      if (v / px >= 0.015) present[j]++;
    });
  });
  // merge near-identical clusters (keep the bigger one's colour, weighted mean)
  type Acc = { rgb: [number, number, number]; lab: [number, number, number]; n: number; present: number };
  let list: Acc[] = centres.map((c, j) => ({ ...c, n: n[j], present: present[j] })).filter((c) => c.n > 0);
  list.sort((a, b) => b.n - a.n);
  const merged: Acc[] = [];
  for (const c of list) {
    const m = merged.find((x) => dist(x.lab, c.lab) < 0.03);
    if (!m) {
      merged.push({ ...c });
      continue;
    }
    const t = m.n + c.n;
    m.rgb = [(m.rgb[0] * m.n + c.rgb[0] * c.n) / t, (m.rgb[1] * m.n + c.rgb[1] * c.n) / t, (m.rgb[2] * m.n + c.rgb[2] * c.n) / t];
    m.lab = oklab(...m.rgb);
    m.present = Math.max(m.present, c.present);
    m.n = t;
  }
  list = merged.filter((c) => c.n / total >= 0.005);
  return list.map((c) => describe(rgbToHex(...c.rgb), Math.round((c.n / total) * 1000) / 1000, Math.round((c.present / frames.length) * 100) / 100));
}

// ---------------- colours → kit roles ----------------

export type HintRole = 'bg' | 'card' | 'cardText' | 'text' | 'accent' | 'accent2';
export const HINT_ROLES: HintRole[] = ['bg', 'card', 'cardText', 'text', 'accent', 'accent2'];
const HEX = /^#[0-9a-f]{6}$/i;
/** Max distance for snapping an AI colour to a measured cluster. */
export const SNAP_DISTANCE = 0.1;

const hueDist = (a: number, b: number) => {
  const d = Math.abs(a - b) % 360;
  return d > 180 ? 360 - d : d;
};

/**
 * Kit colours from the measured clusters. Colours the AI named (hints) are
 * snapped to the closest cluster when it is near (≤ 0.1): the exact measured
 * value is kept. Roles nobody named are chosen from the clusters:
 * - accent = the most visible saturated colour, accent2 = the next one of
 *   another hue (≥ 35°);
 * - light kit (light neutrals cover more than dark ones): card = the lightest,
 *   bg = the next light colour (else card tinted with the accent), cardText =
 *   the darkest; dark kit: bg = the darkest, card = the next dark one;
 * - text (titles over the video) = the lightest colour; primary = accent on a
 *   light kit, text on a dark one; muted / bg2 mixed from the others.
 */
export function rolesFromClusters(clusters: ColorCluster[], hints: Partial<Record<HintRole, string>> = {}): { colors: Record<LearnedKitRole, string>; snapped: LearnedKitRole[]; scheme: 'light' | 'dark' } {
  const snapped: LearnedKitRole[] = [];
  const got: Partial<Record<LearnedKitRole, string>> = {};
  for (const r of HINT_ROLES) {
    const h = hints[r];
    if (!h || !HEX.test(h)) continue;
    let best: ColorCluster | null = null;
    let bd = Infinity;
    for (const c of clusters) {
      const d = colorDistance(c.hex, h);
      if (d < bd) {
        bd = d;
        best = c;
      }
    }
    if (best && bd <= SNAP_DISTANCE) {
      got[r] = best.hex;
      snapped.push(r);
    } else got[r] = h.toUpperCase();
  }

  const chroma = clusters.filter((c) => c.C >= 0.07 && c.L > 0.35 && c.L < 0.97);
  const score = (c: ColorCluster) => Math.sqrt(c.share) * c.C * (0.6 + c.presence);
  const byScore = [...chroma].sort((a, b) => score(b) - score(a));
  const accentC = got.accent ? clusters.find((c) => c.hex === got.accent) ?? describe(got.accent, 0, 0) : byScore[0];
  if (!got.accent) got.accent = accentC?.hex ?? '#F2E36B';
  if (!got.accent2) {
    const second = byScore.find((c) => accentC && c.hex !== accentC.hex && hueDist(c.h, accentC.h) >= 35);
    got.accent2 = second?.hex ?? got.accent;
  }

  const neutrals = clusters.filter((c) => c.C < 0.06);
  const lights = neutrals.filter((c) => c.L >= 0.86).sort((a, b) => b.L - a.L);
  const darks = neutrals.filter((c) => c.L <= 0.34).sort((a, b) => a.L - b.L);
  const lightShare = lights.reduce((s, c) => s + c.share, 0);
  const darkShare = darks.reduce((s, c) => s + c.share, 0);
  const named = (r: LearnedKitRole) => got[r] !== undefined;
  let scheme: 'light' | 'dark';
  if (named('card') || named('bg')) {
    const ref = (got.card ?? got.bg)!;
    scheme = oklab(...hexToRgb(ref))[0] >= 0.6 ? 'light' : 'dark';
  } else scheme = lights.length && lightShare >= darkShare * 0.8 ? 'light' : 'dark';

  if (scheme === 'light') {
    if (!got.card) got.card = lights[0]?.hex ?? '#FFFFFF';
    if (!got.bg) {
      const other = lights.filter((c) => c.hex !== got.card).sort((a, b) => b.share - a.share)[0];
      got.bg = other?.hex ?? mixHex(got.card, got.accent, 0.08).toUpperCase();
    }
    if (!got.cardText) got.cardText = darks[0]?.hex ?? '#1F1A17';
    if (!got.text) got.text = lights[0]?.hex ?? '#FFFFFF';
  } else {
    if (!got.bg) got.bg = darks[0]?.hex ?? '#111114';
    if (!got.card) {
      const other = darks.filter((c) => c.hex !== got.bg)[0];
      got.card = other?.hex ?? mixHex(got.bg, '#FFFFFF', 0.06).toUpperCase();
    }
    if (!got.cardText) got.cardText = lights[0]?.hex ?? '#FFFFFF';
    if (!got.text) got.text = lights[0]?.hex ?? '#FFFFFF';
  }
  const colors: Record<LearnedKitRole, string> = {
    bg: got.bg!,
    bg2: mixHex(got.bg!, got.cardText!, 0.1).toUpperCase(),
    card: got.card!,
    cardText: got.cardText!,
    text: got.text!,
    accent: got.accent!,
    accent2: got.accent2!,
    primary: scheme === 'light' ? got.accent! : got.text!,
    muted: mixHex(got.cardText!, got.card!, 0.45).toUpperCase(),
  };
  return { colors, snapped, scheme };
}

// ---------------- fonts ----------------

export type FontKind = 'sans' | 'serif' | 'display' | 'script' | 'hand';
export const FONT_KIND_LABEL: Record<FontKind, string> = { sans: 'không chân', serif: 'có chân', display: 'tiêu đề đặc biệt', script: 'viết tay nét nối', hand: 'viết tay' };
export type FontWeightAsk = 'light' | 'regular' | 'bold' | 'black';
const WEIGHT_NUM: Record<FontWeightAsk, number> = { light: 300, regular: 400, bold: 700, black: 900 };

/** What the AI saw of a font. */
export interface FontAsk {
  kind: FontKind;
  weight?: FontWeightAsk;
  italic?: boolean;
  rounded?: boolean;
  condensed?: boolean;
  /** Short description ("serif nghiêng, nét tương phản cao"). */
  note?: string;
}

interface FontTrait {
  kind: FontKind;
  weights: number[];
  italic: boolean;
  rounded?: boolean;
  condensed?: boolean;
}

const range = (a: number, b: number) => Array.from({ length: Math.floor((b - a) / 100) + 1 }, (_, i) => a + i * 100);

/** The 25 fonts of the app (src/fonts/catalog.generated.ts), in order of preference within a kind. */
export const FONT_TRAITS: Record<string, FontTrait> = {
  'Be Vietnam Pro': { kind: 'sans', weights: [400, 500, 600, 700, 800, 900], italic: true },
  Inter: { kind: 'sans', weights: range(100, 900), italic: true },
  Roboto: { kind: 'sans', weights: range(100, 900), italic: true },
  Montserrat: { kind: 'sans', weights: range(100, 900), italic: true },
  Lexend: { kind: 'sans', weights: range(100, 900), italic: false },
  Nunito: { kind: 'sans', weights: range(200, 900), italic: true, rounded: true },
  'Josefin Sans': { kind: 'sans', weights: range(100, 700), italic: true },
  Quicksand: { kind: 'sans', weights: range(300, 700), italic: false, rounded: true },
  Anton: { kind: 'display', weights: [900], italic: false, condensed: true },
  Oswald: { kind: 'display', weights: range(200, 700), italic: false, condensed: true },
  'Paytone One': { kind: 'display', weights: [900], italic: false, rounded: true },
  Bungee: { kind: 'display', weights: [900], italic: false },
  'Chakra Petch': { kind: 'display', weights: [400, 700], italic: true },
  'Playfair Display': { kind: 'serif', weights: range(400, 900), italic: true },
  Lora: { kind: 'serif', weights: range(400, 700), italic: true },
  Merriweather: { kind: 'serif', weights: range(300, 900), italic: true },
  'EB Garamond': { kind: 'serif', weights: range(400, 800), italic: true },
  'Cormorant Garamond': { kind: 'serif', weights: [500, 700], italic: true },
  Lobster: { kind: 'script', weights: [700], italic: false },
  'Dancing Script': { kind: 'script', weights: range(400, 700), italic: false },
  Pacifico: { kind: 'script', weights: [400], italic: false, rounded: true },
  'Great Vibes': { kind: 'script', weights: [400], italic: false },
  Charm: { kind: 'script', weights: [400, 700], italic: false },
  'Patrick Hand': { kind: 'hand', weights: [400], italic: false },
  Itim: { kind: 'hand', weights: [400], italic: false, rounded: true },
};

const KIND_PENALTY: Record<FontKind, Partial<Record<FontKind, number>>> = {
  sans: { display: 4, hand: 8 },
  serif: { display: 7 },
  display: { sans: 3, serif: 6 },
  script: { hand: 3 },
  hand: { script: 3, sans: 8 },
};

/** The closest of the app's fonts to what the AI saw, with the weight to use. */
export function nearestFont(ask: FontAsk): { family: string; weight: number; italic: boolean } {
  const want = WEIGHT_NUM[ask.weight ?? 'regular'];
  let best = { family: 'Be Vietnam Pro', weight: 400, italic: false, score: Infinity };
  Object.entries(FONT_TRAITS).forEach(([family, f], rank) => {
    let s = f.kind === ask.kind ? 0 : (KIND_PENALTY[ask.kind]?.[f.kind] ?? 10);
    const w = f.weights.reduce((a, b) => (Math.abs(b - want) < Math.abs(a - want) ? b : a), f.weights[0]);
    s += Math.abs(w - want) / 150;
    if (ask.italic && !f.italic) s += 2.5;
    if (ask.rounded !== undefined && ask.rounded !== !!f.rounded) s += ask.rounded ? 1.5 : 0.6;
    if (ask.condensed !== undefined && ask.condensed !== !!f.condensed) s += ask.condensed ? 1.5 : 0.6;
    s += rank * 0.01;
    if (s < best.score) best = { family, weight: w, italic: !!ask.italic && f.italic, score: s };
  });
  return { family: best.family, weight: best.weight, italic: best.italic };
}

// ---------------- subtitle preset, density, sounds, frames ----------------

const PRESETS: SubtitlePreset[] = ['classic', 'highlight', 'serif', 'karaoke', 'follow'];

/** Subtitle preset of the app closest to the subtitles seen (the AI's choice first). */
export function subtitlePresetFrom(look: SubtitleLook, ai?: string): SubtitlePreset {
  if (ai && (PRESETS as string[]).includes(ai)) return ai as SubtitlePreset;
  if (!look.found) return 'classic';
  const s = `${look.fontStyle ?? ''} | ${look.emphasis ?? ''} | ${look.animation ?? ''}`.toLowerCase();
  if (/karaoke|tô dần|chạy màu/.test(s)) return 'karaoke';
  if (/có chân|serif/.test(s)) return 'serif';
  if (/đuổi|ô màu|khung (sau|quanh) từ|nền sau từ|theo từng (chữ|từ)/.test(s)) return 'follow';
  if (look.emphasisColor || /đổi màu|tô màu|màu vàng|highlight/.test(s)) return 'highlight';
  return 'classic';
}

/** A graphic stays ~2,8 s on screen: graphics per minute ≈ share of frames with graphics × 60 / 2,8. */
export const AVG_GRAPHIC_SECONDS = 2.8;

export function densityFrom(withGraphics: number, sampled: number): LearnedKit['density'] {
  const perMinute = sampled ? Math.round(Math.min(20, ((withGraphics / sampled) * 60) / AVG_GRAPHIC_SECONDS) * 10) / 10 : 0;
  return { perMinute, level: perMinute >= 8 ? 'high' : perMinute >= 4.5 ? 'mid' : 'low', withGraphics, sampled };
}

/**
 * Short sound effects (pop, click, "ting") in the sound: a jump of ≥ 12 dB
 * within 40 ms, loud enough (≥ the 90th percentile − 10 dB), narrow (above
 * peak − 6 dB for ≤ 120 ms) and falling ≥ 10 dB within 0,3 s. Speech
 * syllables are wider; long whooshes are missed. An estimate.
 */
export function sfxStats(db: Float32Array, rate: number, seconds: number): { present: boolean; perMinute: number; count: number } {
  const n = Math.min(db.length, Math.floor(seconds * rate));
  if (n < rate) return { present: false, perMinute: 0, count: 0 };
  const sorted = Array.from(db.subarray(0, n)).sort((a, b) => a - b);
  const p90 = sorted[Math.floor(sorted.length * 0.9)];
  const rise = Math.max(1, Math.round(0.04 * rate));
  const fall = Math.max(2, Math.round(0.3 * rate));
  const narrow = Math.max(1, Math.round(0.12 * rate));
  let count = 0;
  let last = -Infinity;
  for (let i = rise + 1; i < n - fall; i++) {
    const peak = db[i];
    if (peak < db[i - 1] || peak < db[i + 1] || peak < p90 - 10) continue;
    let before = Infinity;
    for (let j = i - rise - 1; j < i; j++) before = Math.min(before, db[j]);
    if (peak - before < 12) continue;
    let after = Infinity;
    for (let j = i + 1; j <= i + fall; j++) after = Math.min(after, db[j]);
    if (peak - after < 10) continue;
    let width = 0;
    for (let j = i - rise; j <= i + fall && j < n; j++) if (db[j] >= peak - 6) width++;
    if (width > narrow + 1) continue;
    if (i - last < 0.5 * rate) continue;
    count++;
    last = i;
  }
  const perMinute = Math.round((count / (seconds / 60)) * 10) / 10;
  return { present: count >= 2 && perMinute >= 1, perMinute, count };
}

/** What the AI read on one frame (index in the list of frames sent). */
export interface KitFrameLabel {
  i: number;
  graphics: boolean;
  templates?: string[];
  layout?: LearnedLayout;
}

/** The AI's reading of the frames (all optional: missing parts are measured or defaulted). */
export interface KitReading {
  frames?: KitFrameLabel[];
  colors?: Partial<Record<HintRole, string>>;
  titleFont?: FontAsk;
  bodyFont?: FontAsk;
  subtitlePreset?: string;
  /** Corner rounding of the cards (px at 1080 wide). */
  radius?: number;
}

export const LAYOUTS: LearnedLayout[] = ['none', 'blur', 'split', 'fullscreen', 'punch'];

/** Template and layout counts over the frames with graphics. */
export function tallyFrames(labels: KitFrameLabel[], frames: number): { templates: LearnedKit['templates']; layouts: LearnedKit['layouts']; graphicFrames: number } {
  const ids = new Set(TEMPLATES.map((t) => t.id));
  const seen = new Map<number, KitFrameLabel>();
  for (const l of labels) if (Number.isInteger(l.i) && l.i >= 0 && l.i < frames && !seen.has(l.i)) seen.set(l.i, l);
  const g = [...seen.values()].filter((l) => l.graphics);
  const counts = new Map<string, number>();
  const lay: Record<LearnedLayout, number> = { none: 0, blur: 0, split: 0, fullscreen: 0, punch: 0 };
  for (const l of g) {
    for (const id of new Set(l.templates ?? [])) if (ids.has(id)) counts.set(id, (counts.get(id) ?? 0) + 1);
    lay[l.layout && LAYOUTS.includes(l.layout) ? l.layout : 'none']++;
  }
  const r2 = (v: number) => Math.round(v * 100) / 100;
  const templates = [...counts.entries()].map(([id, n]) => ({ id, count: n, share: r2(n / Math.max(1, g.length)) })).sort((a, b) => b.count - a.count || a.id.localeCompare(b.id));
  for (const k of LAYOUTS) lay[k] = r2(lay[k] / Math.max(1, g.length));
  return { templates, layouts: lay, graphicFrames: g.length };
}

/** The frames used for the palette: those with graphics when the AI marked at least 2, else all. */
export function paletteFrames<T>(frames: T[], labels: KitFrameLabel[] | undefined): T[] {
  const marked = new Set((labels ?? []).filter((l) => l.graphics).map((l) => l.i));
  const picked = frames.filter((_, i) => marked.has(i));
  return picked.length >= 2 ? picked : frames;
}

// ---------------- the kit ----------------

const THEME_ROLES: LearnedKitRole[] = ['bg', 'card', 'accent', 'accent2', 'cardText'];
const ROLE_WEIGHT: Record<string, number> = { bg: 2, card: 1.5, accent: 2, accent2: 1, cardText: 1 };

/** Closest built-in kit by colours (and kind of title font). similarity 0..1. */
export function nearestBuiltInKit(colors: Record<LearnedKitRole, string>, titleFont?: string): { id: string; name: string; similarity: number } {
  let best = { id: STYLE_KITS[0].id, name: STYLE_KITS[0].name, similarity: 0 };
  for (const kit of STYLE_KITS) {
    let d = 0;
    let w = 0;
    for (const r of THEME_ROLES) {
      d += colorDistance(colors[r], kit.theme[r]) * ROLE_WEIGHT[r];
      w += ROLE_WEIGHT[r];
    }
    d /= w;
    if (titleFont && FONT_TRAITS[titleFont] && FONT_TRAITS[kit.theme.titleFont] && FONT_TRAITS[titleFont].kind !== FONT_TRAITS[kit.theme.titleFont].kind) d += 0.05;
    const similarity = Math.round(Math.max(0, 1 - d / 0.3) * 100) / 100;
    if (similarity > best.similarity) best = { id: kit.id, name: kit.name, similarity };
  }
  return best;
}

export interface KitBuildInput {
  clusters: ColorCluster[];
  reading: KitReading | null;
  reader: string | null;
  look: SubtitleLook;
  /** Number of frames read. */
  frames: number;
  sfx: { present: boolean; perMinute: number };
}

/** Everything learnt, as saved in the .style.json v3 (field "kit"). */
export function buildLearnedKit(o: KitBuildInput): LearnedKit {
  const rd = o.reading ?? {};
  const { colors, snapped } = rolesFromClusters(o.clusters, rd.colors ?? {});
  const title = nearestFont(rd.titleFont ?? { kind: 'sans', weight: 'black' });
  const body = nearestFont(rd.bodyFont ?? { kind: 'sans', weight: 'regular' });
  const tally = rd.frames?.length ? tallyFrames(rd.frames, o.frames) : { templates: [], layouts: { none: 0, blur: 0, split: 0, fullscreen: 0, punch: 0 }, graphicFrames: 0 };
  const basedOn = nearestBuiltInKit(colors, title.family);
  const base = kitById(basedOn.id);
  const radius = Number.isFinite(rd.radius) ? Math.max(0, Math.min(60, Math.round(rd.radius!))) : (base?.theme.radius ?? 28);
  return {
    palette: o.clusters.slice(0, 8).map((c) => ({ hex: c.hex, share: c.share })),
    colors,
    snapped,
    fonts: { title: title.family, body: body.family, titleWeight: title.weight, titleItalic: title.italic, ...(rd.titleFont?.note ? { titleNote: rd.titleFont.note.slice(0, 120) } : {}), ...(rd.bodyFont?.note ? { bodyNote: rd.bodyFont.note.slice(0, 120) } : {}) },
    subtitlePreset: subtitlePresetFrom(o.look, rd.subtitlePreset),
    templates: tally.templates,
    layouts: tally.layouts,
    density: rd.frames?.length ? densityFrom(tally.graphicFrames, o.frames) : { perMinute: 0, level: 'mid', withGraphics: 0, sampled: o.frames },
    sfx: { present: o.sfx.present, perMinute: o.sfx.perMinute },
    radius,
    basedOn: basedOn.similarity > 0 ? basedOn : null,
    reader: o.reader,
  };
}

const TRANSITION_OF: Partial<Record<TransitionType, TransitionKind>> = { dissolve: 'dissolve', fade: 'fade', flash: 'flash', blur: 'blur', zoom: 'zoom', whip: 'whip' };
const LAYOUT_LABEL: Record<LearnedLayout, string> = { none: 'thẻ trên video', blur: 'nền video mờ', split: 'chia đôi', fullscreen: 'nền toàn màn hình', punch: 'phóng to' };
export const DENSITY_TEXT: Record<'low' | 'mid' | 'high', string> = { low: 'ít', mid: 'vừa', high: 'dày' };
const pct = (v: number) => `${Math.round(v * 100)}%`;
const f1 = (v: number) => v.toFixed(1).replace('.', ',');

export function templateName(id: string): string {
  return TEMPLATES.find((t) => t.id === id)?.meta.name ?? id;
}

/** Vietnamese description of a learnt kit (shown in the pickers, sent to the AI director). */
export function learnedKitDescription(k: LearnedKit): string {
  const light = colorDistance(k.colors.card, '#FFFFFF') < colorDistance(k.colors.card, '#000000');
  const parts = [`Thẻ ${light ? 'sáng' : 'tối'}, màu nhấn ${k.colors.accent}${k.colors.accent2 !== k.colors.accent ? ` + ${k.colors.accent2}` : ''}, tiêu đề ${k.fonts.title}${k.fonts.titleItalic ? ' nghiêng' : ''}`];
  if (k.templates.length) parts.push(`hay dùng ${k.templates.slice(0, 4).map((t) => `${templateName(t.id)} (${pct(t.share)})`).join(', ')}`);
  const lays = LAYOUTS.filter((l) => l !== 'none' && k.layouts[l] >= 0.1).map((l) => `${LAYOUT_LABEL[l]} ${pct(k.layouts[l])}`);
  if (lays.length) parts.push(`bố cục ${lays.join(', ')}`);
  if (k.density.sampled && k.density.withGraphics) parts.push(`~${f1(k.density.perMinute)} đồ họa/phút`);
  parts.push(k.sfx.present ? 'có tiếng hiệu ứng khi đồ họa hiện' : 'không thấy tiếng hiệu ứng');
  return `${parts.join('; ')}.`;
}

const kitCache = new WeakMap<StyleFormula, StyleKit | null>();

/** The learnt kit as a StyleKit (same shape as the built-in ones), or null for v1 / v2 formulas. Same object for the same formula. */
export function kitFromFormula(f: StyleFormula | undefined | null): StyleKit | null {
  if (!f) return null;
  if (kitCache.has(f)) return kitCache.get(f)!;
  const kit = makeKit(f);
  kitCache.set(f, kit);
  return kit;
}

function makeKit(f: StyleFormula): StyleKit | null {
  const k = f.kit;
  if (!k) return null;
  const base = kitById(k.basedOn?.id);
  const light = colorDistance(k.colors.card, '#FFFFFF') < colorDistance(k.colors.card, '#000000');
  const theme: GraphicsTheme = {
    primary: k.colors.primary,
    accent: k.colors.accent,
    accent2: k.colors.accent2,
    text: k.colors.text,
    card: k.colors.card,
    cardText: k.colors.cardText,
    muted: k.colors.muted,
    bg: k.colors.bg,
    bg2: k.colors.bg2,
    titleFont: k.fonts.title,
    bodyFont: k.fonts.body,
    titleWeight: k.fonts.titleWeight,
    titleItalic: k.fonts.titleItalic,
    radius: k.radius,
    shadow: base?.theme.shadow ?? (light ? 0.22 : 0.4),
  };
  const s = f.subtitles;
  const accent = k.subtitlePreset === 'highlight' || k.subtitlePreset === 'follow' || k.subtitlePreset === 'karaoke' ? (s.emphasisColor ?? s.boxColor ?? k.colors.accent) : (s.emphasisColor ?? k.colors.accent);
  const subtitle: StyleKit['subtitle'] = {
    preset: k.subtitlePreset,
    accent,
    font: k.fonts.body,
    ...(k.subtitlePreset === 'serif' ? { emphFont: k.fonts.title } : {}),
    color: s.color ?? '#FFFFFF',
    outline: s.outline ?? false,
    uppercase: s.uppercase ?? false,
  };
  // the reference's own transition at the cuts; "cắt thẳng" = dur 0 (applyKit adds none)
  const tr = f.transitions;
  const kind = tr?.main ? TRANSITION_OF[tr.main] : undefined;
  const transition = kind && tr && tr.share >= 0.1 ? { kind, dur: Math.round(Math.min(0.6, Math.max(0.15, tr.avgDur || 0.3)) * 100) / 100 } : tr?.checked ? { kind: 'dissolve' as TransitionKind, dur: 0 } : (base?.transition ?? { kind: 'dissolve' as TransitionKind, dur: 0 });
  const learnt = k.templates.filter((t) => t.share >= 0.05).map((t) => t.id);
  const preferred = [...new Set([...learnt, ...(base?.preferred ?? [])])].slice(0, 8);
  return {
    id: LEARNED_KIT_ID,
    name: `Học: ${f.name}`,
    description: learnedKitDescription(k),
    theme,
    subtitle,
    transition,
    preferred,
    ...(k.sfx.present ? { sfxSet: base?.sfxSet ?? 'pop-whoosh', autoSfx: true } : {}),
  };
}

/** The kit of a project: a built-in one, or the learnt one ("hoc"). */
export function kitOf(doc: Pick<ProjectDoc, 'styleKit' | 'learnedStyle'>, id: string | undefined = doc.styleKit): StyleKit | undefined {
  if (id === LEARNED_KIT_ID) return kitFromFormula(doc.learnedStyle?.formula) ?? undefined;
  return kitById(id);
}

/** Kits offered in the pickers: the learnt one first (when the project has one), then the built-in ones. */
export function kitsFor(doc: Pick<ProjectDoc, 'learnedStyle'>): StyleKit[] {
  const learnt = kitFromFormula(doc.learnedStyle?.formula);
  return learnt ? [learnt, ...STYLE_KITS] : STYLE_KITS;
}

// ---------------- the provider giả lập (?mockAI=1) ----------------

/**
 * Stand-in for the AI reader in tests: labels a frame by simple colour rules
 * (white / cream / saturated areas = a graphic) instead of looking at it.
 * Fonts and subtitle preset are fixed (serif title, like the mock subtitles).
 */
export function mockKitReading(frames: Swatch[]): KitReading {
  const labels: KitFrameLabel[] = frames.map((f, i) => {
    let white = 0;
    let cream = 0;
    let vivid = 0;
    const px = f.w * f.h;
    for (let p = 0; p < px; p++) {
      const [L, a, b] = oklab(f.rgba[p * 4], f.rgba[p * 4 + 1], f.rgba[p * 4 + 2]);
      const C = Math.hypot(a, b);
      if (L > 0.96 && C < 0.02) white++;
      else if (L > 0.88 && C >= 0.012 && C < 0.06 && b > 0) cream++;
      else if (C >= 0.1 && L > 0.5) vivid++;
    }
    const w = white / px;
    const c = cream / px;
    const v = vivid / px;
    if (c >= 0.35) return { i, graphics: true, templates: ['nen-toan-man-hinh', 'tieu-de-nhieu-kieu'], layout: 'fullscreen' };
    if (w >= 0.04 || v >= 0.02) return { i, graphics: true, templates: i % 2 ? ['nhan-dan', 'tieu-de-nhieu-kieu'] : ['the-trich-dan'], layout: 'blur' };
    return { i, graphics: false };
  });
  return {
    frames: labels,
    titleFont: { kind: 'serif', weight: 'bold', italic: true, note: 'serif nghiêng, nét tương phản' },
    bodyFont: { kind: 'sans', weight: 'regular', note: 'không chân, gọn' },
    subtitlePreset: 'serif',
  };
}

// ---------------- what the AI reader is asked (one call with the subtitle look) ----------------

const FONT_ASK_SCHEMA = {
  type: 'object',
  properties: {
    kind: { type: 'string', enum: ['sans', 'serif', 'display', 'script', 'hand'], description: 'sans = không chân, serif = có chân, display = chữ tiêu đề đặc biệt (cô đặc, khối), script = viết tay nét nối, hand = viết tay rời' },
    weight: { type: 'string', enum: ['light', 'regular', 'bold', 'black'] },
    italic: { type: 'boolean' },
    rounded: { type: 'boolean', description: 'Nét bo tròn' },
    condensed: { type: 'boolean', description: 'Chữ hẹp, cao' },
    note: { type: 'string', description: 'Mô tả ngắn kiểu chữ, ví dụ "serif nghiêng, tương phản nét cao"' },
  },
  required: ['kind'],
} as const;

/** Schema of the "kit" part of the AI answer (added to STYLE_SCHEMA). */
export function kitSchema(): Record<string, unknown> {
  const color = (d: string) => ({ type: 'string', description: `${d} (#RRGGBB)` });
  return {
    type: 'object',
    description: 'Bộ phong cách đồ họa (thẻ, chữ tiêu đề, nhãn…) của video mẫu',
    properties: {
      frames: {
        type: 'array',
        description: 'Mỗi khung hình đính kèm một mục, theo thứ tự (i = 0 là khung đầu tiên)',
        items: {
          type: 'object',
          properties: {
            i: { type: 'integer' },
            graphics: { type: 'boolean', description: 'Khung có đồ họa dựng thêm (thẻ, tiêu đề lớn, nhãn, biểu đồ, khung ảnh…), KHÔNG tính phụ đề chạy theo lời' },
            templates: { type: 'array', items: { type: 'string', enum: TEMPLATES.filter((t) => t.id !== 'phong-to').map((t) => t.id) }, description: 'Mẫu trong DANH SÁCH MẪU giống nhất với đồ họa thấy được (1-2 mẫu)' },
            layout: { type: 'string', enum: ['none', 'blur', 'split', 'fullscreen', 'punch'], description: 'none = thẻ đặt trên video, blur = nền video bị làm mờ / tối, split = chia đôi khung, fullscreen = đồ họa phủ kín khung, punch = video phóng to' },
          },
          required: ['i', 'graphics'],
        },
      },
      colors: {
        type: 'object',
        description: 'Màu của ĐỒ HỌA (không phải màu phòng, quần áo, da)',
        properties: {
          bg: color('Màu nền của đồ họa phủ kín khung'),
          card: color('Màu của thẻ / hộp'),
          cardText: color('Màu chữ trên thẻ'),
          text: color('Màu chữ tiêu đề đặt thẳng trên video'),
          accent: color('Màu nhấn chính'),
          accent2: color('Màu nhấn thứ hai'),
        },
      },
      titleFont: FONT_ASK_SCHEMA,
      bodyFont: FONT_ASK_SCHEMA,
      subtitlePreset: { type: 'string', enum: ['classic', 'highlight', 'serif', 'karaoke', 'follow'], description: 'classic = chữ trắng viền, highlight = từ khóa đổi màu, serif = chữ có chân 2 tầng mờ → nét, karaoke = tô màu dần theo lời, follow = ô màu chạy theo từng từ' },
      radius: { type: 'number', description: 'Độ bo góc của thẻ, px trên khung rộng 1080 (0 = vuông, 30 = bo nhiều)' },
    },
    required: ['frames'],
  };
}

/** Lines added to the prompt of "AI học phong cách" (v3). */
export function kitPromptLines(frames: number): string {
  return [
    '',
    `PHẦN "kit" (bộ phong cách đồ họa): với từng khung trong ${frames} khung hình (i = 0..${frames - 1}), cho biết có đồ họa dựng thêm không, giống mẫu nào trong danh sách dưới, bố cục gì. Đọc màu của đồ họa (không lấy màu phòng, quần áo, da), kiểu chữ tiêu đề và chữ thường, kiểu phụ đề gần nhất, độ bo góc.`,
    'DANH SÁCH MẪU:',
    TEMPLATES.filter((t) => t.id !== 'phong-to')
      .map((t) => `- ${t.id} — ${t.meta.name} (${t.meta.group})`)
      .join('\n'),
  ].join('\n');
}

const FONT_KINDS: FontKind[] = ['sans', 'serif', 'display', 'script', 'hand'];
const WEIGHTS: FontWeightAsk[] = ['light', 'regular', 'bold', 'black'];

function fontAsk(v: any): FontAsk | undefined {
  if (!v || typeof v !== 'object' || !FONT_KINDS.includes(v.kind)) return undefined;
  return {
    kind: v.kind,
    ...(WEIGHTS.includes(v.weight) ? { weight: v.weight } : {}),
    ...(typeof v.italic === 'boolean' ? { italic: v.italic } : {}),
    ...(typeof v.rounded === 'boolean' ? { rounded: v.rounded } : {}),
    ...(typeof v.condensed === 'boolean' ? { condensed: v.condensed } : {}),
    ...(typeof v.note === 'string' && v.note.trim() ? { note: v.note.trim().slice(0, 120) } : {}),
  };
}

/** The "kit" part of the AI answer, every field checked (null when missing). */
export function parseKitReading(v: any, frames: number): KitReading | null {
  if (!v || typeof v !== 'object') return null;
  const out: KitReading = {};
  if (Array.isArray(v.frames)) {
    out.frames = v.frames
      .filter((f: any) => f && Number.isInteger(f.i) && f.i >= 0 && f.i < frames)
      .map((f: any) => ({
        i: f.i,
        graphics: f.graphics === true,
        ...(Array.isArray(f.templates) ? { templates: f.templates.filter((x: unknown) => typeof x === 'string').slice(0, 3) } : {}),
        ...(LAYOUTS.includes(f.layout) ? { layout: f.layout } : {}),
      }));
  }
  if (v.colors && typeof v.colors === 'object') {
    const c: Partial<Record<HintRole, string>> = {};
    for (const r of HINT_ROLES) if (typeof v.colors[r] === 'string' && HEX.test(v.colors[r].trim())) c[r] = v.colors[r].trim().toUpperCase();
    if (Object.keys(c).length) out.colors = c;
  }
  const tf = fontAsk(v.titleFont);
  if (tf) out.titleFont = tf;
  const bf = fontAsk(v.bodyFont);
  if (bf) out.bodyFont = bf;
  if (PRESETS.includes(v.subtitlePreset)) out.subtitlePreset = v.subtitlePreset;
  if (typeof v.radius === 'number' && Number.isFinite(v.radius)) out.radius = Math.max(0, Math.min(60, v.radius));
  return out;
}

// ---------------- summary (Vietnamese, the table of the learning window) ----------------

export const PRESET_LABEL: Record<SubtitlePreset, string> = { classic: 'Cổ điển (chữ trắng viền)', highlight: 'Đánh dấu từ khóa', serif: 'Serif 2 tầng mờ → nét', karaoke: 'Karaoke', follow: 'Chữ đuổi ô màu' };

/** Rows [hạng mục, kết quả, gợi ý] added to the summary table for a v3 formula. */
export function kitSummaryRows(k: LearnedKit): Array<[string, string, string]> {
  const rows: Array<[string, string, string]> = [];
  const snap = k.snapped.length ? ` (AI gọi tên ${k.snapped.length} màu, app lấy đúng mã màu đo được)` : k.reader ? '' : ' (chỉ đo, chưa có AI xác định vai trò màu)';
  rows.push([
    'Bảng màu đồ họa',
    `Nền ${k.colors.bg}, thẻ ${k.colors.card}, chữ trên thẻ ${k.colors.cardText}, nhấn ${k.colors.accent} / ${k.colors.accent2}${snap}. Gom cụm: ${k.palette.slice(0, 6).map((p) => `${p.hex} ${pct(p.share)}`).join(', ')}`,
    k.basedOn ? `Gần nhất với bộ có sẵn "${k.basedOn.name}" (giống ${pct(k.basedOn.similarity)}).` : '',
  ]);
  rows.push([
    'Font',
    `Tiêu đề ${k.fonts.title} ${k.fonts.titleWeight}${k.fonts.titleItalic ? ' nghiêng' : ''}${k.fonts.titleNote ? ` (${k.fonts.titleNote})` : ''}; chữ thường ${k.fonts.body}${k.fonts.bodyNote ? ` (${k.fonts.bodyNote})` : ''}`,
    'Font gần nhất trong 25 font của app (đủ dấu tiếng Việt).',
  ]);
  rows.push(['Kiểu phụ đề (preset)', PRESET_LABEL[k.subtitlePreset], '']);
  if (k.density.sampled && k.density.withGraphics) {
    rows.push([
      'Đồ họa hay dùng',
      k.templates.length ? k.templates.slice(0, 6).map((t) => `${templateName(t.id)} ${pct(t.share)}`).join(', ') : 'Không nhận ra mẫu nào',
      LAYOUTS.filter((l) => l !== 'none' && k.layouts[l] >= 0.1).length ? `Bố cục: ${LAYOUTS.filter((l) => k.layouts[l] >= 0.1).map((l) => `${LAYOUT_LABEL[l]} ${pct(k.layouts[l])}`).join(', ')}.` : '',
    ]);
    rows.push(['Mật độ đồ họa', `${k.density.withGraphics}/${k.density.sampled} khung có đồ họa → ~${f1(k.density.perMinute)} đồ họa/phút (ước lượng)`, `AI đạo diễn đồ họa dùng mật độ "${DENSITY_TEXT[k.density.level]}".`]);
  } else rows.push(['Đồ họa hay dùng', 'Chưa xác định (cần AI đọc khung hình)', '']);
  rows.push(['Tiếng hiệu ứng', k.sfx.present ? `Có, ~${f1(k.sfx.perMinute)} tiếng ngắn/phút (ước lượng từ âm thanh)` : 'Không nghe thấy tiếng hiệu ứng ngắn', k.sfx.present ? 'Đồ họa được gắn tiếng hiệu ứng.' : '']);
  return rows;
}
