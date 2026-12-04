import type { LayoutSeg } from '../graphics/layoutState';
import type { AspectSetting, AudioClip, Clip, CropKeyframe, ImageClip, OverlayClip, SfxClip, SubtitleCue, SubtitleStyle } from '../core/types';
import type { PcmSound } from '../audio/sfxRender';
import type { SourceRef } from './source';

export interface ExportJob {
  source: SourceRef;
  srcW: number;
  srcH: number;
  aspect: Pick<AspectSetting, 'w' | 'h'>;
  clips: Clip[];
  autoKeyframes: CropKeyframe[];
  outW: number;
  outH: number;
  fps: number;
  videoBitrate: number;
  audioBitrate: number;
  /** Original audio of the video clips. */
  includeAudio: boolean;
  /** Added audio clips with their files. */
  music: Array<{ clip: AudioClip; source: SourceRef }>;
  /** Image overlays with decoded bitmaps. */
  images: Array<{ clip: ImageClip; bitmap: ImageBitmap }>;
  /**
   * 2.4: "Video phủ" clips (draw order: row, then start). Video overlays are
   * decoded from their own file (one Input each); picture overlays come as a
   * bitmap. Their audio is part of `music`.
   */
  overlays: Array<{ clip: OverlayClip; srcW: number; srcH: number; source?: SourceRef; bitmap?: ImageBitmap }>;
  /** Pictures of image clips on the main track (by asset id). */
  mainImages: Array<{ assetId: string; bitmap: ImageBitmap }>;
  /** Burned-in subtitles (null = none). */
  subtitles: { cues: SubtitleCue[]; style: SubtitleStyle } | null;
  /** Font files for the subtitle font inside the worker (subtitles, window titles of overlays). */
  fonts: Array<{ url: string; weight: string; unicodeRange?: string }>;
  /**
   * 2.4 B (desktop): time ranges (s) where the HTML graphics layer has
   * something to draw. The worker asks the page for each of those frames
   * ('gfx' message) and draws it above everything else. null = no graphics.
   */
  graphics?: { ranges: Array<[number, number]> } | null;
  /** 2.4 C: canvas layouts (blur, split, full-screen background, punch-in), drawn before the overlays. */
  layout?: LayoutSeg[];
  /** 2.4 D: ducking curve of the music (same curve as the preview). */
  duck?: { rate: number; gain: Float32Array } | null;
  /** 2.4 D: sound effects lane (not muted) and the decoded user sounds it plays (by SHA-256). */
  sfx?: SfxClip[];
  userSounds?: Record<string, PcmSound>;
  /** 2.4 D: crossfade at the cuts of the original audio (ms, undefined = 16) and the source length bounding the handles. */
  xfade?: { ms?: number; sourceDuration: number };
}

/** A frame of the graphics layer: the non-transparent box, BGRA premultiplied. */
export interface GfxFrameData {
  x: number;
  y: number;
  w: number;
  h: number;
  data: Uint8Array;
}

/**
 * Answer for one graphics frame: the picture, null (nothing visible) or
 * 2.4 C "same" — the layer did not change since the previous frame asked
 * (same animation state), the worker draws its previous frame again.
 */
export type GfxAnswer = GfxFrameData | null | { same: true };

export type ExportWorkerIn =
  | { type: 'start'; job: ExportJob }
  | { type: 'ack'; id: number }
  | { type: 'gfx'; id: number; frame: GfxAnswer; error?: string };

export type ExportWorkerOut =
  | { type: 'chunk'; id: number; position: number; data: Uint8Array }
  | { type: 'progress'; value: number; detail: string }
  | { type: 'gfx'; id: number; t: number }
  | { type: 'done'; duration: number; frames: number; audioEncoder: string; transitions?: { morph: number; dissolve: number; other: number; fallback: number }; overlays?: { drawn: number; tilted: number; missing: number }; layout?: { frames: number }; graphics?: { frames: number; empty: number; reused: number; waitMs: number } }
  | { type: 'error'; message: string };
