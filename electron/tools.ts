// 2.4 — tool manager of the desktop app: FFmpeg, ffprobe (shipped with the
// installer, official gyan.dev "essentials" build, GPL v3) and yt-dlp
// (shipped, then kept up to date in <userData>/bin). Jobs: H.264 proxies of
// videos the app cannot decode, loudness normalisation (−14 LUFS, 2 passes)
// and voice noise reduction of an exported file.
import { app, net, shell, type BrowserWindow } from 'electron';
import { spawn, type ChildProcess } from 'node:child_process';
import { promises as fsp } from 'node:fs';
import path from 'node:path';
import {
  audioPostArgs,
  compareYtdlp,
  DENOISE_FILTER,
  explainFfmpeg,
  loudnormApplyFilter,
  LOUDNESS_CHECK_FILTER,
  parseTruePeak,
  truePeakTrim,
  loudnormMeasureFilter,
  measureArgs,
  parseDuration,
  parseEbur128,
  parseLoudnorm,
  parseProgressSeconds,
  parseToolVersion,
  proxyArgs,
  proxyFileName,
  TOOL_LICENSE,
  TOOL_NAMES,
  toolCandidates,
  exeName,
  type ToolDirs,
  type ToolName,
  type ToolOrigin,
} from './toolsCore';

export interface ToolInfo {
  name: ToolName;
  path: string | null;
  version: string | null;
  origin: ToolOrigin | null;
  license: string;
  sourceUrl: string;
}

type JobResult<T> = ({ ok: true } & T) | { ok: false; code: 'NO_FFMPEG' | 'FAILED' | 'CANCELLED'; message: string; detail?: string };

let getWin: () => BrowserWindow | null = () => null;
let jobProc: ChildProcess | null = null;
let jobCancelled = false;
const cache = new Map<ToolName, ToolInfo>();

export function toolDirs(): ToolDirs {
  const plat = process.platform === 'win32' ? 'win' : process.platform;
  const bundledDir = app.isPackaged ? path.join(process.resourcesPath, 'tools') : path.join(app.getAppPath(), 'build', 'tools', plat);
  return { env: process.env, bundledDir, dataDir: path.join(app.getPath('userData'), 'bin'), platform: process.platform };
}

/** Run a tool; lines of stdout / stderr go to onLine. The job runner keeps the process to cancel it. */
export function run(bin: string, args: string[], opts: { onLine?: (l: string) => void; job?: boolean; env?: Record<string, string>; timeoutMs?: number } = {}): Promise<{ code: number; out: string; err: string }> {
  return new Promise((resolve, reject) => {
    let child: ChildProcess;
    try {
      child = spawn(bin, args, { windowsHide: true, shell: false, env: { ...process.env, PYTHONIOENCODING: 'utf-8', PYTHONUTF8: '1', ...(opts.env ?? {}) } });
    } catch (e) {
      reject(e);
      return;
    }
    if (opts.job) jobProc = child;
    let out = '';
    let err = '';
    const split = (buf: string, chunk: Buffer): string => {
      const parts = (buf + chunk.toString('utf8')).split(/\r?\n|\r/);
      const rest = parts.pop() ?? '';
      for (const l of parts) opts.onLine?.(l);
      return rest;
    };
    let lo = '';
    let le = '';
    child.stdout?.on('data', (c: Buffer) => {
      out += c.toString('utf8');
      lo = split(lo, c);
    });
    child.stderr?.on('data', (c: Buffer) => {
      // keep the log bounded (loudnorm / progress output can be long)
      err = (err + c.toString('utf8')).slice(-200_000);
      le = split(le, c);
    });
    const timer = opts.timeoutMs ? setTimeout(() => child.kill(), opts.timeoutMs) : null;
    child.on('error', (e) => {
      if (timer) clearTimeout(timer);
      reject(e);
    });
    child.on('close', (code) => {
      if (timer) clearTimeout(timer);
      if (jobProc === child) jobProc = null;
      resolve({ code: code ?? -1, out, err });
    });
  });
}

