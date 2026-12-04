// Runtime side of the media library (audio / image / 2.4: video files). The
// project only keeps metadata (MediaAsset); the bytes come from: the picked
// File, the IndexedDB cache (same browser; videos only up to
// VIDEO_CACHE_MAX), the embedded data URL (small images) or the absolute
// path (Electron; for a video the browser cannot decode, its H.264 proxy).
// Missing files can be relinked.
import { create } from 'zustand';
import { ALL_FORMATS, AudioSampleSink, BlobSource, Input, UrlSource, VideoSampleSink } from 'mediabunny';
import { sha256Hex } from '../core/bytes';
import type { MediaAsset } from '../core/types';
import { uid } from '../core/timeline';
import { idbGet, idbSet } from '../storage/idb';
import { electron } from '../platform/electron';
import { probeSource, type SourceRef } from './source';
import { AudioAccumulator } from '../core/audioAnalysis';

export interface AssetRuntime {
  status: 'loading' | 'ready' | 'missing' | 'error';
  ref?: SourceRef;
  /** URL usable by <audio>/<img>. */
  url?: string;
  /** Waveform peaks 0..255 at PEAK_RATE values per second (audio). */
  peaks?: Uint8Array;
  /** 2.4 D: level (RMS dB as bytes, see core/audioAnalysis.ts) at LEVEL_RATE values per second (audio): voice-over key of the ducking. */
  levels?: Uint8Array;
  image?: HTMLImageElement;
  /** 2.4: small poster frame of a video (object URL). */
  thumb?: string;
  /** 2.4: the picture comes from the H.264 proxy (the original is not decodable here). */
  proxy?: boolean;
  error?: string;
}

export const PEAK_RATE = 50;
export const LEVEL_RATE = 100;
export const EMBED_MAX_BYTES = 400 * 1024;

export const AUDIO_ACCEPT = 'audio/*,.mp3,.wav,.m4a,.aac,.ogg,.oga,.opus,.flac,.weba';
export const IMAGE_ACCEPT = 'image/png,image/jpeg,image/webp,image/gif,image/bmp,image/svg+xml,.png,.jpg,.jpeg,.webp,.gif,.bmp,.svg';
export const VIDEO_ACCEPT = 'video/*,.mp4,.m4v,.mov,.webm,.mkv';
/** Videos larger than this are not copied into the browser cache (web: relink after a reload). */
export const VIDEO_CACHE_MAX = 300 * 1024 * 1024;

export const useAssets = create<{ map: Record<string, AssetRuntime> }>(() => ({ map: {} }));

function setRuntime(id: string, patch: Partial<AssetRuntime>): void {
  useAssets.setState((s) => ({ map: { ...s.map, [id]: { ...(s.map[id] ?? { status: 'loading' }), ...patch } } }));
}

export function assetRuntime(id: string): AssetRuntime | undefined {
  return useAssets.getState().map[id];
}

export function isAudioFile(f: File): boolean {
  return f.type.startsWith('audio/') || /\.(mp3|wav|m4a|aac|ogg|oga|opus|flac|weba)$/i.test(f.name);
}

export function isImageFile(f: File): boolean {
  return f.type.startsWith('image/') || /\.(png|jpe?g|webp|gif|bmp|svg)$/i.test(f.name);
}

export function isVideoFile(f: File): boolean {
  return f.type.startsWith('video/') || /\.(mp4|m4v|mov|webm|mkv)$/i.test(f.name);
}

function cacheKey(a: { size: number; hash1mb: string }): string {
  return `${a.size}:${a.hash1mb}`;
}

async function hashFile(f: Blob): Promise<string> {
  return sha256Hex(new Uint8Array(await f.slice(0, 1024 * 1024).arrayBuffer()));
}

function inputFor(ref: SourceRef): Input {
  const source = ref.kind === 'file' ? new BlobSource(ref.file) : new UrlSource(ref.url);
  return new Input({ formats: ALL_FORMATS, source });
}

/** Decode the whole audio once: duration + waveform peaks (+ 2.4 D: level curve for the ducking). */
async function analyseAudio(ref: SourceRef): Promise<{ duration: number; peaks: Uint8Array; levels: Uint8Array }> {
  const input = inputFor(ref);
  try {
    const track = await input.getPrimaryAudioTrack();
    if (!track) throw new Error('File không có âm thanh');
    if (!(await track.canDecode())) throw new Error('Trình duyệt không giải mã được định dạng âm thanh này');
    const duration = await input.computeDuration();
    const peaks = new Uint8Array(Math.ceil(duration * PEAK_RATE) + 1);
    const acc = new AudioAccumulator(LEVEL_RATE);
    const sink = new AudioSampleSink(track);
    for await (const s of sink.samples()) {
      try {
        const n = s.numberOfFrames;
        const plane = new Float32Array(n);
        s.copyTo(plane, { planeIndex: 0, format: 'f32-planar' });
        const sr = s.sampleRate;
        acc.push(plane, sr, s.timestamp);
        for (let i = 0; i < n; i += 4) {
          const idx = Math.floor((s.timestamp + i / sr) * PEAK_RATE);
          const v = Math.min(255, Math.round(Math.abs(plane[i]) * 255));
          if (idx >= 0 && idx < peaks.length && v > peaks[idx]) peaks[idx] = v;
        }
      } finally {
        s.close();
      }
    }
    return { duration, peaks, levels: acc.finish(duration).energy };
  } finally {
    input.dispose();
  }
}

