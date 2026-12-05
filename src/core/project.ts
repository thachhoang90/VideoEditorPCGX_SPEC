// Project defaults and .timeline.json (de)serialisation with validation.
import { DEFAULT_ASPECT, frameRatio, SOURCE_ASPECT_ID } from '../config/aspects';
import type {
  AnalysisCache,
  AudioClip,
  CleanupLog,
  Clip,
  ClipAdjust,
  ClipCrop,
  ClipMotionFx,
  ClipTransition,
  GraphicClip,
  CropKeyframe,
  ImageClip,
  MediaAsset,
  OverlayClip,
  OverlayKeyframe,
  ProjectDoc,
  ProjectFile,
  SfxClip,
  SfxSound,
  AudioSettings,
  SubtitleCue,
  SubtitlePreset,
  SubtitleStyle,
  Track,
  Transcript,
  ReviewDraft,
  UserFontRef,
  SourceAudioFx,
} from './types';
import { PROJECT_SCHEMA_VERSION } from './types';
import { clampSpeed, packTrack, uid } from './timeline';
import { assignImageRows, DEFAULT_SUBTITLE_STYLE, defaultTracks, ensureTracks, MAX_GRAPHIC_ROWS, MAX_IMAGE_ROWS, MAX_SFX_ROWS, resolveRows } from './tracks';
import { clampLen, isSfxKind, MAX_SFX_SEED } from './sfx';
import { normalizeDuck } from './duck';
import { clampPose, DEFAULT_OVERLAY_STYLE, MAX_OVERLAY_ROWS, resolveOverlayRows } from './overlay';
import { normalizeTheme } from '../graphics/theme';
import { parseLearnedStyle } from './styleApply';
import { SUB_POS_MAX, SUB_POS_MIN } from './overlays';

export function newProject(name = 'Dự án mới'): ProjectDoc {
  return {
    version: PROJECT_SCHEMA_VERSION,
    name,
    source: null,
    aspect: { ...DEFAULT_ASPECT },
    tracks: defaultTracks(),
    assets: [],
    exportSettings: { resolution: '1080', quality: 'balanced', burnSubtitles: true },
    short: { targetDuration: 30, topic: '', optionCount: 3, noSpeech: false, allowReorder: false, deepAnalysis: false },
    manualShort: {
      targetDuration: 30,
      segMin: 2,
      segMax: 5,
      mode: 'even',
      keepOrder: true,
      skipHead: 0,
      skipTail: 0,
      seed: 1,
    },
    aiOptions: [],
  };
}

/**
 * 2.4 E: with the "Gốc" aspect the output ratio follows the loaded video
 * (16:9 placeholder until there is one). Call wherever the source changes.
 */
export function withSourceAspect(doc: ProjectDoc): ProjectDoc {
  if (doc.aspect.preset !== SOURCE_ASPECT_ID || !doc.source || !(doc.source.width > 0 && doc.source.height > 0)) return doc;
  const r = frameRatio(doc.source.width, doc.source.height);
  if (r.w === doc.aspect.w && r.h === doc.aspect.h) return doc;
  return { ...doc, aspect: { preset: SOURCE_ASPECT_ID, w: r.w, h: r.h } };
}

/**
 * A short is a vertical video: "Chuyển Short" on a landscape video with the
 * "Gốc" ratio switches the frame to 9:16 (other ratios are the user's choice).
 */
export function withShortAspect(doc: ProjectDoc): ProjectDoc {
  if (doc.aspect.preset !== SOURCE_ASPECT_ID || !doc.source || doc.source.height >= doc.source.width) return doc;
  return { ...doc, aspect: { preset: '9:16', w: 9, h: 16 } };
}

export function serializeProject(doc: ProjectDoc, analysis?: AnalysisCache, transcript?: Transcript, review?: ReviewDraft): string {
  const file: ProjectFile = {
    app: 'video-editor-pcgx',
    ...doc,
    version: PROJECT_SCHEMA_VERSION,
    savedAt: new Date().toISOString(),
    analysis,
    transcript,
    review,
  };
  // Guard: API keys must never end up in a project file.
  const json = JSON.stringify(file, null, 1);
  return json;
}

export class ProjectParseError extends Error {}

function num(v: unknown, field: string, fallback?: number): number {
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  if (fallback !== undefined) return fallback;
  throw new ProjectParseError(`Trường "${field}" phải là số`);
}

function str(v: unknown, fallback = ''): string {
  return typeof v === 'string' ? v : fallback;
}

