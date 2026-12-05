// 2.4 C — theme (style kit values the templates read) and the built-in
// style kits. Pure: unit-tested. The runtime turns a Theme into CSS variables
// --th-* on the stage; template parameters marked "theme" take the kit value
// until the user sets their own.
import type { SubtitlePreset, SubtitleStyle, TransitionKind } from '../core/types';
import type { Theme, ThemeKey } from './types';

/** Look of the stage B templates (white text, yellow accent, dark cards). */
export const DEFAULT_THEME: Theme = {
  primary: '#FFFFFF',
  accent: '#F2E36B',
  accent2: '#7EF0C8',
  text: '#FFFFFF',
  card: '#1C1C1E',
  cardText: '#FFFFFF',
  muted: '#A1A1AA',
  bg: '#111114',
  bg2: '#2A2A31',
  titleFont: 'Be Vietnam Pro',
  bodyFont: 'Be Vietnam Pro',
  titleWeight: 800,
  titleItalic: false,
  radius: 28,
  shadow: 0.35,
};

export interface StyleKit {
  id: string;
  name: string;
  description: string;
  theme: Theme;
  /** Subtitle style fields the kit sets (preset, colours, fonts, box). */
  subtitle: Partial<Pick<SubtitleStyle, 'preset' | 'accent' | 'font' | 'emphFont' | 'color' | 'box' | 'boxColor' | 'boxOpacity' | 'outline' | 'uppercase'>> & { preset: SubtitlePreset };
  /** Transition put at the cuts of the main video ("mờ → nét"). */
  transition: { kind: TransitionKind; dur: number };
  /** Templates / presets shown first in the library ("templateId" or "templateId:presetId"). */
  preferred: string[];
  /** 2.4 D: sound set (src/audio/sfxSets.ts) of the automatic graphic sounds; applying the kit suggests turning them on. */
  sfxSet?: string;
  /** 2.4 E.3: applying the kit turns the automatic graphic sounds on (learnt kit whose reference has sound effects). */
  autoSfx?: boolean;
}

