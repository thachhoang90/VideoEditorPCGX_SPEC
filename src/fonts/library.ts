// 2.4 B — font library: the bundled OFL fonts (catalog.generated.ts, checked
// for Vietnamese by scripts/fonts-catalog.mjs) and the fonts the user imports
// (.ttf / .otf / .woff / .woff2, kept in IndexedDB — inside the app's data
// folder on the desktop version). Gives the fonts to the page (font picker),
// to the preview iframe (bytes) and to the export window (base64).
import { create } from 'zustand';
import { FONT_CATALOG } from './catalog.generated';
import type { CatalogFamily } from './types';
import type { SceneFont } from '../graphics/types';
import type { UserFontRef } from '../core/types';
import { idbAll, idbDelete, idbSet } from '../storage/idb';

export const DEFAULT_FONT = 'Be Vietnam Pro';
/** Sentence shown by the font picker: every tone mark and the special letters. */
export const PREVIEW_SENTENCE = 'Quá đẳng cấp! Ắ Ặ Ữ Ỹ Đ ơ ư';

export { FONT_CATALOG };

export interface UserFont {
  family: string;
  hash: string;
  name: string;
  data: ArrayBuffer;
  added: string;
}

interface FontState {
  user: UserFont[];
  loaded: boolean;
}

export const useFonts = create<FontState>(() => ({ user: [], loaded: false }));

const MAX_FONT_BYTES = 25 * 1024 * 1024;
const EXT = /\.(ttf|otf|woff2?)$/i;

export function catalogFamily(family: string): CatalogFamily | undefined {
  return FONT_CATALOG.find((f) => f.family === family);
}

export function userFont(family: string): UserFont | undefined {
  return useFonts.getState().user.find((f) => f.family === family);
}

export function isKnownFamily(family: string): boolean {
  return !!catalogFamily(family) || !!userFont(family);
}

/** Families for the picker: bundled ones by group, then the user's. */
export function pickerGroups(): Array<{ group: string; families: string[] }> {
  const groups = new Map<string, string[]>();
  for (const f of FONT_CATALOG) groups.set(f.group, [...(groups.get(f.group) ?? []), f.family]);
  const out = [...groups.entries()].map(([group, families]) => ({ group, families }));
  const mine = useFonts.getState().user.map((f) => f.family);
  if (mine.length) out.push({ group: 'Font đã nhập', families: mine });
  return out;
}

/** Read the user's fonts from IndexedDB (once). */
export async function loadUserFonts(): Promise<UserFont[]> {
  if (useFonts.getState().loaded) return useFonts.getState().user;
  const list = await idbAll<UserFont>('fonts').catch(() => [] as UserFont[]);
  list.sort((a, b) => a.family.localeCompare(b.family, 'vi'));
  useFonts.setState({ user: list, loaded: true });
  return list;
}

async function sha256(buf: ArrayBuffer): Promise<string> {
  const d = await crypto.subtle.digest('SHA-256', buf);
  return Array.from(new Uint8Array(d), (b) => b.toString(16).padStart(2, '0')).join('');
}

