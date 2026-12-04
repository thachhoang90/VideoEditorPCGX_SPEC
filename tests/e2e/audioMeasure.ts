// 2.4 D: sound measurements on exported files (ffmpeg decodes, the maths are here).
import { execFileSync, spawnSync } from 'node:child_process';

/**
 * The file's sound, mono, as float samples. Stereo is averaged ((L + R) / 2:
 * a sound placed equally in both channels keeps its level — ffmpeg's own
 * "-ac 1" adds 3 dB).
 */
export function decodeMono(file: string, rate = 48000): Float32Array {
  const ch = Number(execFileSync('ffprobe', ['-v', 'error', '-select_streams', 'a:0', '-show_entries', 'stream=channels', '-of', 'csv=p=0', file]).toString().trim()) || 1;
  const mix = ch === 2 ? ['-af', 'pan=mono|c0=0.5*c0+0.5*c1'] : ['-ac', '1'];
  const buf = execFileSync('ffmpeg', ['-v', 'error', '-i', file, '-vn', ...mix, '-ar', String(rate), '-f', 'f32le', '-'], { maxBuffer: 1 << 30 });
  return new Float32Array(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
}

/** Amplitude (dBFS) of the tone at f Hz in [t0, t1) (Hann-windowed Goertzel). */
export function toneDb(x: Float32Array, rate: number, f: number, t0: number, t1: number): number {
  const i0 = Math.max(0, Math.round(t0 * rate));
  const i1 = Math.min(x.length, Math.round(t1 * rate));
  const n = i1 - i0;
  const k = (2 * Math.PI * f) / rate;
  const c = 2 * Math.cos(k);
  let s1 = 0;
  let s2 = 0;
  let wsum = 0;
  for (let i = 0; i < n; i++) {
    const w = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (n - 1));
    wsum += w;
    const s0 = x[i0 + i] * w + c * s1 - s2;
    s2 = s1;
    s1 = s0;
  }
  const re = s1 - s2 * Math.cos(k);
  const im = s2 * Math.sin(k);
  const amp = (2 * Math.sqrt(re * re + im * im)) / wsum;
  return 20 * Math.log10(Math.max(1e-9, amp));
}

/** RMS level (dBFS) of [t0, t1). */
export function rmsDb(x: Float32Array, rate: number, t0: number, t1: number): number {
  const i0 = Math.max(0, Math.round(t0 * rate));
  const i1 = Math.min(x.length, Math.round(t1 * rate));
  let s = 0;
  for (let i = i0; i < i1; i++) s += x[i] * x[i];
  return 10 * Math.log10(Math.max(1e-12, s / Math.max(1, i1 - i0)));
}

/** Normalised correlation of two equal-length signals (1 = same shape). */
export function correlation(a: Float32Array, b: Float32Array): number {
  let ab = 0;
  let aa = 0;
  let bb = 0;
  for (let i = 0; i < Math.min(a.length, b.length); i++) {
    ab += a[i] * b[i];
    aa += a[i] * a[i];
    bb += b[i] * b[i];
  }
  return ab / Math.sqrt(Math.max(1e-20, aa * bb));
}

/** Integrated loudness (LUFS) and true peak (dBTP) by the ebur128 filter of ffmpeg. */
export function loudness(file: string): { I: number; TP: number } {
  const r = spawnSync('ffmpeg', ['-hide_banner', '-nostats', '-i', file, '-vn', '-af', 'ebur128=peak=true:framelog=quiet', '-f', 'null', '-'], { encoding: 'utf8' });
  const log = r.stderr.slice(r.stderr.lastIndexOf('Summary:'));
  const I = Number(/I:\s*(-?\d+(?:\.\d+)?)\s*LUFS/.exec(log)?.[1]);
  const TP = Number(/Peak:\s*(-?\d+(?:\.\d+)?|-inf)\s*dBFS/.exec(log)?.[1]);
  return { I, TP };
}
