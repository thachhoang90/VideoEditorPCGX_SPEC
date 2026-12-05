// Core data model. Everything here is plain JSON-serialisable data.
// See docs/timeline-schema.md for the on-disk (.timeline.json) description.

import type { StyleFormula } from './styleMath';

export const PROJECT_SCHEMA_VERSION = 9;

export type AspectPresetId = 'source' | '4:3' | '3:4' | '16:9' | '9:16' | 'free' | (string & {});

export interface AspectSetting {
  /** Preset id from src/config/aspects.ts, 'source' (the video's own ratio) or 'free'. */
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
  /**
   * 2.4 (Electron): H.264 copy made with FFmpeg because the browser engine
   * cannot decode the original (HEVC, ProRes…). Preview and export read it;
   * name / size / hash1mb / path still describe the original file.
   */
  proxyPath?: string;
  lastModified?: number;
  /**
   * 2.4 E (việc 0, Electron): the source's own sound processed in the tab
   * Âm thanh before the export (loudness −14 LUFS and / or voice noise
   * reduction). `path` is a copy of the video (picture copied) with that
   * sound, made by FFmpeg in the app's data folder; preview and export read it.
   */
  audioFx?: SourceAudioFx;
}

export interface SourceAudioFx {
  loudnorm: boolean;
  denoise: boolean;
  path: string;
  /** Integrated loudness before / after (LUFS), when normalised. */
  before?: number;
  after?: number;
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

/** Colour adjustments of a main-track clip (1 = unchanged). */
export interface ClipAdjust {
  brightness: number;
  contrast: number;
  saturation: number;
}

/**
 * Transition into a main-track clip from the clip before it (2.3.8). Drawn
 * over the first `dur` seconds of the clip, from the last frame of the
 * previous clip, so the timeline length never changes.
 * - morph: "morph cut" — motion between the two frames is estimated (optical
 *   flow) and both are warped towards each other while blending; hides jump
 *   cuts of a talking head.
 * - dissolve: plain cross-fade. fade / flash: dip to black / white.
 * - blur: the old frame blurs out, the new one comes into focus.
 * - zoom: the new clip punches in from 115 % to 100 %.
 * - whip: fast slide with motion blur.
 */
export type TransitionKind = 'morph' | 'dissolve' | 'fade' | 'flash' | 'blur' | 'zoom' | 'whip';

export interface ClipTransition {
  kind: TransitionKind;
  /** Seconds (0.05..2). */
  dur: number;
  /**
   * Set by "Làm mượt điểm cắt" ('cut'), "Áp dụng phong cách" ('style') or a
   * style kit of the "Đồ họa" tab ('kit', 2.4 C); replaced when those run again.
   */
  auto?: 'cut' | 'style' | 'kit';
}

/** Picture motion of a main-track clip (2.3.8): extra zoom over its length and a light shake. */
export interface ClipMotionFx {
  /** Extra magnification at the clip start / end (1 = none, 1.15 = 115 %). Equal values = static zoom. */
  zoomFrom: number;
  zoomTo: number;
  /** Shake amplitude in % of the output width (0 = none). */
  shake?: number;
  /** Set by "Làm mượt điểm cắt" ('cut') or "Áp dụng phong cách" ('style'). */
  auto?: 'cut' | 'style';
}

export interface Clip {
  id: string;
  /**
   * "video" (default): a range of the source video. "image": a still picture
   * from the media library placed on the main track (2.3.6); its "source"
   * range is just 0..duration.
   */
  kind?: 'video' | 'image';
  /** Image clips: the media library asset. */
  assetId?: string;
  /** Source in/out points in seconds. */
  sourceStart: number;
  sourceEnd: number;
  /**
   * Timeline position in seconds. With "Hút dính" (magnetic track) on, clips
   * are packed back to back; off (default since 2.3.6), gaps are allowed.
   */
  start: number;
  /** Linear gain 0..2 (0–200 %). */
  volume: number;
  /** Playback speed 0.25..4 (video and its own audio; pitch preserved). */
  speed: number;
  crop: ClipCrop;
  origin: ClipOrigin;
  /** Why the AI / algorithm picked this clip (shown on hover). */
  reason?: string;
  /** Original audio dragged away from its picture on the audio lane (s). 0 / undefined = under the clip. */
  audioOffset?: number;
  /** Mirror the picture horizontally. */
  flipH?: boolean;
  adjust?: ClipAdjust;
  /** Items with the same group id are selected, moved and deleted together (Ctrl+G). */
  groupId?: string;
  /** Transition from the previous clip (2.3.8). */
  transitionIn?: ClipTransition;
  /** Zoom / shake over the clip (2.3.8). */
  fx?: ClipMotionFx;
}

interface TrackBase {
  id: string;
  name: string;
  muted?: boolean;
  hidden?: boolean;
  /** 2.4 E (v9): locked lane: its items cannot be selected or edited by hand. */
  locked?: boolean;
}

/** Main video track: clips are packed back to back (no gaps). */
export interface VideoTrack extends TrackBase {
  kind: 'video';
  magnetic?: boolean;
  clips: Clip[];
}

/** Original audio of the video clips (mirrors the video track; no own clips). */
export interface LinkedAudioTrack extends TrackBase {
  kind: 'audio';
  linkedTrackId?: string;
  clips: Clip[];
}

/** Added audio (music, voice-over) from the media library. Free positions. */
export interface AudioClip {
  id: string;
  assetId: string;
  /** In/out inside the audio file (s). */
  sourceStart: number;
  sourceEnd: number;
  /** Timeline position (s). */
  start: number;
  volume: number;
  speed: number;
  /** Fade lengths (s). */
  fadeIn: number;
  fadeOut: number;
  groupId?: string;
  /** 2.4 D: lowered while someone speaks ("Hạ nhạc khi có giọng", settings in ProjectDoc.audio.duck). */
  duck?: boolean;
  /** 2.4 D: this clip is a voice-over: it counts as voice for the ducking (and is never ducked). */
  voice?: boolean;
}

export interface MusicTrack extends TrackBase {
  kind: 'music';
  clips: AudioClip[];
}

/** Image / logo overlay drawn on top of the output frame. */
export interface ImageClip {
  id: string;
  assetId: string;
  start: number;
  duration: number;
  /** Centre in the output frame (0..1). */
  x: number;
  y: number;
  /** Width as a fraction of the output width; height follows the image aspect. */
  w: number;
  /** 0..1 */
  opacity: number;
  /**
   * Layer inside the image lane (0 = bottom). Images on a higher row are
   * drawn on top. Two images of the same row never overlap in time.
   */
  row: number;
  groupId?: string;
}

export interface ImageTrack extends TrackBase {
  kind: 'image';
  clips: ImageClip[];
}

/** Subtitle cue in timeline time. "\n" = line break. */
export interface SubtitleCue {
  id: string;
  start: number;
  end: number;
  text: string;
  /** 2.4 B: indices of the emphasised words (split on spaces / line breaks), for the HTML presets. */
  emph?: number[];
  groupId?: string;
}

/**
 * 2.4 B: look of the subtitles. "classic" = the canvas drawing of 2.3.8 (also
 * exported by the web version); the others are drawn by the HTML graphics
 * runtime, word by word (desktop export only).
 */
export type SubtitlePreset = 'classic' | 'highlight' | 'serif' | 'karaoke' | 'follow';

export interface SubtitleStyle {
  /** Font size as a fraction of the output height. */
  size: number;
  /** Vertical centre of the text block (0 = top, 1 = bottom). */
  posY: number;
  /**
   * 2.4 E (việc 0): horizontal centre of the text block (0 = left, 1 = right;
   * missing = 0,5, centred). Set by dragging the subtitle on the preview.
   */
  posX?: number;
  color: string;
  outline: boolean;
  /** Semi-transparent box behind the text. */
  box: boolean;
  /** Line length used when auto-splitting cues. */
  maxCharsPerLine: number;
  /** 2.3.8: colour of the box behind the text (default semi-transparent black). */
  boxColor?: string;
  /** 2.3.8: box opacity 0..1 (default 0.55). */
  boxOpacity?: number;
  /** 2.3.8: outline colour (default black). */
  outlineColor?: string;
  /** 2.3.8: show the text in capitals. */
  uppercase?: boolean;
  /** 2.3.8: lines per cue when cues are (re)built from words (default 2). */
  maxLines?: number;
  /** 2.3.8: words per line when cues are (re)built (overrides maxCharsPerLine when set). */
  wordsPerLine?: number;
  /** 2.4 B: preset (default "classic"). */
  preset?: SubtitlePreset;
  /** 2.4 B: accent colour of the presets (highlight box, emphasised / spoken word). */
  accent?: string;
  /** 2.4 B: font family of the presets (emphasis font for "serif"). */
  font?: string;
  emphFont?: string;
}

export interface SubtitleTrack extends TrackBase {
  kind: 'subtitle';
  clips: SubtitleCue[];
  style: SubtitleStyle;
}


// ---------------- 2.4: "Video phủ" (overlay video lane) ----------------

/** Device frame drawn around an overlay: none, a macOS window (3 dots) or a phone. */
export type OverlayFrame = 'none' | 'mac' | 'phone';
/** Easing from a keyframe to the next one. */
export type OverlayEase = 'linear' | 'ease' | 'in' | 'out';

/** Animatable properties of an overlay. */
export interface OverlayPose {
  /** Centre in the output frame (0..1, may go outside to slide in / out). */
  x: number;
  y: number;
  /** Width of the whole card (frame included) / output width. */
  w: number;
  /** In-plane rotation (degrees). */
  rotation: number;
  /** 0..1 */
  opacity: number;
}

export interface OverlayKeyframe extends OverlayPose {
  /** Seconds from the start of the overlay on the timeline. */
  t: number;
  /** Easing towards the next keyframe (default "ease"). */
  ease?: OverlayEase;
}

/**
 * A second video (screen recording, B-roll) or a picture from the media
 * library, drawn over the main video in a card: position / size / rotation /
 * opacity (static or keyframed), rounded corners, border, shadow, a device
 * frame and a 3D tilt. Its own audio is mixed in (volume).
 */
export interface OverlayClip extends OverlayPose {
  id: string;
  assetId: string;
  /** In / out inside the file (s). Pictures: 0..duration. */
  sourceStart: number;
  sourceEnd: number;
  /** Timeline position (s). */
  start: number;
  /** 0.25..4 (pictures: 1). */
  speed: number;
  /** 0..2 */
  volume: number;
  /** Layer in the lane (0 = bottom). */
  row: number;
  /** Empty = the static pose above. Sorted by t. */
  keyframes: OverlayKeyframe[];
  /** Corner radius: fraction of the card's shorter side (0..0.5). */
  radius: number;
  /** Border width: fraction of the output width (0..0.03). */
  border: number;
  borderColor: string;
  /** Drop shadow strength 0..1. */
  shadow: number;
  frame: OverlayFrame;
  /** macOS window: dark (default) or light title bar. */
  frameTheme?: 'dark' | 'light';
  /** macOS window title (optional). */
  frameTitle?: string;
  /** 3D tilt in degrees (-60..60): around the horizontal axis (X) and the vertical axis (Y). */
  tiltX: number;
  tiltY: number;
  groupId?: string;
}

export interface OverlayTrack extends TrackBase {
  kind: 'overlay';
  clips: OverlayClip[];
}

// ---------------- 2.4 B: "Đồ họa" (HTML graphics lane) ----------------

export type GraphicParamValue = string | number | boolean;

/**
 * One motion graphic: a template from src/graphics/templates/<templateId>
 * (template.html + schema.json + meta.json) with its parameters. Drawn by the
 * HTML graphics runtime above everything else (preview: sandboxed iframe;
 * desktop export: offscreen window captured frame by frame).
 */
export interface GraphicClip {
  id: string;
  templateId: string;
  start: number;
  duration: number;
  /** Layer in the lane (0 = bottom). Two graphics of a row never overlap in time. */
  row: number;
  /** Values of the template's schema.json parameters (missing = default). */
  params: Record<string, GraphicParamValue>;
  groupId?: string;
  /** 2.4 E: put by "AI đạo diễn đồ họa" (its next run replaces these graphics and their sounds). */
  auto?: 'ai';
}

export interface GraphicTrack extends TrackBase {
  kind: 'graphic';
  clips: GraphicClip[];
}

/** 2.4 B: a font the user imported (.ttf / .otf / .woff / .woff2); the bytes stay in the app's storage. */
export interface UserFontRef {
  family: string;
  /** SHA-256 of the file (hex), key in the font store. */
  hash: string;
  /** File name. */
  name: string;
}

// ---------------- 2.4 D: "Tiếng hiệu ứng" (sound effects lane) ----------------

/** Sounds made by the app's own generator (src/audio/sfx.ts): no file, no copyright. */
export type SfxKind = 'whoosh' | 'swoosh-up' | 'swoosh-down' | 'pop' | 'click' | 'tick' | 'type' | 'ding' | 'cash' | 'sparkle';

/**
 * What a sound effect plays: a generated sound (kind, variant seed, length in
 * seconds, brightness 0..1 — same numbers → same samples everywhere), or a
 * sound file the user imported (kept in the app's storage by SHA-256, like
 * imported fonts; the project only stores the hash and the name).
 */
export type SfxSound = GenSound | UserSoundRef;
export interface GenSound {
  gen: SfxKind;
  seed: number;
  len: number;
  bright: number;
}
export interface UserSoundRef {
  /** SHA-256 of the file (hex), key in the app's sound store. */
  user: string;
  name: string;
  /** Seconds. */
  duration: number;
}

export interface SfxClip {
  id: string;
  /** Timeline position (s). */
  start: number;
  /** Length played (s): at most the sound's length minus `offset`. */
  duration: number;
  /** Start inside the sound (s): the left edge was trimmed. */
  offset: number;
  /** Layer in the lane (0 = bottom). Two sounds of a row never overlap in time. */
  row: number;
  /** 0..2 */
  volume: number;
  sound: SfxSound;
  /** Added for a graphic ("Đồ họa" lane): follows it when it moves, goes when it is deleted. */
  graphicId?: string;
  /** Which moment of the graphic: its entrance or its exit. */
  at?: 'in' | 'out';
  groupId?: string;
}

export interface SfxTrack extends TrackBase {
  kind: 'sfx';
  clips: SfxClip[];
}

/** 2.4 D: "Hạ nhạc khi có giọng" settings of a project. */
export interface DuckSettings {
  /** How far the music goes down (dB, negative). */
  depthDb: number;
  /** Voice = level above this (dBFS, RMS over 10 ms). */
  thresholdDb: number;
  /** Seconds to go down (before the voice starts) and to come back up. */
  attack: number;
  release: number;
  /** Pauses shorter than this (s) keep the music down. */
  hold: number;
}

/** 2.4 D: sound settings of a project (all optional). */
export interface AudioSettings {
  duck?: Partial<DuckSettings>;
  /** Equal-power crossfade at the cuts of the original audio (ms, 0 = a 5 ms fade like ≤ 2.4 C). Default 16. */
  xfadeMs?: number;
  /** Add the template's suggested sound when a graphic is added (default off). */
  autoSfx?: boolean;
  /** Sound set (id in src/audio/sfxSets.ts) the automatic sounds use; none = the style kit's, else "chuẩn". */
  sfxSet?: string;
}

export type Track = VideoTrack | LinkedAudioTrack | MusicTrack | ImageTrack | SubtitleTrack | OverlayTrack | GraphicTrack | SfxTrack;
export type TrackKind = Track['kind'];
export type TrackOf<K extends TrackKind> = Extract<Track, { kind: K }>;

/** Imported audio / image / video file. The bytes stay on the user's machine. */
export interface MediaAsset {
  id: string;
  /** 2.4: "video" = a second video (screen recording, B-roll) for the overlay lane. */
  kind: 'audio' | 'image' | 'video';
  name: string;
  size: number;
  /** SHA-256 (hex) of the first 1 MiB. */
  hash1mb: string;
  mime: string;
  duration?: number;
  width?: number;
  height?: number;
  /** Absolute path (Electron only). */
  path?: string;
  /** Small images are embedded as a data URL so the project is portable. */
  embed?: string;
  /** 2.4, video: frame rate, audio presence, codec. */
  fps?: number;
  hasAudio?: boolean;
  videoCodec?: string | null;
  /** 2.4, video (Electron): H.264 proxy made with FFmpeg (see SourceInfo.proxyPath). */
  proxyPath?: string;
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
  /** Draw the subtitle track into the picture. */
  burnSubtitles: boolean;
  /** 2.4 (desktop app, FFmpeg): normalise the loudness of the exported file to −14 LUFS (2-pass loudnorm). */
  loudnorm?: boolean;
  /** 2.4 (desktop app, FFmpeg): reduce steady background noise under the voice (afftdn). */
  denoise?: boolean;
  /**
   * 2.4 C: frame rate of the file. Missing / "auto" = at most 30 (a 50/60 fps
   * source is halved: 59.94 → 29.97, 50 → 25), "source" = keep the source rate (≤ 60).
   */
  fps?: 'auto' | 'source';
}

export interface ShortSettings {
  targetDuration: number;
  topic: string;
  optionCount: number;
  /** User forced the "no speech" branch. */
  noSpeech: boolean;
  allowReorder: boolean;
  deepAnalysis: boolean;
  /** "Tối ưu video có thoại" options (2.3.6); missing fields use the defaults. */
  cleanup?: Partial<{
    silence: boolean;
    fillers: boolean;
    repeats: boolean;
    retakes: boolean;
    /** 2.3.8: off-script talk (behind the scenes, script discussion, "cắt", counting in). */
    offscript: boolean;
    maxPause: number;
    pad: number;
    /** 2.3.8: silences shorter than this are not cut (s). */
    minCut: number;
    /** 2.3.8: speech-free slivers shorter than this between two cuts are cut too (s). */
    minKeep: number;
    /** 2.3.8: how jump cuts are smoothed. */
    smooth: SmoothKind;
    smoothDur: number;
    /** 2.3.8: rebuild the subtitles from the words that remain. */
    regenSubs: boolean;
    /** 2.4: review the proposed cuts before cutting (Bước 1 / Bước 2); false = "Cắt luôn, không duyệt". */
    review: boolean;
    /** 2.4: shortest speech without words listed by "Rà từ đệm còn sót" (s). */
    voiceMin: number;
  }>;
}

/** How "AI edit Video" hides jump cuts (2.3.8). zoom-alt = alternate 100 % / 112 % framing. */
export type SmoothKind = 'morph' | 'dissolve' | 'zoom-alt' | 'none';

export type CleanupReason = 'silence' | 'filler' | 'repeat' | 'retake' | 'stumble' | 'offscript' | 'manual';

/** Result of "Tối ưu video có thoại" (shown under the button, saved with the project). */
export interface CleanupLog {
  at: string;
  /** Where the transcript / suggestions came from. */
  source: string;
  removed: number;
  /** Source time. */
  cuts: Array<{ start: number; end: number; reason: CleanupReason; text?: string; by?: 'local' | 'gemini' | 'user' }>;
  /** 2.3.8: topic of the talk and section titles (Gemini), source time. */
  topic?: string;
  sections?: Array<{ start: number; title: string }>;
  /** 2.3.8: smoothing used at the cuts. */
  smooth?: { kind: SmoothKind; dur: number };
}

export interface ProjectDoc {
  version: number;
  name: string;
  source: SourceInfo | null;
  aspect: AspectSetting;
  tracks: Track[];
  assets: MediaAsset[];
  exportSettings: ExportSettings;
  short: ShortSettings;
  manualShort: ManualShortParams;
  aiOptions: AiOption[];
  activeAiOptionId?: string;
  cleanupLog?: CleanupLog;
  /** 2.4 B: imported fonts used by the project (name + hash; the files are in the app's font store). */
  fonts?: UserFontRef[];
  /** 2.4 C: style kit applied last ("den-vang", "kem-cam-serif"; none = stage B look). */
  styleKit?: string;
  /**
   * 2.4 E (việc 0): style learnt with "AI học phong cách" (tabs AI short video
   * / AI edit Video). The ticked parts are applied by themselves after "Tối ưu
   * video có thoại bằng AI" and "Chuyển Short bằng AI".
   */
  learnedStyle?: LearnedStyle;
  /** 2.4 C: theme the graphics read (colours, fonts, radius, shadow); none = default theme. */
  theme?: GraphicsTheme;
  /** 2.4 D: ducking, crossfades at cuts, automatic sound effects. */
  audio?: AudioSettings;
}

/** 2.4 C: same shape as Theme in src/graphics/types.ts (kept here so core does not import graphics). */
export interface GraphicsTheme {
  primary: string;
  accent: string;
  accent2: string;
  text: string;
  card: string;
  cardText: string;
  muted: string;
  bg: string;
  bg2: string;
  titleFont: string;
  bodyFont: string;
  titleWeight: number;
  titleItalic: boolean;
  radius: number;
  shadow: number;
}

/** Full project file content (doc + caches). */
export interface ProjectFile extends ProjectDoc {
  app: 'video-editor-pcgx';
  savedAt: string;
  analysis?: AnalysisCache;
  transcript?: Transcript;
  /** 2.4: the review of "AI edit Video" (Bước 1), kept with the transcript (not part of the undo history). */
  review?: ReviewDraft;
}

/**
 * 2.4 "AI edit Video" có duyệt: what Bước 1 proposed and the review text the
 * user is editing. Source time. Bước 2 reads `text` with the transcript words.
 */
export interface ReviewDraft {
  createdAt: string;
  /** Where the transcript and the proposal came from. */
  source: string;
  topic?: string;
  sections?: Array<{ start: number; title: string }>;
  /** Proposed cuts (merged, before moving the edges to the quietest point). */
  cuts: CleanupLog['cuts'];
  /** Speech between two words without any word (source time). */
  voice: Array<{ start: number; end: number }>;
  /** Shortest speech without words looked for (s). */
  voiceMin: number;
  /** The script as proposed, and as edited. */
  original: string;
  text: string;
  /** Main track when Bước 1 ran (to see whether the timeline changed since). */
  baseSig: string;
  /** Set by Bước 2. */
  appliedAt?: string;
}

// ---------------- 2.4 E (việc 0): learnt style chosen for the AI tabs ----------------

/** Parts of a learnt style applied automatically (no pacing: every talk is different). */
export interface StyleAutoOptions {
  zoom: boolean;
  transitions: boolean;
  shake: boolean;
  subtitles: boolean;
  broll: boolean;
  music: boolean;
}

export interface LearnedStyle {
  formula: StyleFormula;
  auto: StyleAutoOptions;
}