function parseKeyframes(v: unknown): CropKeyframe[] {
  if (!Array.isArray(v)) return [];
  return v
    .filter((k) => k && typeof k === 'object')
    .map((k: any) => ({ t: num(k.t, 'keyframe.t', 0), x: clamp01(num(k.x, 'keyframe.x', 0.5)), y: clamp01(num(k.y, 'keyframe.y', 0.5)) }))
    .sort((a, b) => a.t - b.t);
}

function clamp01(v: number): number {
  return Math.min(1, Math.max(0, v));
}

function parseCrop(v: any): ClipCrop {
  const modes = ['track', 'center', 'manual', 'fit-blur'];
  return {
    mode: modes.includes(v?.mode) ? v.mode : 'track',
    zoom: Math.min(4, Math.max(1, num(v?.zoom, 'crop.zoom', 1))),
    keyframes: parseKeyframes(v?.keyframes),
  };
}

function parseAdjust(v: any): ClipAdjust | undefined {
  if (!v || typeof v !== 'object') return undefined;
  const f = (x: unknown) => Math.min(2, Math.max(0, num(x, 'adjust', 1)));
  const a = { brightness: f(v.brightness), contrast: f(v.contrast), saturation: f(v.saturation) };
  return a.brightness === 1 && a.contrast === 1 && a.saturation === 1 ? undefined : a;
}

function optStr(v: unknown): string | undefined {
  return typeof v === 'string' && v ? v : undefined;
}

function parseClip(v: any, i: number, duration: number | undefined): Clip {
  if (!v || typeof v !== 'object') throw new ProjectParseError(`Đoạn thứ ${i + 1} không hợp lệ`);
  const image = v.kind === 'image' && typeof v.assetId === 'string';
  let s = num(v.sourceStart, `clips[${i}].sourceStart`);
  let e = num(v.sourceEnd, `clips[${i}].sourceEnd`);
  if (!image && duration !== undefined && duration > 0) {
    s = Math.max(0, Math.min(s, duration));
    e = Math.max(0, Math.min(e, duration));
  }
  if (e - s < 0.05) throw new ProjectParseError(`Đoạn thứ ${i + 1}: sourceEnd phải lớn hơn sourceStart`);
  const origins = ['user', 'ai', 'auto'];
  const clip: Clip = {
    id: str(v.id) || uid(),
    sourceStart: s,
    sourceEnd: e,
    start: Math.max(0, num(v.start, 'start', 0)),
    volume: Math.min(2, Math.max(0, num(v.volume, 'volume', 1))),
    speed: image ? 1 : clampSpeed(num(v.speed, 'speed', 1)),
    crop: parseCrop(v.crop),
    origin: origins.includes(v.origin) ? v.origin : 'user',
    reason: typeof v.reason === 'string' ? v.reason : undefined,
  };
  if (image) {
    clip.kind = 'image';
    clip.assetId = v.assetId;
  }
  const off = num(v.audioOffset, 'audioOffset', 0);
  if (!image && off) clip.audioOffset = off;
  if (v.flipH === true) clip.flipH = true;
  const adj = parseAdjust(v.adjust);
  if (adj) clip.adjust = adj;
  const g = optStr(v.groupId);
  if (g) clip.groupId = g;
  const tr = parseTransition(v.transitionIn);
  if (tr) clip.transitionIn = tr;
  const fx = parseFx(v.fx);
  if (fx) clip.fx = fx;
  return clip;
}

const TRANSITIONS = ['morph', 'dissolve', 'fade', 'flash', 'blur', 'zoom', 'whip'];

function parseTransition(v: any): ClipTransition | undefined {
  if (!v || typeof v !== 'object' || !TRANSITIONS.includes(v.kind)) return undefined;
  const t: ClipTransition = { kind: v.kind, dur: Math.min(2, Math.max(0.05, num(v.dur, 'transitionIn.dur', 0.3))) };
  if (v.auto === 'cut' || v.auto === 'style' || v.auto === 'kit') t.auto = v.auto;
  return t;
}

function parseFx(v: any): ClipMotionFx | undefined {
  if (!v || typeof v !== 'object') return undefined;
  const z = (x: unknown) => Math.min(2, Math.max(1, num(x, 'fx.zoom', 1)));
  const fx: ClipMotionFx = { zoomFrom: z(v.zoomFrom), zoomTo: z(v.zoomTo) };
  const shake = Math.min(5, Math.max(0, num(v.shake, 'fx.shake', 0)));
  if (shake) fx.shake = shake;
  if (v.auto === 'cut' || v.auto === 'style') fx.auto = v.auto;
  return fx.zoomFrom === 1 && fx.zoomTo === 1 && !fx.shake ? undefined : fx;
}