export const STYLE_KITS: StyleKit[] = [
  {
    id: 'den-vang',
    name: 'Đen – Vàng',
    description: 'Thẻ tối bo góc, màu nhấn vàng, chữ trắng đậm; nền video mờ và tối khi thẻ hiện; phụ đề đánh dấu vàng.',
    theme: {
      primary: '#FFFFFF',
      accent: '#F2E36B',
      accent2: '#F2E36B',
      text: '#FFFFFF',
      card: '#17171A',
      cardText: '#FFFFFF',
      muted: '#9B9BA3',
      bg: '#0C0C0E',
      bg2: '#26262C',
      titleFont: 'Be Vietnam Pro',
      bodyFont: 'Be Vietnam Pro',
      titleWeight: 900,
      titleItalic: false,
      radius: 30,
      shadow: 0.45,
    },
    subtitle: { preset: 'highlight', accent: '#F2E36B', font: 'Be Vietnam Pro', color: '#FFFFFF', outline: false, uppercase: false },
    transition: { kind: 'blur', dur: 0.35 },
    preferred: ['the-tinh-nang', 'tieu-de-lon', 'chip', 'chu:hop-vang', 'checklist', 'bieu-tuong-app', 'gia-dem', 'dien-thoai'],
    sfxSet: 'pop-whoosh',
  },
  {
    id: 'kem-cam-serif',
    name: 'Kem – Cam Serif',
    description: 'Nền kem, thẻ trắng bóng mềm, cam + xanh bạc hà, tiêu đề serif nghiêng; phụ đề serif 2 tầng mờ → nét.',
    theme: {
      primary: '#FF8A3D',
      accent: '#FF8A3D',
      accent2: '#7ED6B5',
      text: '#FFF4E6',
      card: '#FFFFFF',
      cardText: '#2B2420',
      muted: '#8A7F75',
      bg: '#F7EFE2',
      bg2: '#EEDDC4',
      titleFont: 'Playfair Display',
      bodyFont: 'Be Vietnam Pro',
      titleWeight: 700,
      titleItalic: true,
      radius: 34,
      shadow: 0.22,
    },
    subtitle: { preset: 'serif', accent: '#FFD9A8', font: 'Be Vietnam Pro', emphFont: 'Playfair Display', color: '#FFFFFF', outline: false, uppercase: false },
    transition: { kind: 'blur', dur: 0.4 },
    preferred: ['tieu-de-nhieu-kieu', 'bieu-do-cot', 'nen-toan-man-hinh', 'chia-doi', 'bieu-tuong-app', 'nhan-dan', 'the-trich-dan', 'the-nghieng-3d'],
  },
  // 2.4 C (sau thử nghiệm): thêm 5 bộ cho nhiều loại nội dung
  {
    id: 'trang-xanh-y-te',
    name: 'Trắng – Xanh y tế',
    description: 'Thẻ trắng sạch, xanh dương + xanh ngọc, tiêu đề Lexend; hợp nội dung bệnh viện, tư vấn sức khỏe; phụ đề chữ đuổi ô xanh.',
    theme: {
      primary: '#2563EB',
      accent: '#60A5FA',
      accent2: '#5EEAD4',
      text: '#FFFFFF',
      card: '#FFFFFF',
      cardText: '#0F2A4A',
      muted: '#64748B',
      bg: '#EEF5FF',
      bg2: '#D6E6FB',
      titleFont: 'Lexend',
      bodyFont: 'Be Vietnam Pro',
      titleWeight: 700,
      titleItalic: false,
      radius: 24,
      shadow: 0.22,
    },
    subtitle: { preset: 'follow', accent: '#2563EB', font: 'Be Vietnam Pro', color: '#FFFFFF', outline: false, uppercase: false },
    transition: { kind: 'dissolve', dur: 0.3 },
    preferred: ['thong-bao', 'so-lieu', 'vong-phan-tram', 'checklist', 'mui-ten-buoc', 'the-tinh-nang', 'tieu-de-lon', 'chip'],
    sfxSet: 'nhe',
  },
  {
    id: 'hong-pastel',
    name: 'Hồng pastel',
    description: 'Hồng phấn + tím oải hương, bo tròn nhiều, chữ Quicksand / Nunito mềm; hợp nội dung mẹ và bé, làm đẹp; phụ đề karaoke hồng.',
    theme: {
      primary: '#FF6FA8',
      accent: '#FF9EC4',
      accent2: '#C4B5FD',
      text: '#FFFFFF',
      card: '#FFF7FB',
      cardText: '#4A2340',
      muted: '#9C7A90',
      bg: '#FFE8F2',
      bg2: '#F3E3FF',
      titleFont: 'Quicksand',
      bodyFont: 'Nunito',
      titleWeight: 700,
      titleItalic: false,
      radius: 40,
      shadow: 0.18,
    },
    subtitle: { preset: 'karaoke', accent: '#FF9EC4', font: 'Nunito', color: '#FFFFFF', outline: false, uppercase: false },
    transition: { kind: 'dissolve', dur: 0.35 },
    preferred: ['binh-luan-tim', 'the-follow', 'avatar-noi', 'chu-pop-lap-lanh', 'o-chat', 'checklist', 'thong-bao', 'hat-lap-lanh'],
  },
  {
    id: 'neon-tim',
    name: 'Neon tím',
    description: 'Nền tím than, viền phát sáng xanh lơ + hồng sen, chữ Chakra Petch; hợp công nghệ, game, mẹo app; phụ đề chữ đuổi ô hồng.',
    theme: {
      primary: '#A855F7',
      accent: '#22D3EE',
      accent2: '#F472B6',
      text: '#FFFFFF',
      card: '#1A1033',
      cardText: '#F5F3FF',
      muted: '#A78BFA',
      bg: '#0E0820',
      bg2: '#2A1650',
      titleFont: 'Chakra Petch',
      bodyFont: 'Be Vietnam Pro',
      titleWeight: 700,
      titleItalic: false,
      radius: 16,
      shadow: 0.5,
    },
    subtitle: { preset: 'follow', accent: '#F472B6', font: 'Be Vietnam Pro', color: '#FFFFFF', outline: false, uppercase: false },
    transition: { kind: 'zoom', dur: 0.3 },
    preferred: ['dien-thoai', 'khung-chon-figma', 'rec-dong-ho', 'thanh-timeline', 'cay-thu-muc', 'the-nghieng-3d', 'tieu-de-lon:vien-rong', 'chip'],
  },
  {
    id: 'xanh-la-tuoi',
    name: 'Xanh lá tươi',
    description: 'Xanh lá non + vàng nắng, thẻ trắng, tiêu đề Montserrat đậm; hợp dinh dưỡng, lối sống khỏe, mẹo nhà bếp; phụ đề đánh dấu xanh.',
    theme: {
      primary: '#16A34A',
      accent: '#A3E635',
      accent2: '#FDE047',
      text: '#FFFFFF',
      card: '#FFFFFF',
      cardText: '#14361F',
      muted: '#6B8F71',
      bg: '#ECFCE5',
      bg2: '#D9F99D',
      titleFont: 'Montserrat',
      bodyFont: 'Be Vietnam Pro',
      titleWeight: 800,
      titleItalic: false,
      radius: 26,
      shadow: 0.25,
    },
    subtitle: { preset: 'highlight', accent: '#A3E635', font: 'Be Vietnam Pro', color: '#FFFFFF', outline: false, uppercase: false },
    transition: { kind: 'blur', dur: 0.3 },
    preferred: ['checklist', 'bieu-do-cot', 'so-lieu', 'thanh-tien-do', 'mui-ten-buoc', 'the-tinh-nang', 'nhan-dan', 'chip'],
  },
  {
    id: 'do-tin-tuc',
    name: 'Đỏ tin tức',
    description: 'Đỏ + trắng + vàng như bản tin, tiêu đề Oswald cao gọn, góc vuông; hợp tin nhanh, cảnh báo, thông báo; phụ đề cổ điển hộp đỏ (xuất được cả trên web).',
    theme: {
      primary: '#D71920',
      accent: '#FFD23F',
      accent2: '#FF6B6B',
      text: '#FFFFFF',
      card: '#FFFFFF',
      cardText: '#141414',
      muted: '#6B6B6B',
      bg: '#141414',
      bg2: '#2B2B2B',
      titleFont: 'Oswald',
      bodyFont: 'Roboto',
      titleWeight: 700,
      titleItalic: false,
      radius: 6,
      shadow: 0.35,
    },
    subtitle: { preset: 'classic', color: '#FFFFFF', box: true, boxColor: '#D71920', boxOpacity: 0.92, outline: false, uppercase: false },
    transition: { kind: 'whip', dur: 0.25 },
    preferred: ['tieu-de-lon', 'thong-bao', 'chip', 'so-lieu', 'rec-dong-ho', 'thanh-timeline', 'the-trich-dan', 'nhan-dan'],
    sfxSet: 'tin-tuc',
  },
];