/** Poster frame of a video (≈ 1 s in, 192 px wide), or null when it cannot be decoded. */
export async function videoThumb(ref: SourceRef, duration?: number): Promise<string | null> {
  const input = inputFor(ref);
  try {
    const track = await input.getPrimaryVideoTrack();
    if (!track || !(await track.canDecode())) return null;
    const dur = duration ?? (await input.computeDuration());
    const sample = await new VideoSampleSink(track).getSample(Math.min(1, dur / 3));
    if (!sample) return null;
    try {
      const w = 192;
      const h = Math.max(1, Math.round((w * sample.displayHeight) / Math.max(1, sample.displayWidth)));
      const c = new OffscreenCanvas(w, h);
      const ctx = c.getContext('2d')!;
      sample.draw(ctx, 0, 0, w, h);
      return URL.createObjectURL(await c.convertToBlob({ type: 'image/jpeg', quality: 0.75 }));
    } finally {
      sample.close();
    }
  } catch {
    return null;
  } finally {
    input.dispose();
  }
}

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Không đọc được ảnh'));
    img.src = url;
  });
}

function blobToDataUrl(b: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(r.error);
    r.readAsDataURL(b);
  });
}

/**
 * Read a file into a new MediaAsset (and cache its bytes in IndexedDB).
 * Videos are probed (size, fps, sound) and must be decodable here; for one
 * that is not (HEVC…), the caller makes an H.264 proxy (desktop app) and
 * passes it as `proxy`: the picture then comes from the proxy, the asset
 * keeps the original's identity (name, size, hash) and codec.
 */
export async function importAssetFile(file: File, opts: { proxy?: { path: string; codec?: string | null } } = {}): Promise<MediaAsset> {
  const kind = isAudioFile(file) ? 'audio' : isImageFile(file) ? 'image' : isVideoFile(file) ? 'video' : null;
  if (!kind) throw new Error(`"${file.name}" không phải file âm thanh, ảnh hoặc video được hỗ trợ.`);
  const hash1mb = await hashFile(file);
  const asset: MediaAsset = { id: uid('a'), kind, name: file.name, size: file.size, hash1mb, mime: file.type || `${kind}/*` };
  const el = electron();
  if (el) {
    const p = el.getPathForFile(file);
    if (p) asset.path = p;
  }
  let ref: SourceRef = { kind: 'file', file };
  let url = URL.createObjectURL(file);
  setRuntime(asset.id, { status: 'loading', ref, url });
  try {
    if (kind === 'audio') {
      const { duration, peaks, levels } = await analyseAudio(ref);
      asset.duration = duration;
      setRuntime(asset.id, { status: 'ready', peaks, levels });
    } else if (kind === 'video') {
      if (opts.proxy) {
        if (!el) throw new Error('Bản proxy chỉ dùng được trong ứng dụng desktop.');
        URL.revokeObjectURL(url);
        const st = await el.statFile(opts.proxy.path);
        url = await el.registerMedia(opts.proxy.path);
        ref = { kind: 'url', url, name: file.name, size: st?.size ?? 0 };
        asset.proxyPath = opts.proxy.path;
      }
      const info = await probeSource(ref);
      asset.duration = info.duration;
      asset.width = info.width;
      asset.height = info.height;
      asset.fps = info.fps;
      asset.hasAudio = info.hasAudio;
      asset.videoCodec = opts.proxy?.codec ?? info.videoCodec ?? undefined;
      const thumb = (await videoThumb(ref, info.duration)) ?? undefined;
      setRuntime(asset.id, { status: 'ready', ref, url, thumb, proxy: !!opts.proxy });
    } else {
      const img = await loadImage(url);
      asset.width = img.naturalWidth || 512;
      asset.height = img.naturalHeight || 512;
      if (file.size <= EMBED_MAX_BYTES) asset.embed = await blobToDataUrl(file);
      setRuntime(asset.id, { status: 'ready', image: img });
    }
  } catch (e) {
    setRuntime(asset.id, { status: 'error', error: (e as Error).message });
    if (url.startsWith('blob:')) URL.revokeObjectURL(url);
    throw e;
  }
  if (kind !== 'video' || (!asset.path && file.size <= VIDEO_CACHE_MAX)) {
    await idbSet('assets', cacheKey(asset), { name: file.name, type: file.type, blob: file }).catch(() => {});
  }
  return asset;
}