/** Parse and validate a .timeline.json text. Missing optional fields get defaults. */
export function parseProject(text: string): ProjectFile {
  let raw: any;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new ProjectParseError('File dự án không phải JSON hợp lệ');
  }
  if (!raw || typeof raw !== 'object') throw new ProjectParseError('File dự án rỗng hoặc sai định dạng');
  const version = num(raw.version, 'version', 1);
  if (version > PROJECT_SCHEMA_VERSION) {
    throw new ProjectParseError(`File dự án dùng schema phiên bản ${version}, mới hơn bản app hỗ trợ (${PROJECT_SCHEMA_VERSION}). Hãy cập nhật app.`);
  }
  const migrated = migrate(raw, version);
  const base = newProject(str(migrated.name, 'Dự án'));
  const duration: number | undefined = migrated.source?.duration;

  const tracksIn: any[] = Array.isArray(migrated.tracks) ? migrated.tracks : [];
  let tracks: Track[];
  if (tracksIn.length === 0) {
    tracks = base.tracks;
  } else {
    tracks = [];
    tracksIn.forEach((t: any, ti: number) => {
      const id = str(t?.id) || `t${ti + 1}`;
      const list: any[] = Array.isArray(t?.clips) ? t.clips : [];
      const name = str(t?.name);
      switch (t?.kind) {
        case 'video':
          // ≤ 2.2.5 always packed the track ("magnetic: true"): its clips are back to
          // back anyway, so open it with "Hút dính" off like every new project.
          tracks.push({ id, ...locked(t), kind: 'video', name: name || 'Video chính', magnetic: version >= 3 ? t.magnetic === true : false, muted: !!t.muted, clips: list.map((c, ci) => parseClip(c, ci, duration)) });
          break;
        case 'audio':
          tracks.push({ id, ...locked(t), kind: 'audio', name: name || 'Âm thanh gốc', linkedTrackId: typeof t.linkedTrackId === 'string' ? t.linkedTrackId : 'v1', muted: !!t.muted, clips: [] });
          break;
        case 'music':
          tracks.push({ id, ...locked(t), kind: 'music', name: name || 'Âm thanh thêm', muted: !!t.muted, clips: list.map(parseAudioClip).filter((c): c is AudioClip => !!c) });
          break;
        case 'sfx': {
          // 2.4 D: overlapping sounds of one row are moved to free rows (below)
          const clips = list.map(parseSfxClip).filter((c): c is SfxClip => !!c);
          tracks.push({ id, ...locked(t), kind: 'sfx', name: name || 'Tiếng hiệu ứng', muted: !!t.muted, clips: clips.sort((a, b) => a.start - b.start) });
          break;
        }
        case 'image': {
          let clips = list.map(parseImageClip).filter((c): c is ImageClip => !!c);
          // Files from ≤ 1.2.3 have no rows: stack overlapping images automatically.
          if (list.some((c) => c && typeof c === 'object' && typeof c.row !== 'number')) clips = assignImageRows(clips);
          tracks.push({ id, ...locked(t), kind: 'image', name: name || 'Ảnh', hidden: !!t.hidden, clips });
          break;
        }
        case 'overlay': {
          // 2.4: overlapping overlays of one row are moved to free rows
          let clips = list.map(parseOverlayClip).filter((c): c is OverlayClip => !!c);
          clips = resolveOverlayRows(clips, clips.map((c) => c.id));
          tracks.push({ id, ...locked(t), kind: 'overlay', name: name || 'Video phủ', muted: !!t.muted, hidden: !!t.hidden, clips: clips.sort((a, b) => a.start - b.start) });
          break;
        }
        case 'graphic': {
          // 2.4 B: overlapping graphics of one row are moved to free rows (below)
          const clips = list.map(parseGraphicClip).filter((c): c is GraphicClip => !!c);
          tracks.push({ id, ...locked(t), kind: 'graphic', name: name || 'Đồ họa', hidden: !!t.hidden, clips: clips.sort((a, b) => a.start - b.start) });
          break;
        }
        case 'subtitle':
          tracks.push({
            id,
            ...locked(t),
            kind: 'subtitle',
            name: name || 'Phụ đề',
            hidden: !!t.hidden,
            clips: list.map(parseCue).filter((c): c is SubtitleCue => !!c).sort((a, b) => a.start - b.start),
            style: parseSubtitleStyle(t.style),
          });
          break;
        default:
          // unknown / legacy kinds ("text") are ignored
          break;
      }
    });
    if (!tracks.some((t) => t.kind === 'video')) {
      throw new ProjectParseError('File dự án thiếu track video');
    }
  }
  tracks = ensureTracks(tracks).map(packTrack);
  const graphics = tracks.find((t) => t.kind === 'graphic');
  if (graphics?.clips.length) {
    const tmp = resolveRows({ ...base, tracks }, 'graphic', graphics.clips.map((c) => c.id));
    tracks = tmp.tracks;
  }
  const sounds = tracks.find((t) => t.kind === 'sfx');
  if (sounds?.clips.length) tracks = resolveRows({ ...base, tracks }, 'sfx', sounds.clips.map((c) => c.id)).tracks;
  const assets: MediaAsset[] = (Array.isArray(migrated.assets) ? migrated.assets : []).map(parseAsset).filter((a: MediaAsset | null): a is MediaAsset => !!a);

  const src = migrated.source;
  const file: ProjectFile = {
    ...base,
    app: 'video-editor-pcgx',
    savedAt: str(migrated.savedAt, new Date().toISOString()),
    version: PROJECT_SCHEMA_VERSION,
    name: str(migrated.name, base.name),
    source: src
      ? {
          name: str(src.name),
          size: num(src.size, 'source.size', 0),
          duration: num(src.duration, 'source.duration', 0),
          hash1mb: str(src.hash1mb),
          width: num(src.width, 'source.width', 0),
          height: num(src.height, 'source.height', 0),
          fps: num(src.fps, 'source.fps', 30),
          videoCodec: typeof src.videoCodec === 'string' ? src.videoCodec : null,
          audioCodec: typeof src.audioCodec === 'string' ? src.audioCodec : null,
          hasAudio: src.hasAudio !== false,
          path: typeof src.path === 'string' ? src.path : undefined,
          proxyPath: typeof src.proxyPath === 'string' && src.proxyPath ? src.proxyPath : undefined,
          lastModified: typeof src.lastModified === 'number' ? src.lastModified : undefined,
          ...parseAudioFx(src.audioFx),
        }
      : null,
    // ≤ v8 files without "aspect" meant 9:16 (the default then); v9 defaults to the video's own ratio
    aspect: {
      preset: str(migrated.aspect?.preset, version < 9 ? '9:16' : base.aspect.preset),
      w: Math.max(0.1, num(migrated.aspect?.w, 'aspect.w', version < 9 && !migrated.aspect ? 9 : base.aspect.w)),
      h: Math.max(0.1, num(migrated.aspect?.h, 'aspect.h', version < 9 && !migrated.aspect ? 16 : base.aspect.h)),
    },
    tracks,
    assets,
    exportSettings: {
      resolution: ['720', '1080', 'source'].includes(migrated.exportSettings?.resolution)
        ? migrated.exportSettings.resolution
        : base.exportSettings.resolution,
      quality: ['light', 'balanced', 'high'].includes(migrated.exportSettings?.quality)
        ? migrated.exportSettings.quality
        : base.exportSettings.quality,
      burnSubtitles: migrated.exportSettings?.burnSubtitles !== false,
      ...(migrated.exportSettings?.loudnorm === true ? { loudnorm: true } : {}),
      ...(migrated.exportSettings?.fps === 'source' ? { fps: 'source' as const } : {}),
      ...(migrated.exportSettings?.denoise === true ? { denoise: true } : {}),
    },
    short: { ...base.short, ...(typeof migrated.short === 'object' ? migrated.short : {}) },
    manualShort: { ...base.manualShort, ...(typeof migrated.manualShort === 'object' ? migrated.manualShort : {}) },
    aiOptions: Array.isArray(migrated.aiOptions) ? migrated.aiOptions : [],
    activeAiOptionId: typeof migrated.activeAiOptionId === 'string' ? migrated.activeAiOptionId : undefined,
    cleanupLog: parseCleanupLog(migrated.cleanupLog),
    analysis: migrated.analysis && typeof migrated.analysis === 'object' ? migrated.analysis : undefined,
    transcript: migrated.transcript && Array.isArray(migrated.transcript.words) ? migrated.transcript : undefined,
  };
  const review = parseReviewDraft(migrated.review);
  if (review) file.review = review;
  const fonts = parseFonts(migrated.fonts);
  if (fonts.length) file.fonts = fonts;
  if (migrated.theme && typeof migrated.theme === 'object') file.theme = normalizeTheme(migrated.theme);
  if (typeof migrated.styleKit === 'string' && /^[a-z0-9-]{1,40}$/.test(migrated.styleKit)) file.styleKit = migrated.styleKit;
  const audio = parseAudioSettings(migrated.audio);
  if (audio) file.audio = audio;
  const learned = parseLearnedStyle(migrated.learnedStyle);
  if (learned) file.learnedStyle = learned;
  return withSourceAspect(file) as ProjectFile;
}

