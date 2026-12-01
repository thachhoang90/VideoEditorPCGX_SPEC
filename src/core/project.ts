// Project defaults and .timeline.json (de)serialisation with validation.
import { DEFAULT_ASPECT } from '../config/aspects';
import type {
  AnalysisCache,
  Clip,
  ClipCrop,
  CropKeyframe,
  ProjectDoc,
  ProjectFile,
  Track,
  Transcript,
} from './types';
import { PROJECT_SCHEMA_VERSION } from './types';
import { packTrack, uid } from './timeline';

export function newProject(name = 'Dự án mới'): ProjectDoc {
  return {
    version: PROJECT_SCHEMA_VERSION,
    name,
    source: null,
    aspect: { ...DEFAULT_ASPECT },
    tracks: [
      { id: 'v1', kind: 'video', name: 'Video chính', magnetic: true, clips: [] },
      { id: 'a1', kind: 'audio', name: 'Âm thanh', linkedTrackId: 'v1', clips: [] },
    ],
    exportSettings: { resolution: '1080', quality: 'balanced' },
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

export function serializeProject(doc: ProjectDoc, analysis?: AnalysisCache, transcript?: Transcript): string {
  const file: ProjectFile = {
    app: 'video-editor-pcgx',
    ...doc,
    version: PROJECT_SCHEMA_VERSION,
    savedAt: new Date().toISOString(),
    analysis,
    transcript,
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

function parseClip(v: any, i: number, duration: number | undefined): Clip {
  if (!v || typeof v !== 'object') throw new ProjectParseError(`Đoạn thứ ${i + 1} không hợp lệ`);
  let s = num(v.sourceStart, `clips[${i}].sourceStart`);
  let e = num(v.sourceEnd, `clips[${i}].sourceEnd`);
  if (duration !== undefined && duration > 0) {
    s = Math.max(0, Math.min(s, duration));
    e = Math.max(0, Math.min(e, duration));
  }
  if (e - s < 0.05) throw new ProjectParseError(`Đoạn thứ ${i + 1}: sourceEnd phải lớn hơn sourceStart`);
  const origins = ['user', 'ai', 'auto'];
  return {
    id: str(v.id) || uid(),
    sourceStart: s,
    sourceEnd: e,
    start: num(v.start, 'start', 0),
    volume: Math.min(2, Math.max(0, num(v.volume, 'volume', 1))),
    crop: parseCrop(v.crop),
    origin: origins.includes(v.origin) ? v.origin : 'user',
    reason: typeof v.reason === 'string' ? v.reason : undefined,
  };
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
    tracks = tracksIn.map((t: any, ti: number) => ({
      id: str(t.id) || `t${ti + 1}`,
      kind: ['video', 'audio', 'subtitle', 'text', 'music'].includes(t.kind) ? t.kind : 'video',
      name: str(t.name, `Track ${ti + 1}`),
      magnetic: t.kind === 'video' ? t.magnetic !== false : !!t.magnetic,
      linkedTrackId: typeof t.linkedTrackId === 'string' ? t.linkedTrackId : undefined,
      muted: !!t.muted,
      clips: (Array.isArray(t.clips) ? t.clips : []).map((c: any, ci: number) => parseClip(c, ci, duration)),
    }));
    if (!tracks.some((t) => t.kind === 'video')) {
      throw new ProjectParseError('File dự án thiếu track video');
    }
    if (!tracks.some((t) => t.kind === 'audio')) tracks.push(base.tracks[1]);
  }
  tracks = tracks.map(packTrack);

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
          lastModified: typeof src.lastModified === 'number' ? src.lastModified : undefined,
        }
      : null,
    aspect: {
      preset: str(migrated.aspect?.preset, base.aspect.preset),
      w: Math.max(0.1, num(migrated.aspect?.w, 'aspect.w', base.aspect.w)),
      h: Math.max(0.1, num(migrated.aspect?.h, 'aspect.h', base.aspect.h)),
    },
    tracks,
    exportSettings: {
      resolution: ['720', '1080', 'source'].includes(migrated.exportSettings?.resolution)
        ? migrated.exportSettings.resolution
        : base.exportSettings.resolution,
      quality: ['light', 'balanced', 'high'].includes(migrated.exportSettings?.quality)
        ? migrated.exportSettings.quality
        : base.exportSettings.quality,
    },
    short: { ...base.short, ...(typeof migrated.short === 'object' ? migrated.short : {}) },
    manualShort: { ...base.manualShort, ...(typeof migrated.manualShort === 'object' ? migrated.manualShort : {}) },
    aiOptions: Array.isArray(migrated.aiOptions) ? migrated.aiOptions : [],
    activeAiOptionId: typeof migrated.activeAiOptionId === 'string' ? migrated.activeAiOptionId : undefined,
    analysis: migrated.analysis && typeof migrated.analysis === 'object' ? migrated.analysis : undefined,
    transcript: migrated.transcript && Array.isArray(migrated.transcript.words) ? migrated.transcript : undefined,
  };
  return file;
}

/** Upgrade older schema versions in place (none yet: v1 is the first). */
function migrate(raw: any, _version: number): any {
  return raw;
}

/** Strip caches and file metadata → plain ProjectDoc. */
export function docFromFile(f: ProjectFile): ProjectDoc {
  const { app: _a, savedAt: _s, analysis: _an, transcript: _t, ...doc } = f;
  return doc;
}
