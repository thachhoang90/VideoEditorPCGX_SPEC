import type { AudioAnalysis, ReframeResult, SceneInfo } from '../core/types';
import type { SourceRef } from './source';

export interface AnalysisJob {
  source: SourceRef;
  duration: number;
  width: number;
  height: number;
  fps: number;
  hasAudio: boolean;
  /** Skip steps that are already cached. */
  skipAudio: boolean;
  /** Base URL of the app (for /mediapipe and /models). */
  baseUrl: string;
  /** Only look at the first `limit` seconds ("AI học phong cách" on long videos). */
  limit?: number;
  /** 2.3.8: read the sound from this file instead of `source`. */
  audioSource?: SourceRef;
}

export type AnalysisOut =
  | { type: 'progress'; value: number; stage: string }
  | { type: 'audio'; audio: AudioAnalysis }
  | { type: 'thumbs'; interval: number; width: number; height: number; count: number; updates: Array<[number, string]> }
  | { type: 'video'; scenes: SceneInfo[]; reframe: ReframeResult; detector: string }
  | { type: 'warning'; message: string }
  | { type: 'done'; elapsed: number; stats: AnalysisStats }
  | { type: 'error'; message: string };

export interface AnalysisStats {
  frames: number;
  sceneSamples: number;
  trackSamples: number;
  faceSamples: number;
  personSamples: number;
  motionSamples: number;
  audioSeconds: number;
  videoSeconds: number;
  detector: string;
  /** Seconds spent per step (wait = waiting for decoded frames). */
  timing?: Record<string, number>;
}