/** 2.4 E (v9): sound of the source processed in the tab Âm thanh (desktop). */
function parseAudioFx(v: any): { audioFx?: SourceAudioFx } {
  if (!v || typeof v !== 'object' || typeof v.path !== 'string' || !v.path || (v.loudnorm !== true && v.denoise !== true)) return {};
  const lufs = (x: unknown) => (typeof x === 'number' && Number.isFinite(x) && x > -90 && x < 10 ? x : undefined);
  return { audioFx: { loudnorm: v.loudnorm === true, denoise: v.denoise === true, path: v.path, ...(lufs(v.before) !== undefined ? { before: lufs(v.before) } : {}), ...(lufs(v.after) !== undefined ? { after: lufs(v.after) } : {}) } };
}

/** 2.4 E (v9): a locked lane cannot be selected, dragged, trimmed or dropped on. */
function locked(t: any): { locked?: true } {
  return t?.locked === true ? { locked: true } : {};
}

/**
 * Upgrade older schema versions. v1 → v2: clips gain `speed` (default 1, filled
 * by parseClip), new tracks (music, image, subtitle) and `assets` are added
 * empty by ensureTracks / parseProject. v2 → v3 (2.3.6): the main track may
 * have gaps and image clips; clips may carry audioOffset, flipH, adjust,
 * groupId (all optional, nothing to convert). v3 → v4 (2.3.8): clips may carry
 * transitionIn and fx, the subtitle style boxColor / uppercase / wordsPerLine…,
 * the clean-up log topic / sections / smooth and the reasons offscript /
 * manual (all optional). v4 → v5 (2.4): video assets, the "overlay" track
 * ("Video phủ") and source.proxyPath (all new, nothing to convert; older
 * files get an empty overlay track from ensureTracks). v5 → v6 (2.4 B): the
 * "graphic" track ("Đồ họa"), cue.emph, the subtitle style preset / accent /
 * font / emphFont and the project's imported fonts (all new, nothing to
 * convert; older files get an empty graphic track and the "classic" preset).
 * v6 → v7 (2.4 C): the project's theme and style kit (optional; older files
 * keep the stage B look, DEFAULT_THEME), graphic params linked to the theme
 * (empty = theme value) and the shared parameter groups (nothing to convert).
 * v7 → v8 (2.4 D): the "sfx" track ("Tiếng hiệu ứng"), audio clip duck /
 * voice and the project's sound settings (all new; older files get an empty
 * sfx track, no ducking, and the 16 ms crossfade at cuts).
 */
