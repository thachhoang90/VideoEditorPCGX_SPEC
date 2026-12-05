// 2.4 B — types shared by the app and the HTML graphics runtime: the template
// format (schema.json / meta.json) and the scene sent to the runtime.
import type { GraphicParamValue, SfxKind, SubtitlePreset } from '../core/types';

export type ParamType = 'text' | 'richtext' | 'number' | 'color' | 'select' | 'bool' | 'font' | 'list';

/** One parameter of a template (schema.json "params"). */
export interface ParamSpec {
  key: string;
  label: string;
  type: ParamType;
  default: GraphicParamValue;
  /** Number limits / step and unit shown next to the field. */
  min?: number;
  max?: number;
  step?: number;
  unit?: string;
  options?: Array<{ value: string; label: string }>;
  /** Section of the properties form. */
  group?: string;
  help?: string;
  /** Show the field only when another parameter has one of these values. */
  showIf?: { key: string; in?: GraphicParamValue[]; not?: GraphicParamValue[] };
  /**
   * 2.4 C: colour / font / number that follows the style kit. Default "" (or
   * -1 for a number) = take the theme value; the user can override it.
   */
  theme?: ThemeKey;
  /** 2.4 C, "list": field names of one line ("Tiêu đề | Mô tả | biểu tượng"). */
  fields?: string[];
}

/** 2.4 C: values of a style kit the templates read (CSS variables --th-*). */
export interface Theme {
  /** Main colour (titles, strong shapes). */
  primary: string;
  /** Accent (highlight box, key words, icons). */
  accent: string;
  /** Second accent (charts, sparkles). */
  accent2: string;
  /** Text on the video / on the background. */
  text: string;
  /** Card background and text on it. */
  card: string;
  cardText: string;
  /** Secondary text on a card. */
  muted: string;
  /** Full-screen background (gradient from → to). */
  bg: string;
  bg2: string;
  titleFont: string;
  bodyFont: string;
  /** Title weight (400–900) and italic. */
  titleWeight: number;
  titleItalic: boolean;
  /** Corner radius of cards (px at the 1080 px stage). */
  radius: number;
  /** Card shadow strength 0..1. */
  shadow: number;
}
export type ThemeKey = keyof Theme;

export interface TemplateSchema {
  version: 1;
  /**
   * 2.4 C: shared parameter groups added after the template's own params:
   * "position" (x, y, width, rotate), "motion" (in / emph / out),
   * "theme" (accent, card, text colours and fonts that follow the style kit).
   */
  use?: Array<'position' | 'motion' | 'theme' | 'backdrop'>;
  params: ParamSpec[];
}

/** A preset of a template: a name and the parameters it changes. */
export interface TemplatePreset {
  id: string;
  name: string;
  params: Record<string, GraphicParamValue>;
  duration?: number;
}

/** CSS custom property a template animates (registered before animating). */
export interface TemplateProperty {
  name: string;
  syntax: string;
  inherits: boolean;
  initial: string;
}

export interface TemplateMeta {
  id: string;
  name: string;
  group: string;
  description: string;
  /** Seconds. */
  defaultDuration: number;
  /** 2.4 D: suggested sound effects (a generated kind, see src/core/sfx.ts): for the entrance, or { in, out }. */
  sfx?: SfxKind | { in?: SfxKind; out?: SfxKind };
  license: string;
  source: string;
  presets?: TemplatePreset[];
  properties?: TemplateProperty[];
  /** 2.4 C: search words (Vietnamese without marks are matched too). */
  tags?: string[];
  /** 2.4 C: time (s) of the library thumbnail; default 60 % of the duration. */
  thumbAt?: number;
  /** Library thumbnail shows the whole frame over a stand-in video (templates that frame the video). */
  thumbFrame?: boolean;
  /** 2.4 C: canvas layout the graphic turns on while it shows (see src/media/layout.ts). */
  layout?: LayoutKind;
}

/** 2.4 C: layouts drawn on the video canvas (preview = export). */
export type LayoutKind = 'blur' | 'split' | 'fullscreen' | 'punch';

export interface TemplateDef {
  id: string;
  html: string;
  schema: TemplateSchema;
  meta: TemplateMeta;
}

// ---------------- scene (app → runtime) ----------------

/** Design width of the graphics stage (px); the stage is scaled to the output. */
export const STAGE_W = 1080;

export interface SceneFont {
  family: string;
  /** "400", "700" or a range "100 900" (variable font). */
  weight: string;
  style: 'normal' | 'italic';
  unicodeRange?: string;
  /** File bytes (preview, postMessage) or base64 (export window). */
  data: ArrayBuffer | string;
}

export interface SceneTemplate {
  id: string;
  html: string;
  properties?: TemplateProperty[];
}

interface SceneItemBase {
  id: string;
  /** Timeline time (s). */
  start: number;
  duration: number;
  /** Draw order (higher on top). */
  z: number;
}

/** A graphic from the "Đồ họa" lane (params resolved with the defaults). */
export interface SceneTplItem extends SceneItemBase {
  kind: 'tpl';
  templateId: string;
  params: Record<string, GraphicParamValue>;
  /** 2.4 C: CSS variables of the item (--p-<key> per parameter, theme overrides --th-*). */
  vars?: Record<string, string>;
  /** 2.4 C: data-p-<key> attributes of the item (select / bool parameters). */
  attrs?: Record<string, string>;
}

export interface SubWord {
  text: string;
  /** Seconds from the start of the cue. */
  start: number;
  end: number;
  emph: boolean;
  /** Line break before this word (from the cue text). */
  br: boolean;
}

export interface SubStyle {
  /** px at the stage size. */
  size: number;
  /** Vertical centre 0..1. */
  posY: number;
  /** 2.4 E (việc 0): horizontal centre 0..1 (missing = 0,5). */
  posX?: number;
  color: string;
  accent: string;
  font: string;
  emphFont: string;
  uppercase: boolean;
  outline: boolean;
  outlineColor: string;
}

/** A subtitle cue drawn by an HTML preset. */
export interface SceneSubItem extends SceneItemBase {
  kind: 'sub';
  preset: Exclude<SubtitlePreset, 'classic'>;
  words: SubWord[];
  style: SubStyle;
}

export type SceneItem = SceneTplItem | SceneSubItem;

export interface Scene {
  /** Stage size in design px: width STAGE_W, height from the output aspect. */
  width: number;
  height: number;
  /** 2.4 C: style kit values (CSS variables --th-* on the stage). */
  theme?: Theme;
  templates: SceneTemplate[];
  items: SceneItem[];
}

/** Messages to the runtime (preview iframe). */
export type RuntimeIn =
  | { type: 'scene'; scene: Scene }
  | { type: 'fonts'; fonts: SceneFont[] }
  | { type: 'view'; width: number; height: number }
  | { type: 'seek'; t: number }
  /** 2.4 C: box of an item at time t (0..1 of the frame), for "tránh mặt". */
  | { type: 'bounds'; req: number; id: string; t: number };

/** Messages from the runtime. */
export type RuntimeOut =
  | { type: 'ready' }
  | { type: 'error'; message: string }
  | { type: 'seeked'; t: number; active: number }
  | { type: 'bounds'; req: number; box: NormBox | null };

/** A box in 0..1 of the frame (left, top, width, height). */
export interface NormBox {
  x: number;
  y: number;
  w: number;
  h: number;
}
