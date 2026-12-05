// Electron main process (Windows installer + portable build; 2.4: tools and updates).
// The web app (dist/) is served from the privileged scheme app://bundle/ so it
// runs in a secure context exactly like the web version (Workers, WASM,
// WebCodecs). Local videos are served from media://local/<token> with HTTP
// Range support so a project can reopen its source by absolute path.
import { app, BrowserWindow, dialog, ipcMain, net, protocol, safeStorage, screen, shell, type IpcMainInvokeEvent } from 'electron';
import { randomUUID } from 'node:crypto';
import { spawn, type ChildProcess } from 'node:child_process';
import { createReadStream, promises as fsp } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import { explainYtdlp, logTail as tail, supportsJsRuntimes } from './ytdlp';
import { audioFxCopy, audioPost, autoUpdateYtdlp, cancelJob, checkYtdlp, findTool as findBundledTool, makeProxy, openToolsFolder, seedYtdlp, setWindowGetter, toolsStatus, updateYtdlp } from './tools';
import { YT_MERGED_FORMAT, ytdlpMergeArgs } from './toolsCore';
import { fitWindow } from './windowFit';
import { checkUpdate, downloadUpdate, initUpdater, installUpdate, updateState } from './updater';
import { gfxClose, gfxCloseAll, gfxFrame, gfxOpen, type GfxOpenArgs } from './graphics';

protocol.registerSchemesAsPrivileged([
  { scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true, codeCache: true } },
  { scheme: 'media', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true } },
]);

const DIST = path.join(__dirname, '..', 'dist');
const APP_ORIGIN = 'app://bundle';
const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.wasm': 'application/wasm',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.tflite': 'application/octet-stream',
  '.mp4': 'video/mp4',
  '.m4v': 'video/mp4',
  '.mov': 'video/quicktime',
  '.mkv': 'video/x-matroska',
  '.webm': 'video/webm',
  '.m4a': 'audio/mp4',
  '.mp3': 'audio/mpeg',
  '.opus': 'audio/ogg',
};

function mimeOf(file: string): string {
  return MIME[path.extname(file).toLowerCase()] ?? 'application/octet-stream';
}

// ---------------- protocols ----------------

const mediaFiles = new Map<string, string>();

async function serveApp(req: Request): Promise<Response> {
  const url = new URL(req.url);
  let rel = decodeURIComponent(url.pathname);
  if (rel === '/' || rel === '') rel = '/index.html';
  const full = path.normalize(path.join(DIST, rel));
  if (!full.startsWith(DIST)) return new Response('Forbidden', { status: 403 });
  try {
    const data = await fsp.readFile(full);
    return new Response(data, { headers: { 'content-type': mimeOf(full) } });
  } catch {
    return new Response('Not found', { status: 404 });
  }
}