function migrate(raw: any, version: number): any {
  if (version < 2) return { ...raw, assets: raw.assets ?? [] };
  return raw;
}

function parseAudioClip(v: any): AudioClip | null {
  if (!v || typeof v !== 'object' || typeof v.assetId !== 'string') return null;
  const s = num(v.sourceStart, 'sourceStart', 0);
  const e = num(v.sourceEnd, 'sourceEnd', 0);
  if (e - s < 0.05) return null;
  return {
    id: str(v.id) || uid('m'),
    assetId: v.assetId,
    sourceStart: Math.max(0, s),
    sourceEnd: e,
    start: Math.max(0, num(v.start, 'start', 0)),
    volume: Math.min(2, Math.max(0, num(v.volume, 'volume', 1))),
    speed: clampSpeed(num(v.speed, 'speed', 1)),
    fadeIn: Math.max(0, num(v.fadeIn, 'fadeIn', 0)),
    fadeOut: Math.max(0, num(v.fadeOut, 'fadeOut', 0)),
    ...(optStr(v.groupId) ? { groupId: v.groupId } : {}),
    ...(v.duck === true ? { duck: true } : {}),
    ...(v.voice === true ? { voice: true } : {}),
  };
}

/** 2.4 D: what a sound effect plays (generated or the user's file). */
function parseSfxSound(v: any): SfxSound | null {
  if (!v || typeof v !== 'object') return null;
  if (isSfxKind(v.gen)) {
    return {
      gen: v.gen,
      seed: Math.max(1, Math.min(MAX_SFX_SEED, Math.round(num(v.seed, 'seed', 1)))),
      len: clampLen(v.gen, num(v.len, 'len', NaN)),
      bright: Math.min(1, Math.max(0, num(v.bright, 'bright', 0.5))),
    };
  }
  if (typeof v.user === 'string' && /^[0-9a-f]{64}$/.test(v.user)) {
    return { user: v.user, name: str(v.name, 'Tiếng').slice(0, 200), duration: Math.min(600, Math.max(0.01, num(v.duration, 'duration', 1))) };
  }
  return null;
}