export function kitById(id: string | undefined): StyleKit | undefined {
  return STYLE_KITS.find((k) => k.id === id);
}

const HEX = /^#[0-9a-f]{6}$/i;
const COLOR_KEYS: ThemeKey[] = ['primary', 'accent', 'accent2', 'text', 'card', 'cardText', 'muted', 'bg', 'bg2'];

/** A theme from a saved value: unknown / wrong fields fall back to `base`. */
export function normalizeTheme(raw: unknown, base: Theme = DEFAULT_THEME): Theme {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Partial<Record<ThemeKey, unknown>>;
  const out: Theme = { ...base };
  for (const k of COLOR_KEYS) if (typeof r[k] === 'string' && HEX.test(r[k] as string)) (out as unknown as Record<string, unknown>)[k] = r[k];
  for (const k of ['titleFont', 'bodyFont'] as const) if (typeof r[k] === 'string' && (r[k] as string).trim()) out[k] = (r[k] as string).trim().slice(0, 80);
  if (typeof r.titleWeight === 'number' && r.titleWeight >= 100 && r.titleWeight <= 900) out.titleWeight = Math.round(r.titleWeight / 100) * 100;
  if (typeof r.titleItalic === 'boolean') out.titleItalic = r.titleItalic;
  if (typeof r.radius === 'number' && r.radius >= 0 && r.radius <= 120) out.radius = r.radius;
  if (typeof r.shadow === 'number' && r.shadow >= 0 && r.shadow <= 1) out.shadow = r.shadow;
  return out;
}

