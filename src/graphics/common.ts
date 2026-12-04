// 2.4 C — parameter groups shared by the templates (schema.json "use"):
// position, motion (in / emphasis / out), theme overrides, background of the
// video while the graphic shows (blur + darken). A template's own parameter
// with the same key wins (it can change a default or a label).
import type { ParamSpec, TemplateSchema } from './types';

const IN_OPTIONS = [
  { value: 'none', label: 'Không' },
  { value: 'fade', label: 'Hiện dần' },
  { value: 'blur', label: 'Mờ → nét' },
  { value: 'slideUp', label: 'Trượt lên' },
  { value: 'slideDown', label: 'Trượt xuống' },
  { value: 'slideLeft', label: 'Trượt sang trái' },
  { value: 'slideRight', label: 'Trượt sang phải' },
  { value: 'pop', label: 'Bật (pop)' },
  { value: 'zoom', label: 'Thu nhỏ vào' },
  { value: 'wipe', label: 'Lau ngang' },
];
const OUT_OPTIONS = [
  { value: 'none', label: 'Không' },
  { value: 'fade', label: 'Mờ dần' },
  { value: 'blur', label: 'Nét → mờ' },
  { value: 'slideUp', label: 'Trượt lên' },
  { value: 'slideDown', label: 'Trượt xuống' },
  { value: 'slideLeft', label: 'Trượt sang trái' },
  { value: 'slideRight', label: 'Trượt sang phải' },
  { value: 'pop', label: 'Thu nhỏ (pop)' },
  { value: 'zoom', label: 'Phóng to ra' },
  { value: 'wipe', label: 'Lau ngang' },
];

export const COMMON_GROUPS: Record<'position' | 'motion' | 'theme' | 'backdrop', ParamSpec[]> = {
  position: [
    { key: 'x', label: 'Ngang', type: 'number', default: 50, group: 'Vị trí', min: -20, max: 120, step: 0.5, unit: '%' },
    { key: 'y', label: 'Dọc', type: 'number', default: 50, group: 'Vị trí', min: -20, max: 120, step: 0.5, unit: '%' },
    { key: 'width', label: 'Bề rộng', type: 'number', default: 86, group: 'Vị trí', min: 10, max: 100, step: 1, unit: '%' },
    { key: 'scale', label: 'Cỡ', type: 'number', default: 1, group: 'Vị trí', min: 0.3, max: 3, step: 0.05, unit: '×' },
    { key: 'rotate', label: 'Xoay', type: 'number', default: 0, group: 'Vị trí', min: -45, max: 45, step: 0.5, unit: '°' },
  ],
  motion: [
    { key: 'in', label: 'Vào', type: 'select', default: 'fade', group: 'Vào / nhấn / ra', options: IN_OPTIONS },
    { key: 'inDur', label: 'Thời gian vào', type: 'number', default: 0.3, group: 'Vào / nhấn / ra', min: 0.05, max: 3, step: 0.05, unit: 's', showIf: { key: 'in', not: ['none'] } },
    {
      key: 'emph',
      label: 'Nhấn',
      type: 'select',
      default: 'none',
      group: 'Vào / nhấn / ra',
      options: [
        { value: 'none', label: 'Không' },
        { value: 'pulse', label: 'Phập phồng' },
        { value: 'shake', label: 'Rung' },
        { value: 'glow', label: 'Phát sáng' },
        { value: 'bounce', label: 'Nảy' },
        { value: 'wiggle', label: 'Lắc' },
      ],
    },
    { key: 'emphAt', label: 'Nhấn lúc', type: 'number', default: 1, group: 'Vào / nhấn / ra', min: 0, max: 60, step: 0.1, unit: 's', showIf: { key: 'emph', not: ['none'] } },
    { key: 'emphDur', label: 'Thời gian nhấn', type: 'number', default: 0.6, group: 'Vào / nhấn / ra', min: 0.1, max: 3, step: 0.05, unit: 's', showIf: { key: 'emph', not: ['none'] } },
    { key: 'out', label: 'Ra', type: 'select', default: 'fade', group: 'Vào / nhấn / ra', options: OUT_OPTIONS },
    { key: 'outDur', label: 'Thời gian ra', type: 'number', default: 0.3, group: 'Vào / nhấn / ra', min: 0.05, max: 3, step: 0.05, unit: 's', showIf: { key: 'out', not: ['none'] } },
  ],
  theme: [
    { key: 'thAccent', label: 'Màu nhấn', type: 'color', default: '', theme: 'accent', group: 'Màu & font (theo bộ phong cách)' },
    { key: 'thPrimary', label: 'Màu chính', type: 'color', default: '', theme: 'primary', group: 'Màu & font (theo bộ phong cách)' },
    { key: 'thCard', label: 'Nền thẻ', type: 'color', default: '', theme: 'card', group: 'Màu & font (theo bộ phong cách)' },
    { key: 'thCardText', label: 'Chữ trên thẻ', type: 'color', default: '', theme: 'cardText', group: 'Màu & font (theo bộ phong cách)' },
    { key: 'thText', label: 'Chữ trên video / nền', type: 'color', default: '', theme: 'text', group: 'Màu & font (theo bộ phong cách)' },
    { key: 'thTitleFont', label: 'Font tiêu đề', type: 'font', default: '', theme: 'titleFont', group: 'Màu & font (theo bộ phong cách)' },
    { key: 'thBodyFont', label: 'Font chữ', type: 'font', default: '', theme: 'bodyFont', group: 'Màu & font (theo bộ phong cách)' },
  ],
  backdrop: [
    { key: 'bgBlur', label: 'Làm mờ video nền', type: 'number', default: 0, group: 'Video nền khi hiện', min: 0, max: 40, step: 1, unit: 'px', help: '0 = không làm mờ. Áp dụng cho video chính (xem trước và file xuất giống nhau).' },
    { key: 'bgDim', label: 'Làm tối video nền', type: 'number', default: 0, group: 'Video nền khi hiện', min: 0, max: 0.9, step: 0.05 },
  ],
};

/** Theme key → CSS variable the override sets on the item. */
export const THEME_VAR: Record<string, string> = {
  accent: '--th-accent',
  primary: '--th-primary',
  card: '--th-card',
  cardText: '--th-card-text',
  titleFont: '--th-title-font',
  bodyFont: '--th-body-font',
  text: '--th-text',
  accent2: '--th-accent2',
  muted: '--th-muted',
  bg: '--th-bg',
  bg2: '--th-bg2',
};

/** The template's params followed by the shared groups it uses (own keys win). */
export function expandSchema(schema: TemplateSchema): TemplateSchema {
  if (!schema?.use?.length || !Array.isArray(schema.params)) return schema;
  const own = new Set(schema.params.map((p) => p?.key));
  const extra: ParamSpec[] = [];
  for (const g of schema.use) for (const p of COMMON_GROUPS[g] ?? []) if (!own.has(p.key)) extra.push(p);
  // own params that only change a shared one keep their place in the shared group
  return { ...schema, params: [...schema.params, ...extra] };
}