function parseSfxClip(v: any): SfxClip | null {
  if (!v || typeof v !== 'object') return null;
  const sound = parseSfxSound(v.sound);
  if (!sound) return null;
  const len = 'gen' in sound ? sound.len : sound.duration;
  const offset = Math.min(Math.max(0, len - 0.02), Math.max(0, num(v.offset, 'offset', 0)));
  const clip: SfxClip = {
    id: str(v.id) || uid('x'),
    start: Math.max(0, num(v.start, 'start', 0)),
    duration: Math.min(len - offset, Math.max(0.02, num(v.duration, 'duration', len))),
    offset,
    row: Math.min(MAX_SFX_ROWS - 1, Math.max(0, Math.round(num(v.row, 'row', 0)))),
    volume: Math.min(2, Math.max(0, num(v.volume, 'volume', 0.8))),
    sound,
  };
  if (optStr(v.graphicId)) {
    clip.graphicId = v.graphicId;
    clip.at = v.at === 'out' ? 'out' : 'in';
  }
  if (optStr(v.groupId)) clip.groupId = v.groupId;
  return clip;
}

/** 2.4 D: sound settings (ducking, crossfade at cuts, automatic sound effects). */
function parseAudioSettings(v: any): AudioSettings | undefined {
  if (!v || typeof v !== 'object') return undefined;
  const out: AudioSettings = {};
  if (v.duck && typeof v.duck === 'object') out.duck = normalizeDuck(v.duck);
  if (typeof v.xfadeMs === 'number' && Number.isFinite(v.xfadeMs)) out.xfadeMs = Math.min(40, Math.max(0, Math.round(v.xfadeMs)));
  if (v.autoSfx === true) out.autoSfx = true;
  if (typeof v.sfxSet === 'string' && /^[a-z0-9-]{1,40}$/.test(v.sfxSet)) out.sfxSet = v.sfxSet;
  return Object.keys(out).length ? out : undefined;
}

function parseImageClip(v: any): ImageClip | null {
  if (!v || typeof v !== 'object' || typeof v.assetId !== 'string') return null;
  return {
    id: str(v.id) || uid('i'),
    assetId: v.assetId,
    start: Math.max(0, num(v.start, 'start', 0)),
    duration: Math.max(0.1, num(v.duration, 'duration', 3)),
    x: clamp01(num(v.x, 'x', 0.5)),
    y: clamp01(num(v.y, 'y', 0.5)),
    w: Math.min(3, Math.max(0.02, num(v.w, 'w', 0.4))),
    opacity: clamp01(num(v.opacity, 'opacity', 1)),
    row: Math.min(MAX_IMAGE_ROWS - 1, Math.max(0, Math.round(num(v.row, 'row', 0)))),
    ...(optStr(v.groupId) ? { groupId: v.groupId } : {}),
  };
}

function parseCue(v: any): SubtitleCue | null {
  if (!v || typeof v !== 'object') return null;
  const start = num(v.start, 'start', NaN);
  const end = num(v.end, 'end', NaN);
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) return null;
  const emph = Array.isArray(v.emph) ? Array.from(new Set(v.emph.filter((i: unknown) => Number.isInteger(i) && (i as number) >= 0 && (i as number) < 500) as number[])).sort((a, b) => a - b) : [];
  return { id: str(v.id) || uid('s'), start: Math.max(0, start), end, text: str(v.text), ...(emph.length ? { emph } : {}), ...(optStr(v.groupId) ? { groupId: v.groupId } : {}) };
}

const PRESETS: SubtitlePreset[] = ['classic', 'highlight', 'serif', 'karaoke', 'follow'];
const HEX = /^#[0-9a-f]{6}$/i;

function parseSubtitleStyle(v: any): SubtitleStyle {
  const st: SubtitleStyle = { ...DEFAULT_SUBTITLE_STYLE, ...(v && typeof v === 'object' ? v : {}) };
  if (!PRESETS.includes(st.preset as SubtitlePreset)) delete st.preset;
  if (st.accent !== undefined && !(typeof st.accent === 'string' && HEX.test(st.accent))) delete st.accent;
  for (const k of ['font', 'emphFont'] as const) if (st[k] !== undefined && !(typeof st[k] === 'string' && st[k]!.trim() && st[k]!.length <= 80)) delete st[k];
  // 2.4 E (việc 0): horizontal position from dragging the subtitle on the preview
  if (st.posX !== undefined) {
    if (typeof st.posX === 'number' && Number.isFinite(st.posX)) st.posX = Math.min(SUB_POS_MAX, Math.max(SUB_POS_MIN, st.posX));
    else delete st.posX;
  }
  return st;
}

const PARAM_KEY = /^[a-zA-Z][a-zA-Z0-9_]{0,39}$/;

