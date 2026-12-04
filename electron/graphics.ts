// 2.4 B — graphics layer of the desktop export (plan §5.2, approach A).
//
// An offscreen, transparent, hidden window runs the same graphics runtime as
// the preview iframe (src/graphics/runtime). For each output frame that has
// graphics, the export seeks it to timeline time t and keeps the first
// offscreen "paint" whose marker row (1 px below the picture, its colour = the
// seek number) shows this seek — the spike (scripts/spike-html-capture.cjs)
// found that waiting two animation frames is not enough on its own. The
// picture is cropped to its non-transparent box and sent back as BGRA with
// premultiplied alpha; the export worker converts and draws it.
//
// Why approach A (offscreen "paint" event) and not capturePage / an external
// renderer: the spike measured 40–43 frames/s with "paint" against 19–24 with
// capturePage at 1080×1920 on a 4-vCPU machine without GPU, byte-identical for
// the same t, with correct alpha; nothing more to install.
//
// The window is locked down: own in-memory session, every request other than
// data:/blob: refused, no permissions, no navigation, no new windows, no
// preload, sandboxed. The page is the app's own runtime; the user's text only
// reaches it as data (textContent), and templates are checked by the app
// (no script, no external URL) before they get here.
import { BrowserWindow, session, type NativeImage } from 'electron';

export interface GfxOpenArgs {
  html: string;
  scene: unknown;
  /** SceneFont[] with base64 data */
  fonts: unknown;
  width: number;
  height: number;
}

export interface GfxFrame {
  x: number;
  y: number;
  w: number;
  h: number;
  /** BGRA, premultiplied alpha, w × h */
  data: Uint8Array;
}

export interface GfxStats {
  frames: number;
  empty: number;
  /** 2.4 C: frames answered "same" (layer unchanged, no paint waited for). */
  reused: number;
  retries: number;
  ms: number;
  scale: number;
}

interface Job {
  win: BrowserWindow;
  w: number;
  h: number;
  /** device pixels per CSS pixel (1, or 2 when the window had to be smaller than the picture) */
  scale: number;
  seq: number;
  want: number;
  waiting: ((img: NativeImage) => void) | null;
  queue: Promise<unknown>;
  /** A frame was sent to the export since the window opened ("same" needs one). */
  delivered: boolean;
  stats: GfxStats;
}

const PARTITION = 'pcgx-graphics-export';
const jobs = new Map<number, Job>();
let nextId = 1;
let locked = false;

function lockedSession() {
  const s = session.fromPartition(PARTITION, { cache: false });
  if (!locked) {
    locked = true;
    s.webRequest.onBeforeRequest((d, cb) => cb({ cancel: !/^(data|blob|about):/i.test(d.url) }));
    s.setPermissionRequestHandler((_wc, _p, cb) => cb(false));
    s.setPermissionCheckHandler(() => false);
  }
  return s;
}

function makeWindow(cssW: number, cssH: number, scale: number): BrowserWindow {
  const win = new BrowserWindow({
    show: false,
    width: cssW,
    height: cssH + 1,
    useContentSize: true,
    enableLargerThanScreen: true,
    frame: false,
    transparent: true,
    backgroundColor: '#00000000',
    skipTaskbar: true,
    webPreferences: {
      offscreen: { deviceScaleFactor: scale },
      backgroundThrottling: false,
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      session: lockedSession(),
      spellcheck: false,
    },
  });
  win.setContentSize(cssW, cssH + 1);
  win.webContents.setFrameRate(240);
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  return win;
}

/** Marker number painted in the row below the picture (device px). */
function markerOf(bmp: Buffer, size: { width: number; height: number }, job: Job): number {
  const y = Math.min(size.height - 1, job.h + Math.floor(job.scale / 2));
  const x = Math.min(size.width - 1, 2 * job.scale);
  const i = (y * size.width + x) * 4;
  return (bmp[i + 2] << 16) | (bmp[i + 1] << 8) | bmp[i];
}

/** Non-transparent box of the picture, copied out (null = nothing drawn). */
function crop(bmp: Buffer, stride: number, w: number, h: number): GfxFrame | null {
  const px = new Uint32Array(bmp.buffer, bmp.byteOffset, (bmp.byteLength >> 2) | 0);
  const rowEmpty = (y: number) => {
    const o = y * stride;
    for (let x = 0; x < w; x++) if (px[o + x] >>> 24) return false;
    return true;
  };
  let top = 0;
  while (top < h && rowEmpty(top)) top++;
  if (top === h) return null;
  let bottom = h - 1;
  while (bottom > top && rowEmpty(bottom)) bottom--;
  let left = w;
  let right = -1;
  for (let y = top; y <= bottom; y++) {
    const o = y * stride;
    for (let x = 0; x < left; x++)
      if (px[o + x] >>> 24) {
        left = x;
        break;
      }
    for (let x = w - 1; x > right; x--)
      if (px[o + x] >>> 24) {
        right = x;
        break;
      }
  }
  const cw = right - left + 1;
  const ch = bottom - top + 1;
  const data = new Uint8Array(cw * ch * 4);
  for (let y = 0; y < ch; y++) {
    const from = ((top + y) * stride + left) * 4;
    data.set(bmp.subarray(from, from + cw * 4), y * cw * 4);
  }
  return { x: left, y: top, w: cw, h: ch, data };
}

