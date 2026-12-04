// Opening the source video with Mediabunny and probing its metadata.
// Works on the main thread and inside workers.
import { ALL_FORMATS, BlobSource, Input, UrlSource } from 'mediabunny';
import { sha256Hex } from '../core/bytes';
import { normaliseFps } from '../core/exportSettings';
import type { SourceInfo } from '../core/types';

/** Where the source media lives. Both variants are structured-cloneable. */
export type SourceRef =
  | { kind: 'file'; file: File }
  | { kind: 'url'; url: string; name: string; size: number; lastModified?: number };

export function refName(ref: SourceRef): string {
  return ref.kind === 'file' ? ref.file.name : ref.name;
}

export function refSize(ref: SourceRef): number {
  return ref.kind === 'file' ? ref.file.size : ref.size;
}

export function openInput(ref: SourceRef): Input {
  const source =
    ref.kind === 'file'
      ? new BlobSource(ref.file, { maxCacheSize: 16 * 1024 * 1024 })
      : new UrlSource(ref.url, { maxCacheSize: 32 * 1024 * 1024 });
  return new Input({ formats: ALL_FORMATS, source });
}

/** Object URL / URL usable by a <video> element. */
export function mediaUrl(ref: SourceRef): { url: string; revoke: () => void } {
  if (ref.kind === 'url') return { url: ref.url, revoke: () => {} };
  const url = URL.createObjectURL(ref.file);
  return { url, revoke: () => URL.revokeObjectURL(url) };
}

export async function readHead(ref: SourceRef, bytes = 1024 * 1024): Promise<Uint8Array> {
  if (ref.kind === 'file') {
    return new Uint8Array(await ref.file.slice(0, bytes).arrayBuffer());
  }
  const res = await fetch(ref.url, { headers: { Range: `bytes=0-${bytes - 1}` } });
  const buf = new Uint8Array(await res.arrayBuffer());
  return buf.subarray(0, bytes);
}

export async function hashHead(ref: SourceRef): Promise<string> {
  return sha256Hex(await readHead(ref));
}

/** 2.4: why a file cannot be used. "undecodable" = readable, but the browser cannot decode its video (HEVC…): a proxy helps. */
export type SourceErrorCode = 'unreadable' | 'no-video' | 'undecodable';

export class SourceError extends Error {
  constructor(
    message: string,
    public readonly hint?: string,
    public readonly code?: SourceErrorCode,
    /** Video codec of an undecodable file. */
    public readonly codec?: string | null,
  ) {
    super(message);
  }
}

const CODEC_NAMES: Record<string, string> = {
  avc: 'H.264',
  hevc: 'HEVC/H.265',
  vp9: 'VP9',
  vp8: 'VP8',
  av1: 'AV1',
  aac: 'AAC',
  opus: 'Opus',
  mp3: 'MP3',
};

export function codecLabel(c: string | null): string {
  if (!c) return 'không rõ';
  return CODEC_NAMES[c] ?? c.toUpperCase();
}

const CONVERT_HINT =
  'Hãy chuyển video sang MP4 H.264 trước (ví dụ HandBrake, preset "Fast 1080p30", hoặc lệnh: ffmpeg -i vao.mkv -c:v libx264 -crf 20 -c:a aac ra.mp4) rồi nạp lại.';

/** Read metadata and verify the browser can decode the tracks. */
export async function probeSource(ref: SourceRef): Promise<SourceInfo> {
  const input = openInput(ref);
  try {
    let canRead = false;
    try {
      canRead = await input.canRead();
    } catch {
      canRead = false;
    }
    if (!canRead) {
      throw new SourceError('Không đọc được file này. Định dạng không được hỗ trợ hoặc file bị hỏng.', CONVERT_HINT, 'unreadable');
    }
    const video = await input.getPrimaryVideoTrack();
    if (!video) throw new SourceError('File không có hình ảnh (không tìm thấy track video).', undefined, 'no-video');
    const audio = await input.getPrimaryAudioTrack();
    const videoCodec = await video.getCodec();
    if (!(await video.canDecode())) {
      throw new SourceError(
        `Máy này không giải mã được video ${codecLabel(videoCodec)} trong trình duyệt.`,
        CONVERT_HINT,
        'undecodable',
        videoCodec,
      );
    }
    let hasAudio = !!audio;
    let audioCodec: string | null = null;
    if (audio) {
      audioCodec = await audio.getCodec();
      if (!(await audio.canDecode())) hasAudio = false;
    }
    const [width, height, duration] = await Promise.all([
      video.getDisplayWidth(),
      video.getDisplayHeight(),
      input.computeDuration(),
    ]);
    let fps = 30;
    try {
      const m = await video.computeFrameRateMetrics();
      fps = normaliseFps(m.bestGuessFrameRate);
    } catch {
      const st = await video.computePacketStats(120);
      fps = normaliseFps(st.averagePacketRate);
    }
    const hash1mb = await hashHead(ref);
    return {
      name: refName(ref),
      size: refSize(ref),
      duration,
      hash1mb,
      width,
      height,
      fps,
      videoCodec,
      audioCodec,
      hasAudio,
      lastModified: ref.kind === 'file' ? ref.file.lastModified : ref.lastModified,
    };
  } finally {
    input.dispose();
  }
}

/** True when the file matches the project's recorded source (name + size + hash). */
export async function matchesSource(ref: SourceRef, info: { name: string; size: number; hash1mb: string }): Promise<{ ok: boolean; reason?: string }> {
  if (refSize(ref) !== info.size) return { ok: false, reason: 'dung lượng khác' };
  const hash = await hashHead(ref);
  if (hash !== info.hash1mb) return { ok: false, reason: 'nội dung khác (hash 1 MB đầu không khớp)' };
  if (refName(ref) !== info.name) return { ok: true, reason: 'tên file khác nhưng nội dung trùng' };
  return { ok: true };
}
