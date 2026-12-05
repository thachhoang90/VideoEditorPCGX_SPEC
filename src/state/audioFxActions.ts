// 2.4 E (việc 0): "Chuẩn hóa âm lượng" and "Lọc ồn giọng nói" in the tab Âm
// thanh, BEFORE the export, so the result can be heard in the preview. The
// desktop app's FFmpeg writes a copy of the video (picture copied as is) with
// the processed sound into the app's data folder; the editor then reads that
// copy, so the preview, the waveform and the export all use the same sound.
// The original file is never changed. Undo / redo switch the file back and
// forth (the choice lives in doc.source.audioFx). Web build: not available.
import { electron } from '../platform/electron';
import { engine } from '../media/player';
import type { SourceAudioFx, SourceInfo } from '../core/types';
import type { SourceRef } from '../media/source';
import { usePlayback } from './playback';
import { startTask, toast, useEditor } from './store';

const lu = (v?: number) => (v === undefined ? '?' : `${v.toFixed(1).replace('.', ',')} LUFS`);

export function audioFxAvailable(src: SourceInfo | null | undefined): { ok: boolean; reason?: string } {
  if (!electron()?.audioFxCopy) return { ok: false, reason: 'Cần FFmpeg nên chỉ có trong ứng dụng desktop (Windows). Bản web có thể bật hai tùy chọn này khi xuất (bản desktop).' };
  if (!src) return { ok: false, reason: 'Nạp video trước.' };
  if (!src.hasAudio) return { ok: false, reason: 'Video không có âm thanh.' };
  if (!src.path) return { ok: false, reason: 'Không biết đường dẫn file video gốc.' };
  return { ok: true };
}

/** File the editor should read for this source (processed copy, proxy or original). */
export function mediaPathOf(src: SourceInfo): string | undefined {
  return src.audioFx?.path ?? src.proxyPath ?? src.path;
}

let mediaPath: string | undefined;
let busy = false;

/** Point the player (and the export, through sourceRef) at another file of the same video. */
async function useMediaFile(path: string, src: SourceInfo): Promise<boolean> {
  const el = electron();
  if (!el) return false;
  const st = await el.statFile(path);
  if (!st) return false;
  const ref: SourceRef = { kind: 'url', url: await el.registerMedia(path), name: src.name, size: st.size };
  const t = usePlayback.getState().time;
  mediaPath = path;
  useEditor.setState({ sourceRef: ref });
  engine.setSource(ref.url);
  engine.seek(t);
  return true;
}

/**
 * Turn the processing on / off. Both off = back to the original sound. The
 * processed copy is made once per combination and reused afterwards.
 */
export async function setSourceAudioFx(patch: Partial<Pick<SourceAudioFx, 'loudnorm' | 'denoise'>>): Promise<boolean> {
  const st = useEditor.getState();
  const src = st.doc.source;
  const avail = audioFxAvailable(src);
  if (!avail.ok || !src) {
    toast('info', avail.reason ?? 'Chưa dùng được.');
    return false;
  }
  if (busy) return false;
  const want = { loudnorm: patch.loudnorm ?? !!src.audioFx?.loudnorm, denoise: patch.denoise ?? !!src.audioFx?.denoise };
  const base = src.proxyPath ?? src.path!;
  if (!want.loudnorm && !want.denoise) {
    st.commit('Bỏ xử lý âm thanh gốc', (d) => {
      if (!d.source) return d;
      const { audioFx: _drop, ...rest } = d.source;
      return { ...d, source: rest };
    });
    await syncAudioFxMedia();
    toast('info', 'Đã trở về âm thanh gốc chưa xử lý.');
    return true;
  }
  const el = electron()!;
  busy = true;
  const label = want.loudnorm && want.denoise ? 'Đang lọc ồn và chuẩn hóa âm lượng âm thanh gốc (FFmpeg)…' : want.loudnorm ? 'Đang chuẩn hóa âm lượng âm thanh gốc −14 LUFS (FFmpeg)…' : 'Đang lọc ồn giọng nói (FFmpeg)…';
  const task = startTask(label, () => void el.toolsCancel());
  el.onToolsProgress((p) => {
    if (p.job === 'audio') task.update(p.pct, p.stage);
  });
  try {
    const r = await el.audioFxCopy!(base, want);
    if (!r.ok) {
      if (r.code === 'CANCELLED') toast('info', 'Đã hủy xử lý âm thanh.');
      else toast('error', r.message, r.detail, 15000);
      return false;
    }
    // a reused copy keeps the numbers measured when it was made
    const keep = src.audioFx?.path === r.path ? src.audioFx : undefined;
    const fx: SourceAudioFx = { ...want, path: r.path, ...(want.loudnorm ? { before: r.before ?? keep?.before, after: r.after ?? keep?.after } : {}) };
    const what = [want.denoise ? 'lọc ồn giọng nói' : '', want.loudnorm ? `chuẩn hóa âm lượng${fx.before !== undefined ? ` ${lu(fx.before)} → ${lu(fx.after)}` : ' −14 LUFS'}` : ''].filter(Boolean).join(', ');
    st.commit(`Xử lý âm thanh gốc: ${what}`, (d) => (d.source ? { ...d, source: { ...d.source, audioFx: fx } } : d));
    await syncAudioFxMedia();
    toast('success', `Đã ${what}. Bấm Phát để nghe thử; file xuất dùng đúng âm thanh này.`, undefined, 9000);
    return true;
  } catch (e) {
    toast('error', `Không xử lý được âm thanh: ${(e as Error).message}`);
    return false;
  } finally {
    busy = false;
    task.done();
  }
}

/**
 * Make the player read the file the project asks for (after the buttons,
 * undo / redo, or reopening a project). A processed copy that is gone is
 * dropped with a notice.
 */
let chain: Promise<void> = Promise.resolve();
export function syncAudioFxMedia(): Promise<void> {
  // one at a time: a second call (subscription + button) then finds the file already switched
  chain = chain.then(doSync, doSync);
  return chain;
}

async function doSync(): Promise<void> {
  const st = useEditor.getState();
  const src = st.doc.source;
  if (!electron() || !src || st.sourceStatus !== 'ready' || !st.sourceRef) return;
  const want = mediaPathOf(src);
  if (!want || want === mediaPath) return;
  if (await useMediaFile(want, src)) return;
  if (src.audioFx && want === src.audioFx.path) {
    toast('warning', 'Không còn bản âm thanh đã xử lý của video này. Bấm lại nút ở tab Âm thanh để tạo lại.', undefined, 9000);
    useEditor.setState((s) => {
      if (!s.doc.source) return {};
      const { audioFx: _drop, ...rest } = s.doc.source;
      return { doc: { ...s.doc, source: rest } };
    });
    const fallback = src.proxyPath ?? src.path;
    if (fallback) await useMediaFile(fallback, src);
  }
}

/** The video was (re)loaded: remember which file is read, then follow the project. */
export function sourceLoaded(path: string | undefined): void {
  mediaPath = path;
  void syncAudioFxMedia();
}

let installed = false;
/** Undo / redo of the buttons switch the file back. */
export function installAudioFxSync(): void {
  if (installed) return;
  installed = true;
  let prev = useEditor.getState().doc.source?.audioFx?.path;
  useEditor.subscribe((s) => {
    const cur = s.doc.source?.audioFx?.path;
    if (cur === prev) return;
    prev = cur;
    void syncAudioFxMedia();
  });
}
