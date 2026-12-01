// Core data model. Everything here is plain JSON-serialisable data.
// See docs/timeline-schema.md for the on-disk (.timeline.json) description.

export const PROJECT_SCHEMA_VERSION = 1;

export type AspectPresetId = '9:16' | '3:4' | 'free' | (string & {});

export interface AspectSetting {
  /** Preset id from src/config/aspects.ts, or 'free'. */
  preset: AspectPresetId;
  /** Output width ratio component (e.g. 9). */
  w: number;
  /** Output height ratio component (e.g. 16). */
  h: number;
}

export interface SourceInfo {
  name: string;
  size: number;
  /** Seconds. */
  duration: number;
  /** SHA-256 (hex) of the first 1 MiB, used to recognise the file again. */
  hash1mb: string;
  width: number;
  height: number;
  fps: number;
  videoCodec: string | null;
  audioCodec: string | null;
  hasAudio: boolean;
  /** Absolute path (Electron only). Never set on the web build. */
  path?: string;
  lastModified?: number;
}

/** Crop centre keyframe. t = source time (s); x, y = normalised centre (0..1). */
export interface CropKeyframe {
  t: number;
  x: number;
  y: number;
}

export type CropMode = 'track' | 'center' | 'manual' | 'fit-blur';

export interface ClipCrop {
  mode: CropMode;
  /** 1 = largest crop of the chosen aspect that fits the frame. Range 1..4. */
  zoom: number;
  /** Manual keyframes (source time). Used when mode === 'manual'. */
  keyframes: CropKeyframe[];
}

export type ClipOrigin = 'user' | 'ai' | 'auto';

export interface Clip {
  id: string;
  /** Source in/out points in seconds. */
  sourceStart: number;
  sourceEnd: number;
  /**
   * Timeline position in seconds. For the magnetic main video track this is
   * derived (sum of previous clip durations) and kept in sync by normalise().
   */
  start: number;
  /** Linear gain 0..2 (0–200 %). */
  volume: number;
  crop: ClipCrop;
  origin: ClipOrigin;
  /** Why the AI / algorithm picked this clip (shown on hover). */
  reason?: string;
}

export type TrackKind = 'video' | 'audio' | 'subtitle' | 'text' | 'music';

export interface Track {
  id: string;
  kind: TrackKind;
  name: string;
  /** Main video track: clips are packed back to back (no gaps). */
  magnetic?: boolean;
  /** Audio track that mirrors the clips of a video track. */
  linkedTrackId?: string;
  muted?: boolean;
  clips: Clip[];
}

export interface Interval {
  start: number;
  end: number;
}

export interface SceneInfo extends Interval {
  /** Mean motion (0..1) inside the scene. */
  motion: number;
  /** Mean audio energy (0..1) inside the scene. */
  energy: number;
}

export interface ThumbStrip {
  /** Seconds between thumbnails. */
  interval: number;
  width: number;
  height: number;
  /** JPEG data URLs, index i ↔ time i * interval. Missing entries are ''. */
  images: string[];
}

export interface AudioAnalysis {
  /** Values per second for peaks / energy arrays. */
  rate: number;
  /** Base64 of Uint8Array: peak |amplitude| 0..255. */
  peaks: string;
  /** Base64 of Uint8Array: RMS level in dB mapped -80..0 dB → 0..255. */
  energy: string;
  silences: Interval[];
  /** Heuristic estimate whether speech is present. */
  speechLikely: boolean;
  speechRatio: number;
}

export interface SubjectSample {
  t: number;
  /** Normalised subject centre, or null when nothing was found. */
  x: number | null;
  y: number | null;
  /** f = face, p = person, m = motion, c = centre fallback. */
  kind: 'f' | 'p' | 'm' | 'c';
  /** Normalised horizontal span covered by significant faces (multi-person). */
  span: number;
  /** Motion amount 0..1. */
  motion: number;
}

export interface ReframeResult {
  keyframes: CropKeyframe[];
  /** Intervals where two people are far apart for a long time. */
  wideIntervals: Interval[];
  samples: SubjectSample[];
}

export interface AnalysisCache {
  version: number;
  /** Which steps finished. */
  done: { audio: boolean; video: boolean };
  thumbs?: ThumbStrip;
  audio?: AudioAnalysis;
  scenes?: SceneInfo[];
  reframe?: ReframeResult;
  /** Wall clock seconds used (for the README timing table). */
  elapsed?: number;
}

export interface TranscriptWord {
  text: string;
  start: number;
  end: number;
  speaker?: string;
}

export interface Transcript {
  provider: 'elevenlabs' | 'gemini' | 'mock';
  language?: string;
  words: TranscriptWord[];
  /** True when timing comes from Gemini (lower cut precision). */
  approximate: boolean;
  createdAt: string;
}

export interface AiSegment {
  start: number;
  end: number;
  reason: string;
}

export interface AiOption {
  id: string;
  title: string;
  hook: string;
  reason: string;
  score: number;
  segments: AiSegment[];
  /** Total duration after post-processing. */
  duration: number;
}

export interface ManualShortParams {
  targetDuration: number;
  segMin: number;
  segMax: number;
  mode: 'even' | 'random' | 'lively';
  keepOrder: boolean;
  skipHead: number;
  skipTail: number;
  seed: number;
}

export type ExportResolution = '720' | '1080' | 'source';
export type ExportQuality = 'light' | 'balanced' | 'high';

export interface ExportSettings {
  resolution: ExportResolution;
  quality: ExportQuality;
}

export interface ShortSettings {
  targetDuration: number;
  topic: string;
  optionCount: number;
  /** User forced the "no speech" branch. */
  noSpeech: boolean;
  allowReorder: boolean;
  deepAnalysis: boolean;
}

export interface ProjectDoc {
  version: number;
  name: string;
  source: SourceInfo | null;
  aspect: AspectSetting;
  tracks: Track[];
  exportSettings: ExportSettings;
  short: ShortSettings;
  manualShort: ManualShortParams;
  aiOptions: AiOption[];
  activeAiOptionId?: string;
}

/** Full project file content (doc + caches). */
export interface ProjectFile extends ProjectDoc {
  app: 'video-editor-pcgx';
  savedAt: string;
  analysis?: AnalysisCache;
  transcript?: Transcript;
}