/** "#rrggbb" + alpha → rgba(). */
export function hexA(hex: string, a: number): string {
  const m = /^#([0-9a-f]{6})$/i.exec(hex);
  if (!m) return hex;
  const n = parseInt(m[1], 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${Math.min(1, Math.max(0, a))})`;
}

/** Relative luminance of "#rrggbb" (0 = black, 1 = white; WCAG). */
export function luminance(hex: string): number {
  const m = /^#([0-9a-f]{6})$/i.exec(hex);
  if (!m) return 0;
  const n = parseInt(m[1], 16);
  const lin = (c: number) => {
    const x = c / 255;
    return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * lin((n >> 16) & 255) + 0.7152 * lin((n >> 8) & 255) + 0.0722 * lin(n & 255);
}

/** WCAG contrast ratio of two colours (1..21). */
export function contrast(a: string, b: string): number {
  const x = luminance(a);
  const y = luminance(b);
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

/** Mix two "#rrggbb" colours (k = 0 → a, 1 → b). */
export function mixHex(a: string, b: string, k: number): string {
  const pa = /^#([0-9a-f]{6})$/i.exec(a);
  const pb = /^#([0-9a-f]{6})$/i.exec(b);
  if (!pa || !pb) return a;
  const na = parseInt(pa[1], 16);
  const nb = parseInt(pb[1], 16);
  const ch = (sh: number) => Math.round(((na >> sh) & 255) * (1 - k) + ((nb >> sh) & 255) * k);
  return `#${((ch(16) << 16) | (ch(8) << 8) | ch(0)).toString(16).padStart(6, '0').toUpperCase()}`;
}

/**
 * 2.4 C: theme variables of a graphic shown over a light full-screen
 * background (a cream "Nền toàn màn hình"): the text colour meant for the
 * video (--th-text) becomes the kit's dark card text, and a pale second accent
 * is darkened until it reads. Empty when the background is dark.
 */
export function onBackgroundVars(theme: Theme, bg: string): Record<string, string> {
  if (luminance(bg) < 0.45) return {};
  const out: Record<string, string> = {};
  const text = contrast(theme.cardText, bg) >= 4.5 ? theme.cardText : '#1F1A17';
  if (contrast(theme.text, bg) < 3) out['--th-text'] = text;
  let a2 = theme.accent2;
  for (let i = 0; i < 6 && contrast(a2, bg) < 2.6; i++) a2 = mixHex(a2, '#000000', 0.18);
  if (a2 !== theme.accent2) out['--th-accent2'] = a2;
  return out;
}

/** CSS font-family list for a family (then the app font, then sans-serif). */
export function cssFamily(f: string): string {
  const clean = f.replace(/["\\;{}<>]/g, '').trim();
  return clean ? `"${clean}", "Be Vietnam Pro", sans-serif` : '"Be Vietnam Pro", sans-serif';
}

/** CSS variables of a theme (set on the stage by the runtime). */
export function themeVars(t: Theme): Record<string, string> {
  return {
    '--th-primary': t.primary,
    '--th-accent': t.accent,
    '--th-accent2': t.accent2,
    '--th-text': t.text,
    '--th-card': t.card,
    '--th-card-text': t.cardText,
    '--th-muted': t.muted,
    '--th-bg': t.bg,
    '--th-bg2': t.bg2,
    '--th-title-font': cssFamily(t.titleFont),
    '--th-body-font': cssFamily(t.bodyFont),
    '--th-title-weight': String(t.titleWeight),
    '--th-title-style': t.titleItalic ? 'italic' : 'normal',
    '--th-radius': `${t.radius}px`,
    '--th-shadow': t.shadow > 0 ? `0 ${Math.round(8 + 24 * t.shadow)}px ${Math.round(24 + 60 * t.shadow)}px ${hexA('#000000', 0.15 + 0.5 * t.shadow)}` : 'none',
    '--th-accent-soft': hexA(t.accent, 0.18),
    '--th-card-line': hexA(t.cardText, 0.12),
  };
}