async function serveMedia(req: Request): Promise<Response> {
  const url = new URL(req.url);
  const file = mediaFiles.get(url.pathname.replace(/^\//, ''));
  if (!file) return new Response('Not found', { status: 404 });
  let size: number;
  try {
    size = (await fsp.stat(file)).size;
  } catch {
    return new Response('Not found', { status: 404 });
  }
  const base: Record<string, string> = {
    'Accept-Ranges': 'bytes',
    'Content-Type': mimeOf(file),
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Expose-Headers': 'Content-Range, Content-Length, Accept-Ranges',
  };
  const range = req.headers.get('range');
  let start = 0;
  let end = size - 1;
  let status = 200;
  if (range) {
    const m = /bytes=(\d*)-(\d*)/.exec(range);
    if (!m) return new Response(null, { status: 416, headers: { ...base, 'Content-Range': `bytes */${size}` } });
    if (m[1] === '' && m[2] !== '') {
      start = Math.max(0, size - Number(m[2]));
    } else {
      start = Number(m[1] || 0);
      if (m[2] !== '') end = Math.min(size - 1, Number(m[2]));
    }
    if (start >= size || start > end) return new Response(null, { status: 416, headers: { ...base, 'Content-Range': `bytes */${size}` } });
    status = 206;
    base['Content-Range'] = `bytes ${start}-${end}/${size}`;
  }
  base['Content-Length'] = String(end - start + 1);
  if (req.method === 'HEAD') return new Response(null, { status, headers: base });
  const stream = Readable.toWeb(createReadStream(file, { start, end })) as unknown as ReadableStream;
  return new Response(stream, { status, headers: base });
}

// ---------------- window ----------------

let win: BrowserWindow | null = null;
let allowClose = false;

function createWindow(): void {
  const fit = fitWindow(screen.getPrimaryDisplay().workAreaSize);
  win = new BrowserWindow({
    width: fit.width,
    height: fit.height,
    minWidth: fit.minWidth,
    minHeight: fit.minHeight,
    center: true,
    backgroundColor: '#0d0e12',
    title: 'Video Editor PCGX - thsky',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
    },
  });
  if (fit.maximize) win.maximize();
  win.loadURL(`${APP_ORIGIN}/index.html`);
  // External links open in the system browser.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/.test(url)) void shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e, url) => {
    if (!url.startsWith(APP_ORIGIN)) e.preventDefault();
  });
  // Let the renderer autosave before the window closes.
  win.on('close', (e) => {
    if (allowClose || !win) return;
    e.preventDefault();
    win.webContents.send('app:before-close');
    setTimeout(() => {
      allowClose = true;
      win?.close();
    }, 4000);
  });
  win.on('closed', () => {
    win = null;
    // hidden graphics windows of an export must not keep the app alive
    gfxCloseAll();
  });
}

// ---------------- IPC ----------------

function trusted(e: IpcMainInvokeEvent): boolean {
  return !!e.senderFrame && e.senderFrame.url.startsWith(APP_ORIGIN);
}

function handle(channel: string, fn: (...args: any[]) => unknown): void {
  ipcMain.handle(channel, (e, ...args) => {
    if (!trusted(e)) throw new Error('Untrusted sender');
    return fn(...args);
  });
}

const writers = new Map<number, fsp.FileHandle>();
let writerSeq = 0;
const httpAborts = new Map<string, AbortController>();

function secretsFile(): string {
  return path.join(app.getPath('userData'), 'secrets.json');
}

async function readSecrets(): Promise<Record<string, string>> {
  try {
    return JSON.parse(await fsp.readFile(secretsFile(), 'utf8'));
  } catch {
    return {};
  }
}

