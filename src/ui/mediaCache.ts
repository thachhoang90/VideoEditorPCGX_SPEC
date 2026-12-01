// Decoded caches for analysis data used by the timeline (thumbnail images,
// waveform arrays). Keyed by object identity of the analysis parts.
import { base64ToU8 } from '../core/bytes';
import type { AudioAnalysis, ThumbStrip } from '../core/types';
import { create } from 'zustand';

/** Bumped whenever an async-loaded thumbnail becomes available. */
export const useMediaVersion = create<{ v: number }>(() => ({ v: 0 }));

// Images are cached per index; a new strip object (progressive analysis
// updates) only creates images for entries whose data URL changed.
let cacheInterval = -1;
let cacheSrcs: string[] = [];
let cacheImgs: (HTMLImageElement | null)[] = [];

export function getThumbImages(strip: ThumbStrip): (HTMLImageElement | null)[] {
  if (strip.interval !== cacheInterval) {
    cacheInterval = strip.interval;
    cacheSrcs = [];
    cacheImgs = [];
  }
  for (let i = 0; i < strip.images.length; i++) {
    const src = strip.images[i];
    if (cacheSrcs[i] === src) continue;
    cacheSrcs[i] = src;
    if (!src) {
      cacheImgs[i] = null;
      continue;
    }
    const img = new Image();
    img.onload = () => bumpRedraw();
    img.src = src;
    cacheImgs[i] = img;
  }
  cacheImgs.length = strip.images.length;
  return cacheImgs;
}

let redrawTimer = 0;
function bumpRedraw() {
  if (redrawTimer) return;
  redrawTimer = window.setTimeout(() => {
    redrawTimer = 0;
    useMediaVersion.setState((s) => ({ v: s.v + 1 }));
  }, 100);
}

const audioCache = new WeakMap<AudioAnalysis, { peaks: Uint8Array; energy: Uint8Array }>();

export function getAudioArrays(a: AudioAnalysis): { peaks: Uint8Array; energy: Uint8Array } {
  let v = audioCache.get(a);
  if (!v) {
    v = { peaks: base64ToU8(a.peaks), energy: base64ToU8(a.energy) };
    audioCache.set(a, v);
  }
  return v;
}