/** 2.4 B: a graphic of the "Đồ họa" lane. Unknown templates are kept (shown as missing). */
function parseGraphicClip(v: any): GraphicClip | null {
  if (!v || typeof v !== 'object' || typeof v.templateId !== 'string' || !/^[a-z0-9-]{1,40}$/.test(v.templateId)) return null;
  const params: GraphicClip['params'] = {};
  if (v.params && typeof v.params === 'object') {
    for (const [k, x] of Object.entries(v.params)) {
      if (!PARAM_KEY.test(k)) continue;
      if (typeof x === 'string') params[k] = x.slice(0, 4000);
      else if (typeof x === 'number' && Number.isFinite(x)) params[k] = x;
      else if (typeof x === 'boolean') params[k] = x;
    }
  }
  return {
    id: str(v.id) || uid('g'),
    templateId: v.templateId,
    start: Math.max(0, num(v.start, 'start', 0)),
    duration: Math.min(600, Math.max(0.1, num(v.duration, 'duration', 3))),
    row: Math.min(MAX_GRAPHIC_ROWS - 1, Math.max(0, Math.round(num(v.row, 'row', 0)))),
    params,
    ...(optStr(v.groupId) ? { groupId: v.groupId } : {}),
    ...(v.auto === 'ai' ? { auto: 'ai' as const } : {}),
  };
}

function parseFonts(v: any): UserFontRef[] {
  if (!Array.isArray(v)) return [];
  const out: UserFontRef[] = [];
  for (const f of v) {
    if (!f || typeof f !== 'object' || typeof f.family !== 'string' || !f.family.trim() || typeof f.hash !== 'string' || !/^[0-9a-f]{64}$/.test(f.hash)) continue;
    if (out.some((x) => x.hash === f.hash)) continue;
    out.push({ family: f.family.slice(0, 80), hash: f.hash, name: str(f.name, f.family).slice(0, 200) });
  }
  return out;
}

function parseCleanupLog(v: any): CleanupLog | undefined {
  if (!v || typeof v !== 'object' || !Array.isArray(v.cuts)) return undefined;
  const reasons = ['silence', 'filler', 'repeat', 'retake', 'stumble', 'offscript', 'manual'];
  const log: CleanupLog = {
    at: str(v.at),
    source: str(v.source),
    removed: num(v.removed, 'removed', 0),
    cuts: v.cuts
      .filter((c: any) => c && typeof c === 'object' && reasons.includes(c.reason))
      .map((c: any) => ({ start: num(c.start, 'start', 0), end: num(c.end, 'end', 0), reason: c.reason, text: typeof c.text === 'string' ? c.text : undefined, by: c.by === 'gemini' ? 'gemini' : c.by === 'user' ? 'user' : 'local' })),
  };
  if (typeof v.topic === 'string' && v.topic) log.topic = v.topic;
  if (Array.isArray(v.sections)) {
    log.sections = v.sections
      .filter((x: any) => x && typeof x === 'object' && typeof x.title === 'string')
      .map((x: any) => ({ start: num(x.start, 'start', 0), title: x.title }));
  }
  if (v.smooth && typeof v.smooth === 'object' && ['morph', 'dissolve', 'zoom-alt', 'none'].includes(v.smooth.kind)) log.smooth = { kind: v.smooth.kind, dur: num(v.smooth.dur, 'smooth.dur', 0.24) };
  return log;
}

/** 2.4.x: the review script of "AI edit Video" (Bước 1), kept with the project; not part of the undo history. */
export function parseReviewDraft(v: any): ReviewDraft | undefined {
  if (!v || typeof v !== 'object' || typeof v.text !== 'string' || typeof v.original !== 'string') return undefined;
  const log = parseCleanupLog({ cuts: Array.isArray(v.cuts) ? v.cuts : [], topic: v.topic, sections: v.sections });
  const span = (x: any) => x && typeof x === 'object' && Number.isFinite(x.start) && Number.isFinite(x.end) && x.end > x.start;
  const draft: ReviewDraft = {
    createdAt: str(v.createdAt),
    source: str(v.source),
    cuts: log?.cuts ?? [],
    voice: (Array.isArray(v.voice) ? v.voice : []).filter(span).map((x: any) => ({ start: x.start, end: x.end })),
    voiceMin: Math.min(1, Math.max(0.05, num(v.voiceMin, 'voiceMin', 0.15))),
    original: v.original,
    text: v.text,
    baseSig: str(v.baseSig),
  };
  if (log?.topic) draft.topic = log.topic;
  if (log?.sections?.length) draft.sections = log.sections;
  if (typeof v.appliedAt === 'string' && v.appliedAt) draft.appliedAt = v.appliedAt;
  return draft;
}