/** Runtime of a video asset once its bytes are found (thumbnail; error when it cannot be decoded here). */
async function videoRuntime(a: MediaAsset, ref: SourceRef, url: string, proxy: boolean): Promise<Partial<AssetRuntime>> {
  const thumb = await videoThumb(ref, a.duration);
  if (!thumb) {
    return {
      status: 'error',
      ref,
      url,
      error: a.videoCodec && !proxy ? `Máy này không giải mã được video ${a.videoCodec.toUpperCase()}. Trong ứng dụng desktop: gắn lại file để tạo bản proxy H.264.` : 'Không giải mã được video này.',
    };
  }
  return { status: 'ready', ref, url, thumb, proxy };
}

/** Bring back the bytes of assets listed in a (re)opened project. */
export async function restoreAssets(assets: MediaAsset[]): Promise<void> {
  for (const a of assets) {
    const cur = assetRuntime(a.id);
    if (cur && (cur.status === 'ready' || cur.status === 'loading')) continue;
    setRuntime(a.id, { status: 'loading' });
    try {
      let ref: SourceRef | null = null;
      let url: string | null = null;
      let proxy = false;
      const el = electron();
      if (el && a.kind === 'video' && a.proxyPath) {
        const st = await el.statFile(a.proxyPath);
        if (st) {
          url = await el.registerMedia(a.proxyPath);
          ref = { kind: 'url', url, name: a.name, size: st.size };
          proxy = true;
        }
      }
      if (!ref && el && a.path && (await el.statFile(a.path))) {
        url = await el.registerMedia(a.path);
        ref = { kind: 'url', url, name: a.name, size: a.size };
      }
      if (!ref) {
        const cached = await idbGet<{ name: string; type: string; blob: Blob }>('assets', cacheKey(a)).catch(() => undefined);
        if (cached?.blob) {
          const file = new File([cached.blob], cached.name || a.name, { type: cached.type || a.mime });
          ref = { kind: 'file', file };
          url = URL.createObjectURL(file);
        }
      }
      if (!ref && a.embed) {
        const blob = await (await fetch(a.embed)).blob();
        const file = new File([blob], a.name, { type: blob.type });
        ref = { kind: 'file', file };
        url = URL.createObjectURL(file);
      }
      if (!ref || !url) {
        setRuntime(a.id, { status: 'missing' });
        continue;
      }
      if (a.kind === 'audio') {
        const { peaks, levels } = await analyseAudio(ref);
        setRuntime(a.id, { status: 'ready', ref, url, peaks, levels });
      } else if (a.kind === 'video') {
        setRuntime(a.id, await videoRuntime(a, ref, url, proxy));
      } else {
        setRuntime(a.id, { status: 'ready', ref, url, image: await loadImage(url) });
      }
    } catch (e) {
      setRuntime(a.id, { status: 'error', error: (e as Error).message });
    }
  }
}

/**
 * Attach a picked file to a missing asset (checked by size + hash). A video
 * that cannot be decoded here can be given its proxy (desktop app).
 */
export async function relinkAsset(a: MediaAsset, file: File, opts: { proxyPath?: string } = {}): Promise<{ ok: boolean; reason?: string }> {
  if (file.size !== a.size) return { ok: false, reason: 'dung lượng khác' };
  if ((await hashFile(file)) !== a.hash1mb) return { ok: false, reason: 'nội dung khác' };
  let url = URL.createObjectURL(file);
  let ref: SourceRef = { kind: 'file', file };
  if (a.kind === 'audio') {
    const r = await analyseAudio(ref);
    setRuntime(a.id, { status: 'ready', ref, url, peaks: r.peaks, levels: r.levels });
  } else if (a.kind === 'video') {
    const el = electron();
    if (opts.proxyPath && el) {
      URL.revokeObjectURL(url);
      const st = await el.statFile(opts.proxyPath);
      url = await el.registerMedia(opts.proxyPath);
      ref = { kind: 'url', url, name: a.name, size: st?.size ?? 0 };
    }
    const rt = await videoRuntime(a, ref, url, !!opts.proxyPath);
    setRuntime(a.id, rt);
    if (rt.status !== 'ready') return { ok: false, reason: rt.error ?? 'không giải mã được' };
  } else setRuntime(a.id, { status: 'ready', ref, url, image: await loadImage(url) });
  if (a.kind !== 'video' || (!a.path && file.size <= VIDEO_CACHE_MAX)) {
    await idbSet('assets', cacheKey(a), { name: file.name, type: file.type, blob: file }).catch(() => {});
  }
  return { ok: true };
}

export function forgetAsset(id: string): void {
  const r = assetRuntime(id);
  if (r?.url?.startsWith('blob:')) URL.revokeObjectURL(r.url);
  if (r?.thumb?.startsWith('blob:')) URL.revokeObjectURL(r.thumb);
  useAssets.setState((s) => {
    const map = { ...s.map };
    delete map[id];
    return { map };
  });
}
