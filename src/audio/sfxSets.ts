// 2.4 D — automatic sounds for graphics. Each template suggests a sound for
// its entrance (and some for their exit) in meta.json "sfx"; a sound set
// (chosen in the "Âm thanh" tab, or the style kit's) turns that suggestion
// into a generated sound, and the sound is placed so its hit falls on the
// entrance animation. Pure: unit-tested.
import type { GraphicClip, ProjectDoc, SfxClip, SfxKind } from '../core/types';
import { addSfxClips, genSound, isSfxKind, makeSfxClip, SFX_INFO } from '../core/sfx';
import { items } from '../core/tracks';

/** How a set plays a suggested sound. */
export interface SoundPick {
  gen: SfxKind;
  len?: number;
  bright?: number;
  /** Multiplies the set's volume. */
  volume?: number;
}

export interface SfxSetDef {
  id: string;
  name: string;
  description: string;
  /** Suggested kind → what this set plays (missing = the suggested kind with its defaults). */
  map: Partial<Record<SfxKind, SoundPick>>;
  /** Add the exit sounds the templates suggest. */
  out: boolean;
  /** Volume of the added sounds (0..2). */
  volume: number;
}

export const SFX_SETS: SfxSetDef[] = [
  {
    id: 'chuan',
    name: 'Chuẩn',
    description: 'Tiếng mỗi mẫu gợi ý: whoosh cho chữ và thẻ bay vào, pop cho chip, ding cho thông báo…',
    map: {},
    out: true,
    volume: 0.7,
  },
  {
    id: 'pop-whoosh',
    name: 'Pop + whoosh',
    description: 'Gọn, hiện đại: tiêu đề và thẻ "vút" vào, chip và biểu tượng "pop" (bộ Đen – Vàng).',
    map: {
      'swoosh-up': { gen: 'whoosh', len: 0.45 },
      click: { gen: 'pop' },
      tick: { gen: 'pop', len: 0.1 },
      ding: { gen: 'pop', len: 0.18 },
      sparkle: { gen: 'pop', len: 0.16, bright: 0.7 },
      cash: { gen: 'pop', len: 0.16 },
      type: { gen: 'pop', len: 0.12 },
    },
    out: true,
    volume: 0.7,
  },
  {
    id: 'tin-tuc',
    name: 'Tin tức mạnh',
    description: 'Whoosh dày và sáng, chuông "ding" cho thẻ và thông báo (bộ Đỏ tin tức).',
    map: {
      whoosh: { gen: 'whoosh', len: 0.7, bright: 0.85, volume: 1.25 },
      'swoosh-up': { gen: 'whoosh', len: 0.6, bright: 0.85, volume: 1.25 },
      pop: { gen: 'ding', len: 0.7, bright: 0.75 },
      click: { gen: 'ding', len: 0.6, bright: 0.75 },
      sparkle: { gen: 'ding', len: 0.9, bright: 0.85 },
      type: { gen: 'tick' },
    },
    out: true,
    volume: 0.8,
  },
  {
    id: 'nhe',
    name: 'Nhẹ nhàng',
    description: 'Tiếng nhỏ và trầm, chỉ khi đồ họa hiện ra (không có tiếng lúc ẩn): hợp video y tế, giáo dục.',
    map: {
      whoosh: { gen: 'whoosh', bright: 0.2, len: 0.6 },
      'swoosh-up': { gen: 'swoosh-up', bright: 0.25 },
      pop: { gen: 'pop', bright: 0.2 },
      ding: { gen: 'ding', bright: 0.3, len: 1.2 },
      click: { gen: 'tick', bright: 0.3 },
      cash: { gen: 'ding', bright: 0.4 },
    },
    out: false,
    volume: 0.45,
  },
];

export function sfxSetById(id: string | undefined): SfxSetDef | undefined {
  return SFX_SETS.find((s) => s.id === id);
}

/** What a template suggests (meta.json "sfx": a kind, or { "in": kind, "out": kind }). */
export function templateSfx(raw: unknown): { in?: SfxKind; out?: SfxKind } {
  if (isSfxKind(raw)) return { in: raw };
  if (raw && typeof raw === 'object') {
    const o = raw as { in?: unknown; out?: unknown };
    return { in: isSfxKind(o.in) ? o.in : undefined, out: isSfxKind(o.out) ? o.out : undefined };
  }
  return {};
}

