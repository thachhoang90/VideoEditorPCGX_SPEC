import type { AspectSetting, Clip, CropKeyframe } from '../core/types';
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
  includeAudio: boolean;
}

export type ExportWorkerIn =
  | { type: 'start'; job: ExportJob }
  | { type: 'ack'; id: number };

export type ExportWorkerOut =
  | { type: 'chunk'; id: number; position: number; data: Uint8Array }
  | { type: 'progress'; value: number; detail: string }
  | { type: 'done'; duration: number; frames: number; audioEncoder: string }
  | { type: 'error'; message: string };
