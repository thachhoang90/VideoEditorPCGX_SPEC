// Aspect ratio presets. Add new presets (e.g. 1:1, 4:5) here; the UI and
// export resolution logic pick them up automatically.
// 2.4 E (việc 0): "Gốc" (the source video's own ratio, the default of a new
// project), then 4:3, 3:4, 16:9, 9:16, then "Tự do".

export interface AspectPreset {
  id: string;
  label: string;
  w: number;
  h: number;
}

export const ASPECT_PRESETS: AspectPreset[] = [
  { id: '4:3', label: '4:3', w: 4, h: 3 },
  { id: '3:4', label: '3:4', w: 3, h: 4 },
  { id: '16:9', label: '16:9', w: 16, h: 9 },
  { id: '9:16', label: '9:16', w: 9, h: 16 },
  // { id: '1:1', label: '1:1', w: 1, h: 1 },
  // { id: '4:5', label: '4:5', w: 4, h: 5 },
];

export const FREE_ASPECT_ID = 'free';
/** The output keeps the source video's ratio (w / h follow the loaded video). */
export const SOURCE_ASPECT_ID = 'source';
/** New projects keep the video's own ratio; 16:9 only until a video is loaded. */
export const DEFAULT_ASPECT = { preset: SOURCE_ASPECT_ID, w: 16, h: 9 } as const;

export function findPreset(id: string): AspectPreset | undefined {
  return ASPECT_PRESETS.find((p) => p.id === id);
}

function gcd(a: number, b: number): number {
  while (b) [a, b] = [b, a % b];
  return a;
}

/**
 * Ratio of a video frame in small whole numbers when it has a common divisor
 * (1920×1080 → 16:9, 1080×1920 → 9:16, 1440×1080 → 4:3); otherwise the
 * pixel size itself (1279×720 stays 1279:720).
 */
export function frameRatio(width: number, height: number): { w: number; h: number } {
  const w = Math.max(1, Math.round(width));
  const h = Math.max(1, Math.round(height));
  const g = gcd(w, h);
  return { w: w / g, h: h / g };
}