async function exists(p: string): Promise<boolean> {
  return fsp
    .access(p)
    .then(() => true)
    .catch(() => false);
}

/** First working copy of a tool (cached; `fresh` looks again). */
export async function findTool(name: ToolName, fresh = false): Promise<ToolInfo> {
  if (!fresh && cache.has(name)) return cache.get(name)!;
  if (name === 'yt-dlp') await seedYtdlp();
  const lic = TOOL_LICENSE[name];
  let found: ToolInfo = { name, path: null, version: null, origin: null, ...lic };
  for (const c of toolCandidates(name, toolDirs())) {
    if (c.origin !== 'system' && !(await exists(c.path))) continue;
    try {
      const r = await run(c.path, [name === 'yt-dlp' ? '--version' : '-version'], { timeoutMs: 20_000 });
      const version = parseToolVersion(name, `${r.out}\n${r.err}`);
      if (r.code === 0 && version) {
        found = { name, path: c.path, version, origin: c.origin, ...lic };
        break;
      }
    } catch {
      /* next candidate */
    }
  }
  cache.set(name, found);
  return found;
}

export async function toolsStatus(): Promise<{ tools: ToolInfo[]; dataDir: string; edition: 'full' | 'lite'; appVersion: string }> {
  const tools: ToolInfo[] = [];
  for (const n of TOOL_NAMES) tools.push(await findTool(n, true));
  const d = toolDirs();
  const full = !!d.bundledDir && (await exists(path.join(d.bundledDir, exeName('ffmpeg', d.platform))));
  return { tools, dataDir: d.dataDir, edition: full ? 'full' : 'lite', appVersion: app.getVersion() };
}

// ---------------- yt-dlp: shipped copy → data folder, self-update ----------------

/**
 * The installer ships yt-dlp in resources/tools (read-only for updates). It is
 * copied to <userData>/bin on first use, and again when an app update brings
 * a newer one; that copy updates itself (yt-dlp -U).
 */
export async function seedYtdlp(): Promise<void> {
  const d = toolDirs();
  if (!d.bundledDir || d.env.PCGX_YTDLP) return;
  const exe = exeName('yt-dlp', d.platform);
  const src = path.join(d.bundledDir, exe);
  if (!(await exists(src))) return;
  const dst = path.join(d.dataDir, exe);
  if (await exists(dst)) {
    const ver = async (p: string) => {
      const r = await run(p, ['--version'], { timeoutMs: 20_000 }).catch(() => null);
      return r && r.code === 0 ? parseToolVersion('yt-dlp', r.out) : null;
    };
    const [a, b] = [await ver(dst), await ver(src)];
    if (a && compareYtdlp(a, b) >= 0) return;
  }
  await fsp.mkdir(d.dataDir, { recursive: true });
  const tmp = `${dst}.copy`;
  await fsp.copyFile(src, tmp);
  if (d.platform !== 'win32') await fsp.chmod(tmp, 0o755);
  await fsp.rm(dst, { force: true }).catch(() => {});
  await fsp.rename(tmp, dst);
}

/** Latest yt-dlp release (the "latest" link redirects to /tag/<version>). */
export async function latestYtdlp(): Promise<string | null> {
  const res = await net.fetch('https://github.com/yt-dlp/yt-dlp/releases/latest', { method: 'HEAD' });
  const m = /\/tag\/([0-9.]+)/.exec(res.url);
  return m ? m[1] : null;
}

export async function checkYtdlp(): Promise<{ current: string | null; latest: string | null; error?: string }> {
  const cur = await findTool('yt-dlp', true);
  try {
    return { current: cur.version, latest: await latestYtdlp() };
  } catch (e) {
    return { current: cur.version, latest: null, error: `Không kiểm tra được bản mới (${(e as Error).message}).` };
  }
}

