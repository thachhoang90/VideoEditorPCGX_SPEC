// High-frequency playback state, kept apart from the editor store so that
// per-frame updates only re-render the few components that read them.
import { create } from 'zustand';
import type { Rect } from '../core/crop';

export interface PlaybackState {
  time: number;
  playing: boolean;
  /** Current crop rect in source pixels (for the "source frame" overlay). */
  crop: Rect | null;
  /** Source time currently displayed. */
  sourceTime: number;
  clipId: string | null;
}

export const usePlayback = create<PlaybackState>(() => ({
  time: 0,
  playing: false,
  crop: null,
  sourceTime: 0,
  clipId: null,
}));