function registerIpc(): void {
  handle('dialog:save', async (opts: { defaultPath?: string; filters?: Electron.FileFilter[] }) => {
    const r = await dialog.showSaveDialog(win!, { defaultPath: opts?.defaultPath, filters: opts?.filters });
    return r.canceled ? null : r.filePath ?? null;
  });
  handle('dialog:open', async (opts: { filters?: Electron.FileFilter[] }) => {
    const r = await dialog.showOpenDialog(win!, { properties: ['openFile'], filters: opts?.filters });
    return r.canceled ? null : r.filePaths[0] ?? null;
  });
  handle('file:openWrite', async (p: string) => {
    const fh = await fsp.open(p, 'w');
    const id = ++writerSeq;
    writers.set(id, fh);
    return id;
  });
  handle('file:write', async (id: number, position: number, data: Uint8Array) => {
    const fh = writers.get(id);
    if (!fh) throw new Error('File not open');
    await fh.write(data, 0, data.byteLength, position);
  });
  handle('file:closeWrite', async (id: number) => {
    const fh = writers.get(id);
    writers.delete(id);
    await fh?.close();
  });
  handle('file:abortWrite', async (id: number, p: string) => {
    const fh = writers.get(id);
    writers.delete(id);
    await fh?.close().catch(() => {});
    await fsp.unlink(p).catch(() => {});
  });
  handle('file:readText', (p: string) => fsp.readFile(p, 'utf8'));
  handle('file:writeText', (p: string, text: string) => fsp.writeFile(p, text, 'utf8'));
  handle('file:stat', async (p: string) => {
    try {
      const s = await fsp.stat(p);
      return { size: s.size, mtimeMs: s.mtimeMs };
    } catch {
      return null;
    }
  });
  handle('media:register', (p: string) => {
    const token = randomUUID();
    mediaFiles.set(token, p);
    return `media://local/${token}`;
  });
  handle('secret:get', async (name: string) => {
    const all = await readSecrets();
    const v = all[name];
    if (!v) return '';
    try {
      const r = await safeStorage.decryptStringAsync(Buffer.from(v, 'base64'));
      return r.result;
    } catch {
      return '';
    }
  });
  handle('secret:set', async (name: string, value: string) => {
    const all = await readSecrets();
    if (!value) delete all[name];
    else {
      if (!(await safeStorage.isAsyncEncryptionAvailable())) throw new Error('Hệ điều hành không hỗ trợ mã hóa safeStorage');
      all[name] = (await safeStorage.encryptStringAsync(value)).toString('base64');
    }
    await fsp.mkdir(path.dirname(secretsFile()), { recursive: true });
    await fsp.writeFile(secretsFile(), JSON.stringify(all), 'utf8');
  });
  handle('http:request', async (req: {
    id: string;
    url: string;
    method: string;
    headers: Record<string, string>;
    body?: string | ArrayBuffer | { multipart: Array<{ name: string; value?: string; file?: { name: string; type: string; data: ArrayBuffer } }> };
  }) => {
    if (!/^https:\/\/(api\.elevenlabs\.io|generativelanguage\.googleapis\.com)\//.test(req.url)) throw new Error('URL không được phép');
    const ac = new AbortController();
    httpAborts.set(req.id, ac);
    try {
      let body: BodyInit | undefined;
      const headers = { ...req.headers };
      if (typeof req.body === 'string') body = req.body;
      else if (req.body instanceof ArrayBuffer || ArrayBuffer.isView(req.body)) body = Buffer.from(req.body as ArrayBuffer);
      else if (req.body && 'multipart' in req.body) {
        const fd = new FormData();
        for (const p of req.body.multipart) {
          if (p.file) fd.append(p.name, new Blob([p.file.data], { type: p.file.type }), p.file.name);
          else fd.append(p.name, p.value ?? '');
        }
        body = fd;
        delete headers['Content-Type'];
      }
      const res = await net.fetch(req.url, { method: req.method, headers, body, signal: ac.signal });
      const h: Record<string, string> = {};
      res.headers.forEach((v, k) => (h[k] = v));
      return { status: res.status, statusText: res.statusText, headers: h, body: await res.text() };
    } catch (e) {
      if ((e as Error).name === 'AbortError') return { status: 0, statusText: 'aborted', headers: {}, body: '' };
      return { status: 0, statusText: String((e as Error).message ?? e), headers: {}, body: '' };
    } finally {
      httpAborts.delete(req.id);
    }
  });
  handle('http:abort', (id: string) => {
    httpAborts.get(id)?.abort();
  });
  registerStyleIpc();
  registerToolsIpc();
  // 2.4 B: graphics layer of the export (offscreen window, see graphics.ts)
  handle('gfx:open', (a: GfxOpenArgs) => gfxOpen(a));
  handle('gfx:frame', (id: number, t: number) => gfxFrame(Number(id), Number(t)));
  handle('gfx:close', (id: number) => gfxClose(Number(id)));
  ipcMain.on('app:close-ready', () => {
    allowClose = true;
    win?.close();
  });
}

app.whenReady().then(() => {
  protocol.handle('app', serveApp);
  protocol.handle('media', serveMedia);
  registerIpc();
  createWindow();
  setWindowGetter(() => win);
  initUpdater(() => win);
  // the shipped yt-dlp goes to the data folder and keeps itself up to date (weekly)
  setTimeout(() => void autoUpdateYtdlp(), 20_000);
});

app.on('window-all-closed', () => app.quit());
// videos downloaded for "AI học phong cách" never outlive the app
app.on('will-quit', () => {
  for (const d of styleDirs) void fsp.rm(d, { recursive: true, force: true }).catch(() => {});
});

// ---------------- "AI học phong cách": download a YouTube video to a temp folder ----------------
// Uses yt-dlp (open-source command line tool). Order: $PCGX_YTDLP (tests),
// <userData>/bin/yt-dlp(.exe), then yt-dlp on PATH. The video goes to
// <tmp>/pcgx-style-*/ and is deleted right after the analysis (or on quit).
//
// 2.3.8 — what made downloads fail on Windows, and what is done about it:
// - Output in the console code page: yt-dlp is told to write UTF-8 and the
//   file is found by listing the folder (a Vietnamese user name or title no
//   longer breaks "the file path printed by yt-dlp").
// - YouTube now needs a JavaScript runtime to unlock its formats: the app's
//   own Electron binary runs as Node.js for yt-dlp (--js-runtimes node:…).
// - Only a few videos still have a single file with picture + sound and
//   Windows has no ffmpeg to merge two streams: when the single-file format is
//   missing, picture and sound are downloaded as two files and analysed
//   separately (no merge needed).
// - An old yt-dlp is updated once (bundled copy) and the download retried.
// - Errors are explained in Vietnamese, with the last lines of the log.

const styleDirs = new Set<string>();
let styleProc: ChildProcess | null = null;
let styleCancelled = false;
const YTDLP_NAME = process.platform === 'win32' ? 'yt-dlp.exe' : 'yt-dlp';

function bundledTool(): string {
  return path.join(app.getPath('userData'), 'bin', YTDLP_NAME);
}

const TOOL_ENV = { PYTHONIOENCODING: 'utf-8', PYTHONUTF8: '1' };

function runTool(bin: string, args: string[], onLine?: (l: string) => void, extraEnv: Record<string, string> = {}): Promise<{ code: number; out: string; err: string }> {
  return new Promise((resolve, reject) => {
    let out = '';
    let err = '';
    let child: ChildProcess;
    try {
      child = spawn(bin, args, { windowsHide: true, shell: false, env: { ...process.env, ...TOOL_ENV, ...extraEnv } });
    } catch (e) {
      reject(e);
      return;
    }
    styleProc = child;
    const lines = (buf: string, chunk: Buffer) => {
      const text = buf + chunk.toString('utf8');
      const parts = text.split(/\r?\n|\r/);
      const rest = parts.pop() ?? '';
      for (const l of parts) onLine?.(l);
      return rest;
    };
    let lo = '';
    let le = '';
    child.stdout?.on('data', (c: Buffer) => {
      out += c.toString('utf8');
      lo = lines(lo, c);
    });
    child.stderr?.on('data', (c: Buffer) => {
      err += c.toString('utf8');
      le = lines(le, c);
    });
    child.on('error', reject);
    child.on('close', (code) => {
      if (styleProc === child) styleProc = null;
      resolve({ code: code ?? -1, out, err });
    });
  });
}

async function findTool(): Promise<{ path: string; version: string; bundled: boolean } | null> {
  // 2.4: the installer ships yt-dlp; copy it to the data folder (where it can update itself)
  await seedYtdlp().catch(() => {});
  const candidates = [process.env.PCGX_YTDLP, bundledTool(), 'yt-dlp'].filter((x): x is string => !!x);
  for (const c of candidates) {
    try {
      if (c !== 'yt-dlp') await fsp.access(c);
      const r = await runTool(c, ['--version']);
      if (r.code === 0) return { path: c, version: r.out.trim().split(/\s+/)[0] ?? '', bundled: c === bundledTool() };
    } catch {
      /* try next */
    }
  }
  return null;
}

let nodeRuntime: string | null | undefined;
/** The app's own Electron binary running as Node.js (ELECTRON_RUN_AS_NODE), if it answers like Node ≥ 20. */
async function electronAsNode(): Promise<string | null> {
  if (nodeRuntime !== undefined) return nodeRuntime;
  nodeRuntime = null;
  try {
    const r = await runTool(process.execPath, ['--version'], undefined, { ELECTRON_RUN_AS_NODE: '1' });
    const m = /^v(\d+)\./.exec(r.out.trim());
    if (r.code === 0 && m && Number(m[1]) >= 20) nodeRuntime = process.execPath;
  } catch {
    nodeRuntime = null;
  }
  return nodeRuntime;
}

function youtubeUrl(raw: string): string {
  let u: URL;
  try {
    u = new URL(String(raw).trim());
  } catch {
    throw new Error('Link không hợp lệ.');
  }
  const host = u.hostname.replace(/^www\.|^m\.|^music\./, '');
  if (u.protocol !== 'https:' && u.protocol !== 'http:') throw new Error('Link phải bắt đầu bằng https://');
  if (!['youtube.com', 'youtu.be', 'youtube-nocookie.com'].includes(host)) throw new Error('Chỉ hỗ trợ link YouTube (youtube.com, youtu.be).');
  return u.toString();
}

async function listDownloads(dir: string, prefix: string): Promise<string | null> {
  const names = await fsp.readdir(dir).catch(() => [] as string[]);
  const files = names.filter((n) => n.startsWith(`${prefix}.`) && !/\.(part|ytdl|temp|json)$/i.test(n));
  let best: { p: string; size: number } | null = null;
  for (const n of files) {
    const p = path.join(dir, n);
    const st = await fsp.stat(p).catch(() => null);
    if (st && st.isFile() && st.size > 0 && (!best || st.size > best.size)) best = { p, size: st.size };
  }
  return best?.p ?? null;
}

interface FetchResult {
  ok: boolean;
  file?: string;
  title?: string;
  /** Command line + what yt-dlp printed. */
  log: string;
  /** Only what yt-dlp printed. */
  output: string;
}

/** One yt-dlp run: format selector → <dir>/<prefix>.<ext>. */
async function fetchOnce(tool: string, url: string, dir: string, format: string, prefix: string, js: string | null, progress: (p: number) => void, extra: string[] = []): Promise<FetchResult> {
  const args = [
    ...extra,
    '--no-playlist',
    '--no-part',
    '--no-mtime',
    '--newline',
    '--encoding',
    'utf-8',
    ...(js ? ['--js-runtimes', `node:${js}`] : []),
    '-f',
    format,
    '-P',
    dir,
    '-o',
    `${prefix}.%(ext)s`,
    '--no-simulate',
    '--print',
    'title',
    url,
  ];
  let log = `$ yt-dlp ${args.map((a) => (/\s/.test(a) ? `"${a}"` : a)).join(' ')}\n`;
  const r = await runTool(
    tool,
    args,
    (line) => {
      const m = /\[download\]\s+([\d.]+)%/.exec(line);
      if (m) progress(Number(m[1]) / 100);
    },
    js ? { ELECTRON_RUN_AS_NODE: '1' } : {},
  );
  const output = `${r.out}\n${r.err}`;
  log += `${output}\n(mã thoát ${r.code})`;
  if (styleCancelled) return { ok: false, log: `${log}\nĐã hủy.`, output };
  const file = await listDownloads(dir, prefix);
  if (r.code !== 0 || !file) return { ok: false, log, output };
  const title = r.out
    .split(/\r?\n/)
    .map((x) => x.trim())
    .find((x) => x && !x.startsWith('[') && !x.startsWith(dir) && !/^(WARNING|ERROR)/.test(x));
  return { ok: true, file, title, log, output };
}

type DownloadResult =
  | { ok: true; dir: string; path: string; audioPath?: string; title: string; notes: string[]; merged?: boolean }
  | { ok: false; code: 'NO_TOOL' | 'FAILED' | 'CANCELLED'; message: string; detail?: string; canUpdate?: boolean };

async function downloadYoutube(rawUrl: string): Promise<DownloadResult> {
  styleCancelled = false;
  const url = youtubeUrl(rawUrl);
  let tool = await findTool();
  if (!tool) return { ok: false, code: 'NO_TOOL', message: 'Chưa có công cụ tải video yt-dlp.' };
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'pcgx-style-'));
  styleDirs.add(dir);
  const send = (p: number) => win?.webContents.send('style:progress', { pct: Math.max(0, Math.min(1, p)) });
  const logs: string[] = [];
  const notes: string[] = [];
  const fail = async (code: 'FAILED' | 'CANCELLED'): Promise<DownloadResult> => {
    await fsp.rm(dir, { recursive: true, force: true }).catch(() => {});
    styleDirs.delete(dir);
    const all = logs.join('\n\n');
    if (code === 'CANCELLED') return { ok: false, code, message: 'Đã hủy tải video.' };
    return { ok: false, code, message: explainYtdlp(all), detail: tail(all, 30), canUpdate: true };
  };
  const clearDir = async () => {
    for (const n of await fsp.readdir(dir).catch(() => [] as string[])) await fsp.rm(path.join(dir, n), { force: true, recursive: true }).catch(() => {});
  };
  const attempt = async (): Promise<DownloadResult | null> => {
    const js = supportsJsRuntimes(tool!.version) ? await electronAsNode() : null;
    // 0. 2.4: with FFmpeg (shipped with the installer): best picture + best
    //    sound (up to 1080p), merged into one MP4
    const ff = await findBundledTool('ffmpeg');
    if (ff.path) {
      const m = await fetchOnce(tool!.path, url, dir, YT_MERGED_FORMAT, 'video', js, send, ytdlpMergeArgs(ff.path));
      logs.push(m.log);
      if (styleCancelled) return fail('CANCELLED');
      if (m.ok) return { ok: true, dir, path: m.file!, title: m.title ?? '', notes, merged: true };
      await clearDir();
    }
    // 1. one file with picture + sound (≤ 720p is plenty for measuring)
    const single = 'b[ext=mp4][height<=720]/b[height<=720]/b[ext=mp4]/b';
    let r = await fetchOnce(tool!.path, url, dir, single, 'video', js, send);
    logs.push(r.log);
    if (!r.ok && js && !styleCancelled && /js.?runtime|javascript|\bjsc\b|\bejs\b|\bnode\b/i.test(r.output)) {
      // the runtime itself may be the problem: try once without it
      await clearDir();
      r = await fetchOnce(tool!.path, url, dir, single, 'video', null, send);
      logs.push(r.log);
    }
    if (styleCancelled) return fail('CANCELLED');
    if (r.ok) return { ok: true, dir, path: r.file!, title: r.title ?? '', notes };
    // 2. picture and sound as two files (no ffmpeg needed to merge)
    await clearDir();
    const v = await fetchOnce(tool!.path, url, dir, 'bv*[height<=720][vcodec^=avc1]/bv*[height<=720][ext=mp4]/bv*[height<=720]/bv*', 'video', js, (p) => send(p * 0.8));
    logs.push(v.log);
    if (styleCancelled) return fail('CANCELLED');
    if (!v.ok) return null;
    const a = await fetchOnce(tool!.path, url, dir, 'ba[ext=m4a]/ba', 'audio', js, (p) => send(0.8 + p * 0.2));
    logs.push(a.log);
    if (styleCancelled) return fail('CANCELLED');
    if (!a.ok) notes.push('Không tải được phần âm thanh: công thức không có số liệu nhạc nền / âm lượng.');
    return { ok: true, dir, path: v.file!, audioPath: a.ok ? a.file : undefined, title: v.title ?? '', notes };
  };
  let res = await attempt();
  if (!res && tool.bundled && !styleCancelled) {
    // an old yt-dlp is the most common cause: update the app's copy once and retry
    logs.push('--- yt-dlp -U ---');
    const u = await runTool(tool.path, ['-U']).catch((e) => ({ code: -1, out: '', err: String(e) }));
    logs.push(`${u.out}\n${u.err}`);
    const t2 = await findTool();
    if (t2) {
      tool = t2;
      await clearDir();
      res = await attempt();
    }
  }
  if (res) return res;
  return fail(styleCancelled ? 'CANCELLED' : 'FAILED');
}

