// 2.4 — pure helpers of the tool manager (FFmpeg, ffprobe, yt-dlp), kept apart
// from Electron so the unit tests can check them.
import { createHash } from 'node:crypto';
import path from 'node:path';

export type ToolName = 'ffmpeg' | 'ffprobe' | 'yt-dlp';
export type ToolOrigin = 'env' | 'bundled' | 'data' | 'system';

export const TOOL_NAMES: ToolName[] = ['ffmpeg', 'ffprobe', 'yt-dlp'];

/** Licence and source of each tool (shown in Cài đặt → Công cụ, recorded in docs/third-party.md). */
export const TOOL_LICENSE: Record<ToolName, { license: string; sourceUrl: string }> = {
  // the copy shipped with the installer: FFmpeg 8.1.1 "essentials" by gyan.dev (see scripts/fetch-tools.mjs)
  ffmpeg: { license: 'GPL v3', sourceUrl: 'https://github.com/FFmpeg/FFmpeg/commit/239f2c733d' },
  ffprobe: { license: 'GPL v3', sourceUrl: 'https://github.com/FFmpeg/FFmpeg/commit/239f2c733d' },
  'yt-dlp': { license: 'Unlicense', sourceUrl: 'https://github.com/yt-dlp/yt-dlp' },
};

export function exeName(name: ToolName, platform: string): string {
  return platform === 'win32' ? `${name}.exe` : name;
}

export function envVar(name: ToolName): string {
  return name === 'yt-dlp' ? 'PCGX_YTDLP' : `PCGX_${name.toUpperCase()}`;
}

export interface ToolDirs {
  env: Record<string, string | undefined>;
  /** Tools shipped with the installer (resources/tools), or null. */
  bundledDir: string | null;
  /** <userData>/bin: yt-dlp updates itself here; a user can put an ffmpeg.exe here (lite build). */
  dataDir: string;
  platform: string;
}

/**
 * Where to look for a tool, in order. FFmpeg / ffprobe: the copy shipped
 * with the app first. yt-dlp: the copy in the data folder first (it is the
 * one that updates itself; the shipped one is copied there on first use).
 */
export function toolCandidates(name: ToolName, d: ToolDirs): Array<{ path: string; origin: ToolOrigin }> {
  const out: Array<{ path: string; origin: ToolOrigin }> = [];
  const env = d.env[envVar(name)];
  if (env) out.push({ path: env, origin: 'env' });
  const exe = exeName(name, d.platform);
  const bundled = d.bundledDir ? { path: path.join(d.bundledDir, exe), origin: 'bundled' as const } : null;
  const data = { path: path.join(d.dataDir, exe), origin: 'data' as const };
  if (name === 'yt-dlp') out.push(data, ...(bundled ? [bundled] : []));
  else out.push(...(bundled ? [bundled] : []), data);
  out.push({ path: name, origin: 'system' });
  return out;
}

/** Version from `ffmpeg -version` / `ffprobe -version` / `yt-dlp --version`. */
export function parseToolVersion(name: ToolName, out: string): string | null {
  if (name === 'yt-dlp') {
    const m = /^\s*(\d{4}\.\d{1,2}\.\d{1,2}(?:\.\d+)?)/.exec(out);
    return m ? m[1] : null;
  }
  const m = new RegExp(`${name} version (\\S+)`).exec(out);
  return m ? m[1] : null;
}

/** Short form for the UI: "8.1.1-essentials_build-www.gyan.dev" → "8.1.1". */
export function shortVersion(v: string | null): string | null {
  if (!v) return v;
  const m = /^n?(\d+(?:\.\d+)*)/.exec(v);
  return m ? m[1] : v;
}

/** yt-dlp versions are dates (2026.11.23, nightly 2026.11.23.123456). */
export function compareYtdlp(a: string | null, b: string | null): number {
  const parts = (v: string | null) => (v ?? '').split('.').map((x) => Number(x) || 0);
  const pa = parts(a);
  const pb = parts(b);
  for (let i = 0; i < Math.max(pa.length, pb.length, 3); i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (d) return Math.sign(d);
  }
  return 0;
}

/** semver-ish compare of app versions (2.4.0 vs 2.4.1-beta.1). */
export function compareAppVersions(a: string, b: string): number {
  const split = (v: string) => {
    const [main, pre] = v.replace(/^v/, '').split('-', 2);
    return { nums: main.split('.').map((x) => Number(x) || 0), pre: pre ?? null };
  };
  const pa = split(a);
  const pb = split(b);
  for (let i = 0; i < 3; i++) {
    const d = (pa.nums[i] ?? 0) - (pb.nums[i] ?? 0);
    if (d) return Math.sign(d);
  }
  if (pa.pre === pb.pre) return 0;
  if (pa.pre === null) return 1;
  if (pb.pre === null) return -1;
  return pa.pre < pb.pre ? -1 : 1;
}

