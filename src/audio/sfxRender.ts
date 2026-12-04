// 2.4 D — the exact samples of a sound effect clip. ONE function for the
// library preview, the timeline preview (AudioBuffer) and the export mix
// (worker), so the three play the same thing: the played part of the sound
// (offset, duration), times the clip volume, with short fades where the
// clip was trimmed (no click). Pure.
import type { SfxClip, SfxSound } from '../core/types';
import { sfxSamples } from './sfxSynth';

/** Decoded user sound (mono). */
export interface PcmSound {
  rate: number;
  data: Float32Array;
}

/** Finds the decoded samples of a user sound by its SHA-256 (null = not available). */
export type UserPcm = (hash: string) => PcmSound | null;

/** Fade (s) applied where a clip cuts into its sound. */
export const SFX_TRIM_FADE = 0.004;

/** Linear resampling (enough for short effects; same result everywhere). */
export function resampleLinear(src: Float32Array, from: number, to: number): Float32Array {
  if (from === to) return src;
  const n = Math.max(1, Math.round((src.length * to) / from));
  const out = new Float32Array(n);
  const k = from / to;
  for (let i = 0; i < n; i++) {
    const x = i * k;
    const j = Math.floor(x);
    const u = x - j;
    const a = src[Math.min(j, src.length - 1)];
    const b = src[Math.min(j + 1, src.length - 1)];
    out[i] = a + (b - a) * u;
  }
  return out;
}

const userCache = new Map<string, Float32Array>();

/** Whole sound at `rate` Hz (mono); null when a user sound is missing. */
export function soundSamples(sound: SfxSound, rate: number, user?: UserPcm): Float32Array | null {
  if ('gen' in sound) return sfxSamples(sound, rate);
  const key = `${sound.user}|${rate}`;
  const hit = userCache.get(key);
  if (hit) return hit;
  const pcm = user?.(sound.user);
  if (!pcm) return null;
  const out = resampleLinear(pcm.data, pcm.rate, rate);
  if (userCache.size > 32) userCache.delete(userCache.keys().next().value as string);
  userCache.set(key, out);
  return out;
}

/** Forget cached user sounds (a file was removed or replaced). */
export function clearUserSoundCache(): void {
  userCache.clear();
}

/**
 * Samples of a clip at `rate` Hz, mono, volume applied, `round(duration ×
 * rate)` long (zeros past the end of the sound). Null = the user sound is
 * missing.
 */
export function sfxClipSamples(c: SfxClip, rate: number, user?: UserPcm): Float32Array | null {
  const whole = soundSamples(c.sound, rate, user);
  if (!whole) return null;
  const n = Math.max(1, Math.round(c.duration * rate));
  const i0 = Math.max(0, Math.round(c.offset * rate));
  const out = new Float32Array(n);
  out.set(whole.subarray(i0, Math.min(whole.length, i0 + n)));
  const f = Math.max(1, Math.round(SFX_TRIM_FADE * rate));
  if (i0 > 0) for (let i = 0; i < Math.min(f, n); i++) out[i] *= i / f;
  if (i0 + n < whole.length) for (let i = 0; i < Math.min(f, n); i++) out[n - 1 - i] *= i / f;
  const v = c.volume;
  if (v !== 1) for (let i = 0; i < n; i++) out[i] *= v;
  return out;
}
