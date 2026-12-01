// Ground truth of tests/fixtures/sample_3min.mp4 (see scripts/gen-fixtures.sh).
export const SCENE_LEN = 36;
export const CUTS = [36, 72, 108, 144];
const P = [12, 10, 14, 9, 12];
const PH = [0, 0.5, 0.25, 0.75, 0.1];
const tri = (s: number) => 1 - Math.abs(2 * (s - Math.floor(s)) - 1);

/** Normalised x of the block centre at time t. */
export function blockCenterX(t: number): number {
  const k = Math.min(4, Math.floor(t / SCENE_LEN));
  const u = t - SCENE_LEN * k;
  return (100 + 1520 * tri(u / P[k] + PH[k]) + 100) / 1920;
}

export const BLOCK_HALF_W = 100 / 1920;
/** Crop width of a 9:16 crop on a 1920×1080 frame, normalised. */
export const CROP_W_9_16 = (1080 * 9) / 16 / 1920;

export function interpX(kfs: Array<{ t: number; x: number }>, t: number): number {
  if (t <= kfs[0].t) return kfs[0].x;
  for (let i = 1; i < kfs.length; i++) {
    if (kfs[i].t >= t) {
      const a = kfs[i - 1];
      const b = kfs[i];
      const u = b.t === a.t ? 1 : (t - a.t) / (b.t - a.t);
      return a.x + (b.x - a.x) * u;
    }
  }
  return kfs[kfs.length - 1].x;
}

export function clampCenter(x: number, w = CROP_W_9_16): number {
  return Math.min(1 - w / 2, Math.max(w / 2, x));
}