/** Update the data-folder copy (yt-dlp -U); download it when there is none. */
export async function updateYtdlp(install: () => Promise<{ path: string; version: string }>): Promise<{ ok: boolean; version: string | null; message: string }> {
  const before = await findTool('yt-dlp', true);
  if (before.origin === 'env') return { ok: true, version: before.version, message: 'Đang dùng yt-dlp do biến môi trường chỉ định (chế độ thử).' };
  if (before.origin !== 'data') {
    try {
      const t = await install();
      cache.delete('yt-dlp');
      return { ok: true, version: t.version, message: `Đã tải yt-dlp ${t.version} vào thư mục dữ liệu của app.` };
    } catch (e) {
      return { ok: false, version: before.version, message: (e as Error).message };
    }
  }
  const r = await run(before.path!, ['-U'], { timeoutMs: 180_000 }).catch((e) => ({ code: -1, out: '', err: String(e) }));
  const after = await findTool('yt-dlp', true);
  if (r.code !== 0) return { ok: false, version: after.version, message: `yt-dlp -U báo lỗi: ${(r.err || r.out).trim().split(/\r?\n/).slice(-2).join(' ')}` };
  return {
    ok: true,
    version: after.version,
    message: compareYtdlp(after.version, before.version) > 0 ? `Đã cập nhật yt-dlp ${before.version} → ${after.version}.` : `yt-dlp ${after.version} đã là bản mới nhất.`,
  };
}

/** At start-up (quietly): copy the shipped yt-dlp, and update it at most once a week. */
export async function autoUpdateYtdlp(): Promise<void> {
  if (process.env.PCGX_YTDLP || process.env.PCGX_NO_AUTO_UPDATE) return;
  try {
    await seedYtdlp();
    const t = await findTool('yt-dlp', true);
    if (t.origin !== 'data' || !t.path) return;
    const stamp = path.join(toolDirs().dataDir, '.yt-dlp-checked');
    const last = await fsp.stat(stamp).then((s) => s.mtimeMs).catch(() => 0);
    if (Date.now() - last < 7 * 24 * 3600 * 1000) return;
    await fsp.writeFile(stamp, new Date().toISOString());
    await run(t.path, ['-U'], { timeoutMs: 180_000 }).catch(() => null);
    cache.delete('yt-dlp');
  } catch {
    /* next start */
  }
}

// ---------------- FFmpeg jobs ----------------

export function setWindowGetter(fn: () => BrowserWindow | null): void {
  getWin = fn;
}

function progress(job: 'proxy' | 'audio', pct: number, stage?: string): void {
  getWin()?.webContents.send('tools:progress', { job, pct: Math.max(0, Math.min(1, pct)), stage });
}

export function cancelJob(): void {
  jobCancelled = true;
  jobProc?.kill();
  jobProc = null;
}

/** Run one FFmpeg pass reporting progress in [from, to] of the job. */
async function ffPass(ffmpeg: string, args: string[], job: 'proxy' | 'audio', from: number, to: number, stage: string, duration: number | null): Promise<{ code: number; err: string }> {
  let dur = duration;
  progress(job, from, stage);
  const r = await run(ffmpeg, args, {
    job: true,
    onLine: (l) => {
      if (!dur) dur = parseDuration(l);
      const s = parseProgressSeconds(l);
      if (s !== null && dur) progress(job, from + (to - from) * Math.min(1, s / dur), stage);
    },
  });
  return { code: r.code, err: r.err };
}