async function installTool(): Promise<{ path: string; version: string }> {
  const url = `https://github.com/yt-dlp/yt-dlp/releases/latest/download/${YTDLP_NAME}`;
  const res = await net.fetch(url);
  if (!res.ok) throw new Error(`Không tải được yt-dlp (HTTP ${res.status}).`);
  const buf = Buffer.from(await res.arrayBuffer());
  // a proxy / captive portal answering with a web page is not the tool
  if (buf.length < 1_000_000 || buf.subarray(0, 64).toString('utf8').trimStart().startsWith('<')) throw new Error('File tải về không phải yt-dlp (mạng trả về trang web). Kiểm tra mạng rồi thử lại.');
  const target = bundledTool();
  await fsp.mkdir(path.dirname(target), { recursive: true });
  const tmp = `${target}.download`;
  await fsp.writeFile(tmp, buf);
  if (process.platform !== 'win32') await fsp.chmod(tmp, 0o755);
  await fsp.rm(target, { force: true }).catch(() => {});
  await fsp.rename(tmp, target);
  const t = await findTool();
  if (!t) throw new Error('Đã tải yt-dlp nhưng không chạy được (phần mềm diệt virus có thể đã chặn).');
  return t;
}

// ---------------- 2.4: tools (FFmpeg, ffprobe, yt-dlp) and app updates ----------------

