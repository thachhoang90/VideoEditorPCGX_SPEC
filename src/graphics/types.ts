// 2.4 B — types shared by the app and the HTML graphics runtime: the template
// format (schema.json / meta.json) and the scene sent to the runtime.
import type { GraphicParamValue, SubtitlePreset } from '../core/types';

export type ParamType = 'text' | 'richtext' | 'number' | 'color' | 'select' | 'bool' | 'font';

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
}

export interface TemplateSchema {
  version: 1;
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
  /** Suggested sound effect (stage C). */
  sfx?: string;
  license: string;
  source: string;
  presets?: TemplatePreset[];
  properties?: TemplateProperty[];
}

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
  templates: SceneTemplate[];
  items: SceneItem[];
}

/** Messages to the runtime (preview iframe). */
export type RuntimeIn =
  | { type: 'scene'; scene: Scene }
  | { type: 'fonts'; fonts: SceneFont[] }
  | { type: 'view'; width: number; height: number }
  | { type: 'seek'; t: number };

/** Messages from the runtime. */
export type RuntimeOut = { type: 'ready' } | { type: 'error'; message: string } | { type: 'seeked'; t: number; active: number };