/** H.264 proxy in <userData>/proxies (reused when the same file asks again). */
export async function makeProxy(input: string): Promise<JobResult<{ path: string; reused: boolean }>> {
  jobCancelled = false;
  const ff = await findTool('ffmpeg');
  if (!ff.path) return { ok: false, code: 'NO_FFMPEG', message: 'Chưa có FFmpeg để tạo bản proxy.' };
  const st = await fsp.stat(input).catch(() => null);
  if (!st?.isFile()) return { ok: false, code: 'FAILED', message: `Không tìm thấy file "${input}".` };
  const dir = path.join(app.getPath('userData'), 'proxies');
  await fsp.mkdir(dir, { recursive: true });
  const out = path.join(dir, proxyFileName(input, st.size, st.mtimeMs));
  if (await exists(out)) return { ok: true, path: out, reused: true };
  const tmp = `${out}.part.mp4`;
  const r = await ffPass(ff.path, proxyArgs(input, tmp), 'proxy', 0, 1, 'Mã hóa H.264', null).catch((e) => ({ code: -1, err: String(e) }));
  if (jobCancelled) {
    await fsp.rm(tmp, { force: true }).catch(() => {});
    return { ok: false, code: 'CANCELLED', message: 'Đã hủy.' };
  }
  if (r.code !== 0) {
    await fsp.rm(tmp, { force: true }).catch(() => {});
    return { ok: false, code: 'FAILED', message: `Không tạo được bản proxy: ${explainFfmpeg(r.err)}`, detail: tailLines(r.err) };
  }
  await fsp.rename(tmp, out);
  return { ok: true, path: out, reused: false };
}

function tailLines(s: string, n = 12): string {
  return s
    .split(/\r?\n/)
    .filter((l) => l.trim() && !/^\s*(frame|fps|stream_|bitrate|total_size|out_time|dup_frames|drop_frames|speed|progress)=/.test(l))
    .slice(-n)
    .join('\n');
}

/**
 * Exported file: loudness → −14 LUFS (pass 1 measures, pass 2 applies with
 * the measured values) and / or voice noise reduction. The picture is
 * copied; the file is replaced only when everything worked.
 */
export async function audioPost(file: string, opts: { loudnorm: boolean; denoise: boolean; audioBitrate: number }): Promise<JobResult<{ before?: number; after?: number; truePeak?: number }>> {
  if (!/\.(mp4|m4v|mov)$/i.test(file) || !(await exists(file))) return { ok: false, code: 'FAILED', message: 'File xuất không hợp lệ.' };
  return processAudio(file, file, opts);
}

/**
 * 2.4 E (việc 0): the source's own sound processed BEFORE the export (tab
 * Âm thanh → Chuẩn hóa âm lượng / Lọc ồn giọng nói), so it can be heard in
 * the preview. The result is a copy of the video (picture copied as is) with
 * the processed sound, kept in the app's data folder and reused next time;
 * preview and export both read it. The original file is never changed.
 */
export async function audioFxCopy(input: string, opts: { loudnorm: boolean; denoise: boolean }): Promise<JobResult<{ path: string; reused: boolean; before?: number; after?: number; truePeak?: number }>> {
  const st = await fsp.stat(input).catch(() => null);
  if (!st?.isFile()) return { ok: false, code: 'FAILED', message: `Không tìm thấy file "${input}".` };
  if (!opts.loudnorm && !opts.denoise) return { ok: false, code: 'FAILED', message: 'Chưa chọn xử lý nào.' };
  const dir = path.join(app.getPath('userData'), 'proxies');
  await fsp.mkdir(dir, { recursive: true });
  const tag = `${opts.denoise ? 'locon' : ''}${opts.loudnorm ? 'lufs14' : ''}`;
  const out = path.join(dir, proxyFileName(input, st.size, st.mtimeMs).replace(/\.mp4$/i, `.${tag}.mp4`));
  if (await exists(out)) return { ok: true, path: out, reused: true };
  const r = await processAudio(input, out, { ...opts, audioBitrate: 192000 });
  return r.ok ? { ok: true, path: out, reused: false, before: r.before, after: r.after, truePeak: r.truePeak } : r;
}

