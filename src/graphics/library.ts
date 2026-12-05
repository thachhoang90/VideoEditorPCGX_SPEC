// 2.4 C — entries of the "Đồ họa" library: every template and every preset,
// grouped, with search (Vietnamese with or without marks) and the templates
// the current style kit prefers first. Pure: unit-tested.
import { TEMPLATES } from './model';
import { kitById, type StyleKit } from './theme';
import type { TemplateDef } from './types';

export interface LibraryEntry {
  /** "templateId" or "templateId--presetId" (thumbnail file name). */
  key: string;
  templateId: string;
  presetId?: string;
  name: string;
  templateName: string;
  group: string;
  description: string;
  layout: boolean;
}

export interface LibraryGroup {
  id: string;
  name: string;
  entries: LibraryEntry[];
}

export const GROUP_ORDER = ['Chữ & tiêu đề', 'Thẻ & danh sách', 'Số liệu', 'Mạng xã hội', 'Sơ đồ & quy trình', 'Khung & hiệu ứng', 'Bố cục'];

/** Lower case, no Vietnamese marks ("Đồ họa" → "do hoa"). */
export function fold(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[đĐ]/g, 'd')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

function entriesOf(t: TemplateDef): LibraryEntry[] {
  const base = { templateId: t.id, templateName: t.meta.name, group: t.meta.group, description: t.meta.description ?? '', layout: !!t.meta.layout };
  return [{ ...base, key: t.id, name: t.meta.name }, ...(t.meta.presets ?? []).map((p) => ({ ...base, key: `${t.id}--${p.id}`, presetId: p.id, name: p.name }))];
}

const haystack = new Map<string, string>();
function hay(e: LibraryEntry, t: TemplateDef): string {
  let h = haystack.get(e.key);
  if (h === undefined) {
    h = fold([e.name, e.templateName, e.group, e.description, ...(t.meta.tags ?? [])].join(' '));
    haystack.set(e.key, h);
  }
  return h;
}

/** Does the entry match every word of the query? */
export function matches(e: LibraryEntry, query: string, defs: TemplateDef[] = TEMPLATES): boolean {
  const words = fold(query).split(' ').filter(Boolean);
  if (!words.length) return true;
  const t = defs.find((d) => d.id === e.templateId);
  if (!t) return false;
  const h = hay(e, t);
  return words.every((w) => h.includes(w));
}

/** Groups of the library for a search and a style kit (its preferred entries first). */
export function libraryGroups(query = '', kitOrId?: string | StyleKit, defs: TemplateDef[] = TEMPLATES): LibraryGroup[] {
  const all = defs.flatMap(entriesOf).filter((e) => matches(e, query, defs));
  const groups: LibraryGroup[] = [];
  const kit = typeof kitOrId === 'string' || kitOrId === undefined ? kitById(kitOrId) : kitOrId;
  if (kit) {
    const pref: LibraryEntry[] = [];
    for (const ref of kit.preferred) {
      const [id, presetId] = ref.split(':');
      const e = all.find((x) => x.templateId === id && x.presetId === presetId);
      if (e) pref.push(e);
    }
    if (pref.length) groups.push({ id: 'kit', name: `Gợi ý cho bộ "${kit.name}"`, entries: pref });
  }
  const names = [...GROUP_ORDER, ...new Set(all.map((e) => e.group).filter((g) => !GROUP_ORDER.includes(g)))];
  for (const name of names) {
    const entries = all.filter((e) => e.group === name);
    if (entries.length) groups.push({ id: fold(name).replace(/[^a-z0-9]+/g, '-'), name, entries });
  }
  return groups;
}

/** Number of library entries (templates + presets). */
export function libraryCount(defs: TemplateDef[] = TEMPLATES): number {
  return defs.reduce((n, t) => n + 1 + (t.meta.presets?.length ?? 0), 0);
}