/** "version: 2.4.0" from electron-builder's latest.yml. */
export function parseLatestYml(text: string): string | null {
  const m = /^version:\s*['"]?([0-9][^'"\s]*)/m.exec(text);
  return m ? m[1] : null;
}

// ---------------- FFmpeg jobs ----------------

/** Seconds from a `-progress pipe:1` line (out_time_us / out_time_ms are microseconds), or null. */
export function parseProgressSeconds(line: string): number | null {
  let m = /^out_time_(?:us|ms)=(\d+)/.exec(line.trim());
  if (m) return Number(m[1]) / 1e6;
  m = /^out_time=(\d+):(\d+):(\d+(?:\.\d+)?)/.exec(line.trim());
  if (m) return Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]);
  return null;
}

/** "Duration: 00:01:02.50" printed by ffmpeg for its input. */
export function parseDuration(stderr: string): number | null {
  const m = /Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/.exec(stderr);
  return m ? Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]) : null;
}

/** Name of the proxy of a file: same file (path, size, date) → same proxy, reused. */
export function proxyFileName(input: string, size: number, mtimeMs: number): string {
  const key = createHash('sha1').update(`${path.resolve(input)}|${size}|${Math.round(mtimeMs)}`).digest('hex').slice(0, 16);
  const base = path
    .basename(input)
    .replace(/\.[^.]+$/, '')
    .replace(/[^\p{L}\p{N}_-]+/gu, '_')
    .slice(0, 40);
  return `${base || 'video'}-${key}.proxy.mp4`;
}

/**
 * H.264 proxy of a video the browser engine cannot decode (HEVC, ProRes…):
 * same size (≤ 4K) and frame rate, 8-bit 4:2:0, AAC sound, fast start.
 */
export function proxyArgs(input: string, output: string): string[] {
  return [
    '-hide_banner',
    '-nostats',
    '-y',
    '-i',
    input,
    '-map',
    '0:v:0',
    '-map',
    '0:a:0?',
    '-vf',
    "scale='min(3840,iw)':-2:flags=bicubic,format=yuv420p",
    '-c:v',
    'libx264',
    '-preset',
    'veryfast',
    '-crf',
    '18',
    '-g',
    '60',
    '-c:a',
    'aac',
    '-b:a',
    '192k',
    '-movflags',
    '+faststart',
    '-progress',
    'pipe:1',
    output,
  ];
}

export const LOUDNESS_TARGET = { I: -14, TP: -1.5, LRA: 11 };

/** Voice noise reduction: rumble below 70 Hz off, then FFT denoise that follows the noise floor. */
export const DENOISE_FILTER = 'highpass=f=70,afftdn=nr=12:nf=-50:tn=1';

export interface LoudnormMeasure {
  input_i: string;
  input_tp: string;
  input_lra: string;
  input_thresh: string;
  target_offset: string;
}

function loudnormBase(): string {
  const t = LOUDNESS_TARGET;
  return `loudnorm=I=${t.I}:TP=${t.TP}:LRA=${t.LRA}`;
}

/** Pass 1 of loudnorm: measure (after the noise filter, when there is one). */
export function loudnormMeasureFilter(denoise: boolean): string {
  return `${denoise ? `${DENOISE_FILTER},` : ''}${loudnormBase()}:print_format=json`;
}

/** The JSON block loudnorm prints at the end of pass 1. */
export function parseLoudnorm(stderr: string): LoudnormMeasure | null {
  const blocks = stderr.match(/\{[^{}]*"input_i"[^{}]*\}/g);
  if (!blocks) return null;
  try {
    const j = JSON.parse(blocks[blocks.length - 1]) as Record<string, string>;
    const keys: Array<keyof LoudnormMeasure> = ['input_i', 'input_tp', 'input_lra', 'input_thresh', 'target_offset'];
    if (keys.some((k) => j[k] === undefined || !Number.isFinite(Number(j[k])))) return null;
    return { input_i: j.input_i, input_tp: j.input_tp, input_lra: j.input_lra, input_thresh: j.input_thresh, target_offset: j.target_offset };
  } catch {
    return null;
  }
}

/** Pass 2: apply with the measured values (linear when possible: no pumping). */
export function loudnormApplyFilter(m: LoudnormMeasure, denoise: boolean): string {
  // FFmpeg reads measured_LRA=0 as "not measured" and falls back to the dynamic
  // mode (gain moving over time); a steady sound really measures 0, so keep ≥ 0.1
  const lra = Math.max(0.1, Number(m.input_lra) || 0);
  const f = `${loudnormBase()}:measured_I=${m.input_i}:measured_TP=${m.input_tp}:measured_LRA=${lra}:measured_thresh=${m.input_thresh}:offset=${m.target_offset}:linear=true:print_format=summary`;
  return `${denoise ? `${DENOISE_FILTER},` : ''}${f}`;
}