/**
 * Seconds from the start of a sound to its hit (the moment the ear places
 * it): the peak of the noise sweeps, the attack of the struck sounds.
 */
export function hitTime(kind: SfxKind, len: number): number {
  switch (kind) {
    case 'whoosh':
      return 0.58 * len;
    case 'swoosh-up':
      return 0.72 * len;
    case 'swoosh-down':
      return 0.28 * len;
    case 'cash':
      return 0.04;
    default:
      return 0;
  }
}

/** Template data the placement needs (a TemplateDef has it). */
export interface TemplateInfo {
  meta: { sfx?: unknown };
  schema: { params: Array<{ key: string; default?: unknown }> };
}

const num = (v: unknown, d: number) => (typeof v === 'number' && Number.isFinite(v) ? v : d);

/** A parameter of a graphic, or its template default. */
function param(g: GraphicClip, def: TemplateInfo, key: string): unknown {
  return g.params[key] ?? def.schema.params.find((p) => p.key === key)?.default;
}

/** Small stable number from a string (variant of the sound, so repeated graphics do not sound identical). */
function strHash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

/**
 * The sounds a graphic gets with a sound set: its entrance sound (hit at 60 %
 * of the entrance animation) and, if the set adds them, its exit sound (hit
 * in the middle of the exit animation). Empty when the template suggests none.
 */
export function soundsForGraphic(g: GraphicClip, def: TemplateInfo | undefined, set: SfxSetDef): SfxClip[] {
  if (!def) return [];
  const sug = templateSfx(def.meta.sfx);
  const out: SfxClip[] = [];
  const place = (kind: SfxKind, at: 'in' | 'out', hitAt: number) => {
    const pick = set.map[kind] ?? { gen: kind };
    const sound = genSound(pick.gen, { seed: 1 + (strHash(g.id + at) % 5), len: pick.len ?? SFX_INFO[pick.gen].len, bright: pick.bright ?? SFX_INFO[pick.gen].bright });
    let start = hitAt - hitTime(sound.gen, sound.len);
    let offset = 0;
    if (start < 0) {
      // at the very start of the timeline: cut the lead-in, keep the hit in place
      offset = Math.min(sound.len - 0.05, -start);
      start = 0;
    }
    const volume = Math.min(2, Math.max(0, set.volume * (pick.volume ?? 1)));
    out.push(makeSfxClip(sound, start, { offset, duration: sound.len - offset, volume, graphicId: g.id, at }));
  };
  if (sug.in) {
    const enter = param(g, def, 'in');
    const inDur = enter === 'none' ? 0 : Math.min(1, Math.max(0.05, num(param(g, def, 'inDur'), 0.3)));
    place(sug.in, 'in', g.start + 0.6 * inDur);
  }
  if (sug.out && set.out && g.duration > 0.6) {
    const exit = param(g, def, 'out');
    const outDur = exit === 'none' ? 0 : Math.min(1, Math.max(0.05, num(param(g, def, 'outDur'), 0.3)));
    place(sug.out, 'out', g.start + g.duration - outDur * 0.5);
  }
  return out;
}

/** Sound set a project uses: its own choice, else the style kit's, else "Chuẩn". */
export function projectSfxSet(doc: ProjectDoc, kitSet?: (kitId: string | undefined) => string | undefined): SfxSetDef {
  return sfxSetById(doc.audio?.sfxSet) ?? sfxSetById(kitSet?.(doc.styleKit)) ?? SFX_SETS[0];
}

/**
 * "Gắn tiếng cho mọi đồ họa": the graphics (all, or `ids`) that have no sound
 * attached yet get their sounds. One document change (one undo step).
 */
export function attachSounds(
  doc: ProjectDoc,
  lookup: (templateId: string) => TemplateInfo | undefined,
  set: SfxSetDef,
  ids?: string[],
): { doc: ProjectDoc; graphics: number; sounds: number } {
  const has = new Set(items(doc, 'sfx').map((s) => s.graphicId).filter(Boolean));
  const add: SfxClip[] = [];
  let graphics = 0;
  for (const g of items(doc, 'graphic')) {
    if ((ids && !ids.includes(g.id)) || has.has(g.id)) continue;
    const s = soundsForGraphic(g, lookup(g.templateId), set);
    if (!s.length) continue;
    graphics++;
    add.push(...s);
  }
  return { doc: addSfxClips(doc, add), graphics, sounds: add.length };
}
