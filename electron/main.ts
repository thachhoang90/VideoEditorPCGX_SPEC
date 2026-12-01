// Electron main process for the Windows portable build.
// The web app (dist/) is served from the privileged scheme app://bundle/ so it
// runs in a secure context exactly like the web version (Workers, WASM,
// WebCodecs). Local videos are served from media://local/<token> with HTTP
// Range support so a project can reopen its source by absolute path.
import { app, BrowserWindow, dialog, ipcMain, net, protocol, safeStorage, shell, type IpcMainInvokeEvent } from 'electron';
import { randomUUID } from 'node:crypto';
import { createReadStream, promises as fsp } from 'node:fs';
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