/** Loudness and / or noise filter on the sound of `input`, written to `output` (may be the same file). */
async function processAudio(input: string, output: string, opts: { loudnorm: boolean; denoise: boolean; audioBitrate: number }): Promise<JobResult<{ before?: number; after?: number; truePeak?: number }>> {
  jobCancelled = false;
  const ff = await findTool('ffmpeg');
  if (!ff.path) return { ok: false, code: 'NO_FFMPEG', message: 'Chưa có FFmpeg để xử lý âm thanh.' };
  const file = input;
  const tmp = `${output.replace(/\.[^.]+$/, '')}.pcgx-audio.mp4`;
  const cancelled = async (): Promise<JobResult<{ before?: number; after?: number; truePeak?: number }>> => {
    await fsp.rm(tmp, { force: true }).catch(() => {});
    return { ok: false, code: 'CANCELLED', message: 'Đã hủy.' };
  };
  try {
    let filter = DENOISE_FILTER;
    let before: number | undefined;
    if (opts.loudnorm) {
      const m = await ffPass(ff.path, measureArgs(file, loudnormMeasureFilter(opts.denoise)), 'audio', 0, 0.4, 'Đo độ to (lượt 1/2)', null);
      if (jobCancelled) return cancelled();
      const measured = m.code === 0 ? parseLoudnorm(m.err) : null;
      if (!measured) return { ok: false, code: 'FAILED', message: `Không đo được độ to: ${explainFfmpeg(m.err)}`, detail: tailLines(m.err) };
      before = Number(measured.input_i);
      filter = loudnormApplyFilter(measured, opts.denoise);
    }
    const w = await ffPass(ff.path, audioPostArgs(file, tmp, filter, opts.audioBitrate), 'audio', opts.loudnorm ? 0.4 : 0, 0.9, opts.loudnorm ? 'Chuẩn hóa (lượt 2/2)' : 'Lọc ồn', null);
    if (jobCancelled) return cancelled();
    if (w.code !== 0) {
      await fsp.rm(tmp, { force: true }).catch(() => {});
      return { ok: false, code: 'FAILED', message: explainFfmpeg(w.err), detail: tailLines(w.err) };
    }
    let after: number | undefined;
    let truePeak: number | undefined;
    if (opts.loudnorm) {
      let c = await ffPass(ff.path, measureArgs(tmp, LOUDNESS_CHECK_FILTER), 'audio', 0.9, 0.95, 'Kiểm tra kết quả', null);
      if (jobCancelled) return cancelled();
      after = parseEbur128(c.err) ?? undefined;
      truePeak = parseTruePeak(c.err) ?? undefined;
      const trim = truePeakTrim(truePeak);
      if (trim < 0) {
        // 2.4 D: the encoded sound peaks above −1 dBTP (loud sound effects): encode it again a little lower
        const w2 = await ffPass(ff.path, audioPostArgs(file, tmp, `${filter},volume=${trim}dB`, opts.audioBitrate), 'audio', 0.95, 0.98, 'Giới hạn đỉnh −1 dBTP', null);
        if (jobCancelled) return cancelled();
        if (w2.code !== 0) {
          await fsp.rm(tmp, { force: true }).catch(() => {});
          return { ok: false, code: 'FAILED', message: explainFfmpeg(w2.err), detail: tailLines(w2.err) };
        }
        c = await ffPass(ff.path, measureArgs(tmp, LOUDNESS_CHECK_FILTER), 'audio', 0.98, 1, 'Kiểm tra kết quả', null);
        if (jobCancelled) return cancelled();
        after = parseEbur128(c.err) ?? undefined;
        truePeak = parseTruePeak(c.err) ?? undefined;
      }
    }
    await fsp.rename(tmp, output);
    progress('audio', 1);
    return { ok: true, before, after, truePeak };
  } catch (e) {
    await fsp.rm(tmp, { force: true }).catch(() => {});
    return { ok: false, code: 'FAILED', message: (e as Error).message };
  }
}

export function openToolsFolder(): Promise<string> {
  const dir = toolDirs().dataDir;
  return fsp.mkdir(dir, { recursive: true }).then(() => shell.openPath(dir));
}
