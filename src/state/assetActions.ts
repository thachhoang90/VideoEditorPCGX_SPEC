// Media library actions: import audio / image files, put them on the
// timeline (drag & drop or button), relink missing files, remove.
import { addAsset, addAudioClip, addImageClip, assetById, items, makeAudioClip, makeImageClip, removeAsset } from '../core/tracks';
import { insertClipAt, makeImageMainClip, timelineDuration } from '../core/timeline';
import type { MediaAsset, ProjectDoc } from '../core/types';
import { importAssetFile, isAudioFile, isImageFile, relinkAsset } from '../media/assets';
import { formatDuration } from '../core/format';
import { select, startTask, toast, useEditor } from './store';
import { usePlayback } from './playback';

export const ASSET_DND_TYPE = 'application/x-pcgx-asset';
export const DEFAULT_IMAGE_SECONDS = 3;

export async function importAssets(files: File[]): Promise<MediaAsset[]> {
  const out: MediaAsset[] = [];
  const task = startTask(`Đang nhập ${files.length} file…`);
  try {
    for (const f of files) {
      if (!isAudioFile(f) && !isImageFile(f)) {
        toast('warning', `Bỏ qua "${f.name}": không phải âm thanh hoặc ảnh.`);
        continue;
      }
      try {
        const a = await importAssetFile(f);
        useEditor.getState().commit(`Nhập ${a.kind === 'audio' ? 'âm thanh' : 'ảnh'} "${a.name}"`, (d) => addAsset(d, a));
        out.push(a);
      } catch (e) {
        toast('error', `Không nhập được "${f.name}": ${(e as Error).message}`);
      }
    }
  } finally {
    task.done();
  }
  if (out.length) {
    const audio = out.filter((a) => a.kind === 'audio');
    toast(
      'success',
      `Đã nhập ${out.length} file${audio.length ? ` (âm thanh: ${audio.map((a) => `${a.name} ${formatDuration(a.duration ?? 0)}`).join(', ')})` : ''}. Kéo xuống timeline hoặc bấm "Thêm" để dùng.`,
    );
  }
  return out;
}

/** Add an asset at timeline time t. lane: where it was dropped; row: image row under the pointer. */
export function dropAssetOnTimeline(assetId: string, lane: string | null, t: number, row?: number): void {
  const st = useEditor.getState();
  const asset = assetById(st.doc, assetId);
  if (!asset) return;
  const start = t < 0.5 ? 0 : t;
  if (asset.kind === 'audio') {
    const replace = lane === 'audio';
    const clip = makeAudioClip(asset, start);
    st.commit(replace ? `Thay âm thanh gốc bằng "${asset.name}"` : `Thêm âm thanh "${asset.name}"`, (d) => {
      let nd: ProjectDoc = addAudioClip(d, clip);
      if (replace) nd = { ...nd, tracks: nd.tracks.map((tr) => (tr.kind === 'audio' ? { ...tr, muted: true } : tr)) };
      return nd;
    });
    select('music', [clip.id]);
    toast('success', replace ? `Đã thay âm thanh nền: tắt tiếng âm thanh gốc, thêm "${asset.name}". Bật lại tiếng gốc ở biểu tượng loa của làn Âm thanh gốc.` : `Đã thêm "${asset.name}" vào làn Âm thanh thêm.`);
    return;
  }
  if (lane === 'video') {
    insertImageOnMainTrack(asset, t);
    return;
  }
  const total = timelineDuration(st.doc);
  const dur = Math.max(0.5, Math.min(DEFAULT_IMAGE_SECONDS, total > start ? total - start : DEFAULT_IMAGE_SECONDS));
  // Dropped on a row: that layer (or the nearest free one); otherwise the lowest free row.
  const clip = makeImageClip(asset, start, dur, { ...imageDefaults(asset), row: row ?? 0 });
  st.commit(`Chèn ảnh "${asset.name}"`, (d) => addImageClip(d, clip));
  const placed = items(useEditor.getState().doc, 'image').find((c) => c.id === clip.id);
  if (placed && row !== undefined && placed.row !== row) toast('info', `Đã đặt "${asset.name}" ở lớp ${placed.row + 1} vì lớp kia đang có ảnh trùng thời gian. Lớp trên nằm đè lớp dưới.`);
  select('image', [clip.id]);
}

/**
 * Put a picture ON the video lane (2.3.6): it becomes a clip of its own
 * between video clips (full frame, fit + blurred background), later clips
 * move right to make room.
 */
export function insertImageOnMainTrack(asset: MediaAsset, t: number): void {
  const st = useEditor.getState();
  if (asset.kind !== 'image') return;
  const clip = makeImageMainClip(asset.id, DEFAULT_IMAGE_SECONDS);
  st.commit(`Chèn ảnh "${asset.name}" vào làn video`, (d) => insertClipAt(d, clip, t));
  select('video', [clip.id]);
  toast('success', `Đã chèn "${asset.name}" vào làn video (${DEFAULT_IMAGE_SECONDS} giây). Kéo mép để đổi thời lượng.`);
}

/** "Thêm" button: put the asset at the playhead. */
export function addAssetAtPlayhead(assetId: string, replaceOriginal = false): void {
  dropAssetOnTimeline(assetId, replaceOriginal ? 'audio' : null, usePlayback.getState().time);
}

/** Sensible starting size: logos small in a corner, larger pictures centred. */
function imageDefaults(a: MediaAsset): { w: number; x: number; y: number } {
  const aspect = (a.width ?? 1) / (a.height ?? 1);
  const small = (a.width ?? 0) <= 400 && (a.height ?? 0) <= 400;
  if (small) return { w: 0.28, x: 0.8, y: 0.12 };
  return { w: aspect > 1 ? 0.9 : 0.6, x: 0.5, y: 0.5 };
}

export async function relinkAssetWithFile(a: MediaAsset, file: File): Promise<void> {
  try {
    const r = await relinkAsset(a, file);
    if (r.ok) toast('success', `Đã gắn lại "${a.name}".`);
    else toast('error', `File không khớp "${a.name}" (${r.reason}).`);
  } catch (e) {
    toast('error', `Không gắn lại được: ${(e as Error).message}`);
  }
}

export function removeAssetFromProject(id: string): void {
  const st = useEditor.getState();
  const a = assetById(st.doc, id);
  if (!a) return;
  const used = items(st.doc, 'music').filter((c) => c.assetId === id).length + items(st.doc, 'image').filter((c) => c.assetId === id).length;
  st.commit(`Xóa "${a.name}" khỏi thư viện`, (d) => removeAsset(d, id));
  if (used) toast('info', `Đã xóa "${a.name}" và ${used} mục dùng file này trên timeline (có thể Hoàn tác).`);
}
