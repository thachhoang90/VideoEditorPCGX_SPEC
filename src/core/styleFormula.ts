// 2.4 E.3 — reading a saved "công thức phong cách" (.style.json): version 1
// (2.3.6), 2 (2.3.8) and 3 (2.4 E, with the style kit). Pure: unit-tested.
// Unknown or malformed kit fields are dropped (the formula still opens without
// its kit); a newer version is refused with a clear message.
import type { LearnedKit, LearnedKitRole, LearnedLayout, StyleFormula } from './styleMath';

export const STYLE_FORMULA_VERSION = 3;

const HEX = /^#[0-9a-f]{6}$/i;
const ROLES: LearnedKitRole[] = ['bg', 'bg2', 'card', 'cardText', 'text', 'accent', 'accent2', 'primary', 'muted'];
const LAYOUTS: LearnedLayout[] = ['none', 'blur', 'split', 'fullscreen', 'punch'];
const PRESETS = ['classic', 'highlight', 'serif', 'karaoke', 'follow'] as const;
const LEVELS = ['low', 'mid', 'high'] as const;

const num = (v: unknown, lo: number, hi: number): number | undefined => {
  const n = typeof v === 'number' ? v : NaN;
  return Number.isFinite(n) ? Math.max(lo, Math.min(hi, n)) : undefined;
};
const str = (v: unknown, max: number): string | undefined => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : undefined);
const hex = (v: unknown): string | undefined => (typeof v === 'string' && HEX.test(v.trim()) ? v.trim().toUpperCase() : undefined);

/** A saved kit with every field checked, or null when its core (colours, fonts) is missing. */
export function cleanLearnedKit(raw: unknown): LearnedKit | null {
  const r = raw as Record<string, any> | null;
  if (!r || typeof r !== 'object' || !r.colors || typeof r.colors !== 'object' || !r.fonts) return null;
  const colors = {} as Record<LearnedKitRole, string>;
  for (const k of ROLES) {
    const c = hex(r.colors[k]);
    if (!c) return null;
    colors[k] = c;
  }
  const title = str(r.fonts.title, 60);
  const body = str(r.fonts.body, 60);
  if (!title || !body) return null;
  const layouts = {} as Record<LearnedLayout, number>;
  for (const l of LAYOUTS) layouts[l] = num(r.layouts?.[l], 0, 1) ?? 0;
  const perMinute = num(r.density?.perMinute, 0, 60) ?? 0;
  const level = LEVELS.includes(r.density?.level) ? r.density.level : 'mid';
  const basedOn =
    r.basedOn && typeof r.basedOn === 'object' && str(r.basedOn.id, 40) ? { id: str(r.basedOn.id, 40)!, name: str(r.basedOn.name, 80) ?? r.basedOn.id, similarity: num(r.basedOn.similarity, 0, 1) ?? 0 } : null;
  return {
    palette: (Array.isArray(r.palette) ? r.palette : [])
      .filter((p: any) => hex(p?.hex))
      .slice(0, 12)
      .map((p: any) => ({ hex: hex(p.hex)!, share: num(p.share, 0, 1) ?? 0 })),
    colors,
    snapped: (Array.isArray(r.snapped) ? r.snapped : []).filter((x: unknown) => ROLES.includes(x as LearnedKitRole)),
    fonts: {
      title,
      body,
      titleWeight: Math.round(num(r.fonts.titleWeight, 100, 1000) ?? 700),
      titleItalic: r.fonts.titleItalic === true,
      ...(str(r.fonts.titleNote, 120) ? { titleNote: str(r.fonts.titleNote, 120) } : {}),
      ...(str(r.fonts.bodyNote, 120) ? { bodyNote: str(r.fonts.bodyNote, 120) } : {}),
    },
    subtitlePreset: PRESETS.includes(r.subtitlePreset) ? r.subtitlePreset : 'classic',
    templates: (Array.isArray(r.templates) ? r.templates : [])
      .filter((t: any) => typeof t?.id === 'string' && /^[a-z0-9-]{1,40}$/.test(t.id))
      .slice(0, 40)
      .map((t: any) => ({ id: t.id, count: Math.round(num(t.count, 0, 1000) ?? 0), share: num(t.share, 0, 1) ?? 0 })),
    layouts,
    density: { perMinute, level, withGraphics: Math.round(num(r.density?.withGraphics, 0, 1000) ?? 0), sampled: Math.round(num(r.density?.sampled, 0, 1000) ?? 0) },
    sfx: { present: r.sfx?.present === true, perMinute: num(r.sfx?.perMinute, 0, 120) ?? 0 },
    radius: Math.round(num(r.radius, 0, 60) ?? 28),
    basedOn,
    reader: str(r.reader, 40) ?? null,
  };
}

/**
 * A .style.json (parsed JSON) → the formula, or a Vietnamese error. Version 1
 * / 2 files open as they are (no kit); a version 3 kit is checked field by field.
 */
export function parseStyleFormula(raw: unknown): { formula?: StyleFormula; error?: string; note?: string } {
  const r = raw as Record<string, any> | null;
  if (!r || typeof r !== 'object') return { error: 'File không phải công thức phong cách (.style.json).' };
  if (r.kind === 'graphics-plan') return { error: 'Đây là file kế hoạch đồ họa (.graphics.json). Mở nó ở tab Đồ họa → "Nhập kế hoạch".' };
  if (Array.isArray(r.tracks)) return { error: 'Đây là file dự án, không phải công thức phong cách.' };
  if (r.kind !== 'style-formula' || !r.pacing || !r.motion || !r.subtitles || !r.broll || !r.music || !r.source) return { error: 'File không phải công thức phong cách (.style.json).' };
  const version = typeof r.version === 'number' ? r.version : 1;
  if (version > STYLE_FORMULA_VERSION) return { error: `Công thức này do bản app mới hơn tạo (phiên bản ${version}). Hãy cập nhật app.` };
  const f = { ...r, version: version >= 3 ? 3 : version >= 2 ? 2 : 1, name: str(r.name, 120) ?? 'Phong cách', tips: Array.isArray(r.tips) ? r.tips.filter((t: unknown) => typeof t === 'string') : [], aiReader: str(r.aiReader, 40) ?? null } as StyleFormula;
  delete (f as Partial<StyleFormula>).kit;
  let note: string | undefined;
  if (version >= 3 && r.kit !== undefined) {
    const kit = cleanLearnedKit(r.kit);
    if (kit) f.kit = kit;
    else note = 'Phần bộ phong cách trong file bị hỏng nên đã bỏ qua; các số liệu khác vẫn dùng được.';
  }
  return { formula: f, ...(note ? { note } : {}) };
}