const EASES = ['linear', 'ease', 'in', 'out'];

function parseOverlayClip(v: any): OverlayClip | null {
  if (!v || typeof v !== 'object' || typeof v.assetId !== 'string') return null;
  const s = Math.max(0, num(v.sourceStart, 'sourceStart', 0));
  const e = num(v.sourceEnd, 'sourceEnd', 0);
  if (e - s < 0.05) return null;
  const pose = clampPose({ x: num(v.x, 'x', 0.5), y: num(v.y, 'y', 0.5), w: num(v.w, 'w', 0.86), rotation: num(v.rotation, 'rotation', 0), opacity: num(v.opacity, 'opacity', 1) });
  const kfs: OverlayKeyframe[] = (Array.isArray(v.keyframes) ? v.keyframes : [])
    .filter((k: any) => k && typeof k === 'object')
    .map((k: any) => {
      const kf: OverlayKeyframe = { t: Math.max(0, num(k.t, 'keyframe.t', 0)), ...clampPose({ x: num(k.x, 'x', pose.x), y: num(k.y, 'y', pose.y), w: num(k.w, 'w', pose.w), rotation: num(k.rotation, 'rotation', pose.rotation), opacity: num(k.opacity, 'opacity', pose.opacity) }) };
      if (EASES.includes(k.ease)) kf.ease = k.ease;
      return kf;
    })
    .sort((a: OverlayKeyframe, b: OverlayKeyframe) => a.t - b.t);
  const lim = (x: unknown, lo: number, hi: number, d: number) => Math.min(hi, Math.max(lo, num(x, 'overlay', d)));
  const clip: OverlayClip = {
    id: str(v.id) || uid('o'),
    assetId: v.assetId,
    sourceStart: s,
    sourceEnd: e,
    start: Math.max(0, num(v.start, 'start', 0)),
    speed: clampSpeed(num(v.speed, 'speed', 1)),
    volume: lim(v.volume, 0, 2, 1),
    row: Math.min(MAX_OVERLAY_ROWS - 1, Math.max(0, Math.round(num(v.row, 'row', 0)))),
    ...pose,
    keyframes: kfs,
    radius: lim(v.radius, 0, 0.5, DEFAULT_OVERLAY_STYLE.radius),
    border: lim(v.border, 0, 0.03, 0),
    borderColor: /^#[0-9a-f]{6}$/i.test(v.borderColor) ? v.borderColor : DEFAULT_OVERLAY_STYLE.borderColor,
    shadow: lim(v.shadow, 0, 1, DEFAULT_OVERLAY_STYLE.shadow),
    frame: v.frame === 'mac' || v.frame === 'phone' ? v.frame : 'none',
    tiltX: lim(v.tiltX, -60, 60, 0),
    tiltY: lim(v.tiltY, -60, 60, 0),
  };
  if (v.frameTheme === 'light' || v.frameTheme === 'dark') clip.frameTheme = v.frameTheme;
  if (typeof v.frameTitle === 'string' && v.frameTitle) clip.frameTitle = v.frameTitle.slice(0, 80);
  if (optStr(v.groupId)) clip.groupId = v.groupId;
  return clip;
}

function parseAsset(v: any): MediaAsset | null {
  if (!v || typeof v !== 'object' || typeof v.id !== 'string' || !['audio', 'image', 'video'].includes(v.kind)) return null;
  const video = v.kind === 'video';
  return {
    id: v.id,
    kind: v.kind,
    name: str(v.name, 'file'),
    size: num(v.size, 'size', 0),
    hash1mb: str(v.hash1mb),
    mime: str(v.mime),
    duration: typeof v.duration === 'number' ? v.duration : undefined,
    width: typeof v.width === 'number' ? v.width : undefined,
    height: typeof v.height === 'number' ? v.height : undefined,
    path: typeof v.path === 'string' ? v.path : undefined,
    embed: typeof v.embed === 'string' && v.embed.startsWith('data:image/') ? v.embed : undefined,
    ...(video
      ? {
          fps: typeof v.fps === 'number' ? v.fps : undefined,
          hasAudio: v.hasAudio === true,
          videoCodec: typeof v.videoCodec === 'string' ? v.videoCodec : null,
          proxyPath: typeof v.proxyPath === 'string' && v.proxyPath ? v.proxyPath : undefined,
        }
      : {}),
  };
}

/** Strip caches and file metadata → plain ProjectDoc. */
export function docFromFile(f: ProjectFile): ProjectDoc {
  const { app: _a, savedAt: _s, analysis: _an, transcript: _t, review: _r, ...doc } = f;
  return doc;
}