async function load(job: Job, a: GfxOpenArgs, cssW: number, cssH: number): Promise<void> {
  const { win } = job;
  win.webContents.on('paint', (_e, _dirty, image) => {
    if (!job.waiting) return;
    const size = image.getSize();
    if (size.width !== job.w || size.height < job.h + job.scale) {
      // the system kept the window smaller than asked: gfxOpen sees the size and retries
      const done = job.waiting;
      job.waiting = null;
      done(image);
      return;
    }
    const bmp = image.toBitmap();
    if (markerOf(bmp, size, job) !== job.want) return;
    const done = job.waiting;
    job.waiting = null;
    done(image);
  });
  await win.loadURL(`data:text/html;charset=utf-8;base64,${Buffer.from(a.html, 'utf8').toString('base64')}`);
  await win.webContents.executeJavaScript(`window.__gfx.load(${JSON.stringify(a.scene)}, ${JSON.stringify(a.fonts)}, ${cssW}, ${cssH})`);
}

/**
 * Seek to t and wait for the matching paint (marker row). 2.4 C: when the
 * page reports the same state as at the previous seek (same animation
 * progress, counters, items), no paint is waited for: "same".
 */
async function frameAt(job: Job, t: number, allowSame = false): Promise<NativeImage | 'same'> {
  job.seq = (job.seq + 1) & 0xffffff || 1;
  job.want = job.seq;
  const image = new Promise<NativeImage>((resolve) => (job.waiting = resolve));
  const r = (await job.win.webContents.executeJavaScript(`window.__gfx.seek(${Number(t)}, ${job.seq}, ${allowSame ? 'false' : 'true'})`)) as { same?: boolean } | null;
  if (r?.same && allowSame) {
    job.waiting = null;
    return 'same';
  }
  job.win.webContents.invalidate();
  for (let tries = 0; ; tries++) {
    const r = await Promise.race([image, new Promise<null>((ok) => setTimeout(() => ok(null), 400))]);
    if (r) return r;
    if (job.win.isDestroyed()) throw new Error('Cửa sổ đồ họa đã đóng');
    if (tries >= 12) {
      job.waiting = null;
      throw new Error(`Không chụp được lớp đồ họa ở giây ${t.toFixed(2)} (cửa sổ ẩn không vẽ lại).`);
    }
    job.stats.retries++;
    job.win.webContents.invalidate();
  }
}

/**
 * Open the capture window for a picture of width × height device px. The
 * first frame checks that the window really has that size; when the system
 * keeps a window smaller than the screen (a vertical 1080×1920 on a 1080p
 * screen), it is opened again at half size with 2 device px per CSS px.
 */
export async function gfxOpen(a: GfxOpenArgs): Promise<{ id: number; scale: number }> {
  const w = Math.round(a.width);
  const h = Math.round(a.height);
  if (!(w > 0 && h > 0 && w <= 4096 && h <= 4096)) throw new Error(`Cỡ khung không hợp lệ: ${a.width}×${a.height}`);
  if (typeof a.html !== 'string' || a.html.length > 1_500_000) throw new Error('Trang đồ họa không hợp lệ');
  const scales = [1, 2, 4].filter((s) => w % s === 0 && h % s === 0);
  let lastSize = '';
  for (const scale of scales) {
    const win = makeWindow(w / scale, h / scale, scale);
    const job: Job = { win, w, h, scale, seq: 0, want: -1, waiting: null, queue: Promise.resolve(), delivered: false, stats: { frames: 0, empty: 0, reused: 0, retries: 0, ms: 0, scale } };
    try {
      await load(job, a, w / scale, h / scale);
      const img = (await frameAt(job, 0)) as NativeImage;
      const size = img.getSize();
      if (size.width === w && size.height >= h + scale) {
        const id = nextId++;
        jobs.set(id, job);
        win.on('closed', () => jobs.delete(id));
        return { id, scale };
      }
      lastSize = `${size.width}×${size.height}`;
    } catch (e) {
      lastSize = (e as Error).message;
    }
    if (!win.isDestroyed()) win.destroy();
  }
  throw new Error(`Không mở được cửa sổ chụp đồ họa cỡ ${w}×${h} (nhận được ${lastSize}).`);
}

/** Graphics at time t, cropped (null = nothing visible). Calls of one job run in order. */
export function gfxFrame(id: number, t: number): Promise<GfxFrame | null | { same: true }> {
  const job = jobs.get(id);
  if (!job) return Promise.reject(new Error('Phiên chụp đồ họa đã đóng'));
  const run = async () => {
    const t0 = performance.now();
    // PCGX_GFX_NO_REUSE: tests measure the export without frame reuse
    const img = await frameAt(job, t, job.delivered && !process.env.PCGX_GFX_NO_REUSE);
    job.delivered = true;
    if (img === 'same') {
      job.stats.frames++;
      job.stats.reused++;
      job.stats.ms += performance.now() - t0;
      return { same: true as const };
    }
    const size = img.getSize();
    if (size.width !== job.w || size.height < job.h + job.scale) throw new Error(`Khung đồ họa sai cỡ: ${size.width}×${size.height}, cần ${job.w}×${job.h}.`);
    const out = crop(img.toBitmap(), size.width, job.w, job.h);
    job.stats.frames++;
    if (!out) job.stats.empty++;
    job.stats.ms += performance.now() - t0;
    return out;
  };
  const p = job.queue.then(run, run);
  job.queue = p.catch(() => undefined);
  return p;
}

export function gfxClose(id: number): GfxStats | null {
  const job = jobs.get(id);
  if (!job) return null;
  jobs.delete(id);
  if (!job.win.isDestroyed()) job.win.destroy();
  return job.stats;
}

export function gfxCloseAll(): void {
  for (const id of [...jobs.keys()]) gfxClose(id);
}