/** Family name from the file name: "Bé Bự-Bold.ttf" → "Bé Bự-Bold". */
export function familyFromFileName(name: string): string {
  const base = name.replace(EXT, '').replace(/[_]+/g, ' ').replace(/["\\;{}<>[\]=]/g, '').trim();
  return (base || 'Font nhập').slice(0, 60);
}

export class FontImportError extends Error {}

/**
 * Import a font file: checked by the browser (it must load), stored under the
 * SHA-256 of its bytes. Same file twice = the same font.
 */
export async function importUserFont(file: File): Promise<UserFont> {
  if (!EXT.test(file.name)) throw new FontImportError(`"${file.name}" không phải file font (.ttf, .otf, .woff, .woff2).`);
  if (file.size > MAX_FONT_BYTES) throw new FontImportError(`"${file.name}" lớn quá 25 MB.`);
  const data = await file.arrayBuffer();
  const hash = await sha256(data);
  await loadUserFonts();
  const same = useFonts.getState().user.find((f) => f.hash === hash);
  if (same) return same;
  let family = familyFromFileName(file.name);
  const taken = (n: string) => !!catalogFamily(n) || useFonts.getState().user.some((f) => f.family === n);
  for (let i = 2; taken(family); i++) family = `${familyFromFileName(file.name)} ${i}`;
  try {
    const face = new FontFace(family, data.slice(0));
    await face.load();
    document.fonts.add(face);
    docLoaded.add(family);
  } catch {
    throw new FontImportError(`Trình duyệt không đọc được font "${file.name}" (file hỏng hoặc định dạng không hỗ trợ).`);
  }
  const f: UserFont = { family, hash, name: file.name, data, added: new Date().toISOString() };
  await idbSet('fonts', hash, f);
  useFonts.setState((s) => ({ user: [...s.user, f].sort((a, b) => a.family.localeCompare(b.family, 'vi')) }));
  return f;
}

export async function removeUserFont(hash: string): Promise<void> {
  await idbDelete('fonts', hash);
  useFonts.setState((s) => ({ user: s.user.filter((f) => f.hash !== hash) }));
}

/** Project references of the imported fonts a project uses. */
export function userFontRefs(families: Iterable<string>): UserFontRef[] {
  const out: UserFontRef[] = [];
  for (const fam of families) {
    const u = userFont(fam);
    if (u) out.push({ family: u.family, hash: u.hash, name: u.name });
  }
  return out;
}

/** Fonts a project names that are not in the store (imported on another computer). */
export function missingUserFonts(refs: UserFontRef[] | undefined): UserFontRef[] {
  const have = new Set(useFonts.getState().user.map((f) => f.hash));
  return (refs ?? []).filter((r) => !have.has(r.hash));
}

// ---------------- loading ----------------

const docLoaded = new Set<string>();

/** Make a family usable by the page (font picker preview, form fields). */
export async function ensureDocumentFamily(family: string): Promise<void> {
  if (docLoaded.has(family)) return;
  docLoaded.add(family);
  const cat = catalogFamily(family);
  const faces: FontFace[] = [];
  if (cat) {
    for (const face of cat.faces) for (const f of face.files) faces.push(new FontFace(family, `url("${f.url}")`, { weight: face.weight, style: face.style, unicodeRange: f.range }));
  } else {
    const u = userFont(family);
    if (u) faces.push(new FontFace(family, u.data.slice(0)));
  }
  for (const f of faces) document.fonts.add(f);
  await Promise.all(faces.map((f) => f.load().catch(() => undefined)));
}

const bytesCache = new Map<string, Promise<ArrayBuffer>>();

function fetchBytes(url: string): Promise<ArrayBuffer> {
  let p = bytesCache.get(url);
  if (!p) {
    p = fetch(url).then((r) => {
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return r.arrayBuffer();
    });
    p.catch(() => bytesCache.delete(url));
    bytesCache.set(url, p);
  }
  return p;
}

function toBase64(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf);
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

/**
 * Font files of some families for the graphics runtime. Unknown families are
 * skipped (the runtime falls back to Be Vietnam Pro). `base64` for the export
 * window (executeJavaScript), bytes for the preview iframe (postMessage).
 */
export async function sceneFonts(families: string[], as: 'bytes' | 'base64' = 'bytes'): Promise<{ fonts: SceneFont[]; missing: string[] }> {
  const fonts: SceneFont[] = [];
  const missing: string[] = [];
  const want = new Set([DEFAULT_FONT, ...families]);
  for (const family of want) {
    const cat = catalogFamily(family);
    if (cat) {
      for (const face of cat.faces) {
        for (const f of face.files) {
          const data = await fetchBytes(f.url);
          fonts.push({ family, weight: face.weight, style: face.style, unicodeRange: f.range, data: as === 'base64' ? toBase64(data) : data });
        }
      }
      continue;
    }
    const u = userFont(family);
    if (u) {
      fonts.push({ family, weight: '100 1000', style: 'normal', data: as === 'base64' ? toBase64(u.data) : u.data.slice(0) });
      continue;
    }
    missing.push(family);
  }
  return { fonts, missing };
}