function registerToolsIpc(): void {
  handle('tools:status', () => toolsStatus());
  handle('tools:checkYtdlp', () => checkYtdlp());
  handle('tools:updateYtdlp', () => updateYtdlp(installTool));
  handle('tools:openFolder', async () => {
    await openToolsFolder();
  });
  handle('tools:cancel', () => cancelJob());
  handle('tools:proxy', (input: string) => makeProxy(String(input)));
  handle('shell:showItemInFolder', async (file: string) => {
    // only files that exist (the exported video): never a URL or a command
    const f = String(file);
    const st = path.isAbsolute(f) ? await fsp.stat(f).catch(() => null) : null;
    if (st?.isFile()) shell.showItemInFolder(f);
  });
  handle('tools:audioFxCopy', (file: string, opts: { loudnorm: boolean; denoise: boolean }) => audioFxCopy(String(file), { loudnorm: !!opts?.loudnorm, denoise: !!opts?.denoise }));
  handle('tools:audioPost', (file: string, opts: { loudnorm: boolean; denoise: boolean; audioBitrate: number }) =>
    audioPost(String(file), { loudnorm: !!opts?.loudnorm, denoise: !!opts?.denoise, audioBitrate: Number(opts?.audioBitrate) || 192000 }),
  );
  handle('update:state', () => updateState());
  handle('update:check', () => checkUpdate(false));
  handle('update:download', () => downloadUpdate());
  handle('update:install', () => installUpdate());
  handle('shell:openExternal', async (url: string) => {
    // only web pages (licences, sources, the release page)
    if (!/^https:\/\/[\w.-]+(\/|$)/.test(String(url))) throw new Error('URL không hợp lệ');
    await shell.openExternal(String(url));
  });
}

function registerStyleIpc(): void {
  handle('style:tool', () => findTool());
  handle('style:installTool', () => installTool());
  /** Fresh copy of yt-dlp: self-update the app's copy, or download it again. */
  handle('style:updateTool', async () => {
    const t = await findTool();
    if (t?.bundled) {
      const r = await runTool(t.path, ['-U']).catch(() => ({ code: -1, out: '', err: '' }));
      const after = await findTool();
      if (r.code === 0 && after) return after;
    }
    if (t && !t.bundled && t.path !== bundledTool() && process.env.PCGX_YTDLP) return t; // tests: fake tool
    return installTool();
  });
  handle('style:download', (rawUrl: string) => downloadYoutube(rawUrl));
  handle('style:cancel', () => {
    styleCancelled = true;
    styleProc?.kill();
    styleProc = null;
  });
  handle('style:cleanup', async (dir: string) => {
    // only our own temp folders can be removed
    const full = path.resolve(String(dir));
    if (path.dirname(full) !== path.resolve(os.tmpdir()) || !path.basename(full).startsWith('pcgx-style-')) throw new Error('Thư mục không hợp lệ');
    await fsp.rm(full, { recursive: true, force: true });
    styleDirs.delete(full);
    return true;
  });
}
