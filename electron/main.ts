// Electron main process for the Windows portable build.
// The web app (dist/) is served from the privileged scheme app://bundle/ so it
// runs in a secure context exactly like the web version (Workers, WASM,
// WebCodecs). Local videos are served from media://local/<token> with HTTP
// Range support so a project can reopen its source by absolute path.
import { app, BrowserWindow, dialog, ipcMain, net, protocol, safeStorage, shell, type IpcMainInvokeEvent } from 'electron';
import { randomUUID } from 'node:crypto';
import { spawn, type ChildProcess } from 'node:child_process';
import { createReadStream, promises as fsp } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';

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
  win = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1100,
    minHeight: 680,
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

const styleDirs = new Set<string>();
let styleProc: ChildProcess | null = null;
const YTDLP_NAME = process.platform === 'win32' ? 'yt-dlp.exe' : 'yt-dlp';

function bundledTool(): string {
  return path.join(app.getPath('userData'), 'bin', YTDLP_NAME);
}

function runTool(bin: string, args: string[], onLine?: (l: string) => void): Promise<{ code: number; out: string; err: string }> {
  return new Promise((resolve, reject) => {
    let out = '';
    let err = '';
    let child: ChildProcess;
    try {
      child = spawn(bin, args, { windowsHide: true, shell: false });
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

async function findTool(): Promise<{ path: string; version: string } | null> {
  const candidates = [process.env.PCGX_YTDLP, bundledTool(), 'yt-dlp'].filter((x): x is string => !!x);
  for (const c of candidates) {
    try {
      if (c !== 'yt-dlp') await fsp.access(c);
      const r = await runTool(c, ['--version']);
      if (r.code === 0) return { path: c, version: r.out.trim().split(/\s+/)[0] ?? '' };
    } catch {
      /* try next */
    }
  }
  return null;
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

function registerStyleIpc(): void {
  handle('style:tool', () => findTool());
  handle('style:installTool', async () => {
    const url = `https://github.com/yt-dlp/yt-dlp/releases/latest/download/${YTDLP_NAME}`;
    const res = await net.fetch(url);
    if (!res.ok) throw new Error(`Không tải được yt-dlp (HTTP ${res.status}).`);
    const buf = Buffer.from(await res.arrayBuffer());
    const target = bundledTool();
    await fsp.mkdir(path.dirname(target), { recursive: true });
    await fsp.writeFile(target, buf);
    if (process.platform !== 'win32') await fsp.chmod(target, 0o755);
    const t = await findTool();
    if (!t) throw new Error('Đã tải yt-dlp nhưng không chạy được.');
    return t;
  });
  handle('style:download', async (rawUrl: string) => {
    const url = youtubeUrl(rawUrl);
    const tool = await findTool();
    if (!tool) return { ok: false, code: 'NO_TOOL', message: 'Chưa có công cụ tải video yt-dlp.' };
    const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'pcgx-style-'));
    styleDirs.add(dir);
    const args = [
      '--no-playlist',
      '--no-part',
      '--newline',
      '-f',
      'b[ext=mp4][height<=720]/b[ext=mp4]/b[height<=720]/b',
      '-o',
      path.join(dir, 'video.%(ext)s'),
      '--no-simulate',
      '--print',
      'title',
      '--print',
      'after_move:filepath',
      url,
    ];
    const r = await runTool(tool.path, args, (line) => {
      const m = /\[download\]\s+([\d.]+)%/.exec(line);
      if (m) win?.webContents.send('style:progress', { pct: Number(m[1]) / 100 });
    });
    if (r.code !== 0) {
      await fsp.rm(dir, { recursive: true, force: true }).catch(() => {});
      styleDirs.delete(dir);
      const msg = (r.err.split(/\r?\n/).reverse().find((l) => /ERROR/i.test(l)) ?? r.err.trim().split(/\r?\n/).pop() ?? '').slice(0, 300);
      return { ok: false, code: 'FAILED', message: msg || `yt-dlp lỗi (mã ${r.code}).` };
    }
    const lines = r.out.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    const filePath = [...lines].reverse().find((l) => l.startsWith(dir)) ?? '';
    const title = lines.find((l) => !l.startsWith(dir) && !l.startsWith('[')) ?? '';
    try {
      await fsp.access(filePath);
    } catch {
      return { ok: false, code: 'FAILED', message: 'yt-dlp không báo file đã tải.' };
    }
    return { ok: true, dir, path: filePath, title };
  });
  handle('style:cancel', () => {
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