/** Measure pass (pass 1, or the check of the result): audio only, nothing written. */
export function measureArgs(input: string, filter: string): string[] {
  return ['-hide_banner', '-nostats', '-i', input, '-map', '0:a:0', '-vn', '-af', filter, '-progress', 'pipe:1', '-f', 'null', '-'];
}

/** Rewrite the sound of an exported MP4 (picture copied as is). */
export function audioPostArgs(input: string, output: string, filter: string, audioBitrate: number): string[] {
  return [
    '-hide_banner',
    '-nostats',
    '-y',
    '-i',
    input,
    '-map',
    '0:v?',
    '-map',
    '0:a:0',
    '-c:v',
    'copy',
    '-af',
    filter,
    '-ar',
    '48000',
    '-c:a',
    'aac',
    '-b:a',
    `${Math.round(Math.max(64000, Math.min(320000, audioBitrate)) / 1000)}k`,
    '-movflags',
    '+faststart',
    '-progress',
    'pipe:1',
    output,
  ];
}

/** 2.4 D: highest true peak allowed in the file after the loudness step (dBTP). */
export const TRUE_PEAK_MAX = -1;

/** Check of the result: integrated loudness and true peak (ebur128 oversamples ×4 for the peak). */
export const LOUDNESS_CHECK_FILTER = 'ebur128=peak=true:framelog=quiet';

/** True peak from the summary of ebur128=peak=true ("True peak: / Peak: -1.4 dBFS"); null when absent or silent. */
export function parseTruePeak(stderr: string): number | null {
  const at = stderr.lastIndexOf('Summary:');
  const m = /True peak:\s*Peak:\s*(-?\d+(?:\.\d+)?)\s*dBFS/.exec(at >= 0 ? stderr.slice(at) : stderr);
  return m ? Number(m[1]) : null;
}

/**
 * Gain (dB, ≤ 0) that brings a measured true peak back under TRUE_PEAK_MAX,
 * with 0.2 dB to spare for the AAC encoder; 0 when the peak is already under.
 * (loudnorm aims at −1.5 dBTP, but loud sound effects can still go over
 * once encoded.)
 */
export function truePeakTrim(tp: number | null | undefined): number {
  if (tp === null || tp === undefined || !Number.isFinite(tp) || tp <= TRUE_PEAK_MAX) return 0;
  return Math.round((TRUE_PEAK_MAX - 0.2 - tp) * 100) / 100;
}

/** Integrated loudness from the summary of the ebur128 filter ("I: -14.0 LUFS"). */
export function parseEbur128(stderr: string): number | null {
  const at = stderr.lastIndexOf('Summary:');
  const m = /I:\s*(-?\d+(?:\.\d+)?)\s*LUFS/.exec(at >= 0 ? stderr.slice(at) : stderr);
  return m ? Number(m[1]) : null;
}

/** Vietnamese explanation of an FFmpeg failure. */
export function explainFfmpeg(log: string): string {
  if (/No space left|disk full/i.test(log)) return 'Ổ đĩa đầy: không đủ chỗ ghi file.';
  if (/Permission denied|Access is denied|EACCES|EPERM/i.test(log)) return 'Không có quyền ghi file (file đang mở ở chương trình khác, hoặc thư mục chỉ đọc).';
  if (/does not contain any stream|Output file .* does not contain|matches no streams|Stream map '0:a:0' matches no streams/i.test(log)) return 'File không có luồng âm thanh để xử lý.';
  if (/Invalid data found|moov atom not found|could not find codec parameters/i.test(log)) return 'FFmpeg không đọc được file (file hỏng hoặc chưa ghi xong).';
  if (/ENOENT|not recognized|cannot find|No such file/i.test(log)) return 'Không chạy được FFmpeg (thiếu file hoặc phần mềm diệt virus đã chặn).';
  return 'FFmpeg báo lỗi khi xử lý.';
}

// ---------------- yt-dlp + FFmpeg (YouTube download) ----------------

/**
 * Best picture + best sound, merged by FFmpeg into one MP4. Sorted by
 * resolution up to 1080p (the video is only measured, then deleted), then
 * frame rate, preferring H.264 + AAC when there is a choice.
 */
export const YT_MERGED_FORMAT = 'bv*+ba/b';
export const YT_MERGED_SORT = 'res:1080,fps,vcodec:h264,acodec:aac';

export function ytdlpMergeArgs(ffmpegPath: string): string[] {
  return ['-S', YT_MERGED_SORT, '--merge-output-format', 'mp4', '--ffmpeg-location', ffmpegPath];
}
