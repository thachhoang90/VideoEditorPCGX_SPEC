import type { AspectSetting, AudioClip, Clip, CropKeyframe, ImageClip, OverlayClip, SubtitleCue, SubtitleStyle } from '../core/types';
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
}

export type ExportWorkerIn =
  | { type: 'start'; job: ExportJob }
  | { type: 'ack'; id: number };

export type ExportWorkerOut =
  | { type: 'chunk'; id: number; position: number; data: Uint8Array }
  | { type: 'progress'; value: number; detail: string }
  | { type: 'done'; duration: number; frames: number; audioEncoder: string; transitions?: { morph: number; dissolve: number; other: number; fallback: number }; overlays?: { drawn: number; tilted: number; missing: number } }
  | { type: 'error'; message: string };
