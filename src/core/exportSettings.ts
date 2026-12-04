// Output size, bitrate and file name rules (SPEC §8).
import type { AspectSetting, ExportQuality, ExportResolution } from './types';
import { baseCropSize, even } from './crop';

export interface OutputSize {
  width: number;
  height: number;
}

/**
 * Output dimensions.
 * - '720' / '1080': the SHORT side is 720/1080, the other side follows the aspect.
 * - 'source': native pixel size of the crop region at zoom 1 (no pointless upscale).
 */
export function outputSize(
  aspect: Pick<AspectSetting, 'w' | 'h'>,
  resolution: ExportResolution,
  srcW: number,
  srcH: number,
): OutputSize {
  const portrait = aspect.h >= aspect.w;
  if (resolution === 'source') {
    const b = baseCropSize(srcW, srcH, aspect.w, aspect.h);
    return { width: even(b.w), height: even(b.h) };
  }
  const short = resolution === '720' ? 720 : 1080;
  if (portrait) return { width: short, height: even((short * aspect.h) / aspect.w) };
  return { width: even((short * aspect.w) / aspect.h), height: short };
}

/** Bits per pixel per frame for each quality level. */
const BPP: Record<ExportQuality, number> = { light: 0.07, balanced: 0.12, high: 0.2 };
const AUDIO_BPS: Record<ExportQuality, number> = { light: 96_000, balanced: 128_000, high: 192_000 };

export function videoBitrate(size: OutputSize, fps: number, q: ExportQuality): number {
  return Math.round(size.width * size.height * Math.min(fps, 60) * BPP[q]);
}

export function audioBitrate(q: ExportQuality): number {
  return AUDIO_BPS[q];
}

/**
 * Output frame rate. "source": keep the source rate, at most 60. "auto"
 * (default, 2.4 C): at most 30 — a faster source is divided by a whole number
 * (59.94 → 29.97, 60 → 30, 50 → 25, 120 → 30) so motion stays even and the
 * export renders half the frames.
 */
export function outputFps(sourceFps: number, mode: 'auto' | 'source' = 'auto'): number {
  if (!Number.isFinite(sourceFps) || sourceFps <= 0) return 30;
  if (mode === 'source') return Math.min(60, sourceFps);
  if (sourceFps <= 30.5) return sourceFps;
  return sourceFps / Math.ceil(sourceFps / 30.5);
}

/** Snap a measured fps to a common exact rate (e.g. 29.97 → 30000/1001). */
export function normaliseFps(fps: number): number {
  const common = [24000 / 1001, 24, 25, 30000 / 1001, 30, 48, 50, 60000 / 1001, 60, 15, 12, 10];
  let best = 0;
  let bestD = 0.05;
  for (const c of common) {
    const d = Math.abs(c - fps);
    if (d < bestD) {
      bestD = d;
      best = c;
    }
  }
  return best || Math.round(fps * 100) / 100;
}

export function aspectLabel(a: Pick<AspectSetting, 'w' | 'h'>): string {
  return `${trimNum(a.w)}x${trimNum(a.h)}`;
}

function trimNum(n: number): string {
  return Number.isInteger(n) ? String(n) : n.toFixed(2).replace(/\.?0+$/, '');
}

/** Characters not allowed in Windows file names are replaced with "_". */
export function safeFileName(name: string): string {
  const s = name.replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').replace(/\s+/g, ' ').trim();
  return s.length ? s.slice(0, 120) : 'du-an';
}

/** <project name>_<aspect>_<duration>s.mp4 */
export function defaultExportName(projectName: string, aspect: Pick<AspectSetting, 'w' | 'h'>, duration: number): string {
  return `${safeFileName(projectName)}_${aspectLabel(aspect)}_${Math.round(duration)}s.mp4`;
}
