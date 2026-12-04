// Media library actions: import audio / image / 2.4: video files, put them on
// the timeline (drag & drop or button), relink missing files, remove.
import { addAsset, addAudioClip, addImageClip, addOverlayClip, assetById, items, makeAudioClip, makeImageClip, removeAsset } from '../core/tracks';
import { makeOverlayClip } from '../core/overlay';
import { insertClipAt, makeImageMainClip, timelineDuration } from '../core/timeline';
import type { MediaAsset, ProjectDoc } from '../core/types';
import { importAssetFile, isAudioFile, isImageFile, isVideoFile, relinkAsset } from '../media/assets';
import { SourceError } from '../media/source';
import { electron } from '../platform/electron';
import { offerProxy } from './proxyActions';
import { formatDuration } from '../core/format';
import { select, startTask, toast, useEditor } from './store';
import { usePlayback } from './playback';

export const ASSET_DND_TYPE = 'application/x-pcgx-asset';
export const DEFAULT_IMAGE_SECONDS = 3;
const KIND_NAME: Record<MediaAsset['kind'], string> = { audio: 'âm thanh', image: 'ảnh', video: 'video' };

export async function importAssets(files: File[]): Promise<MediaAsset[]> {
  const out: MediaAsset[] = [];
  const task = startTask(`Đang nhập ${files.length} file…`);
  try {
    for (const f of files) {
      if (!isAudioFile(f) && !isImageFile(f) && !isVideoFile(f)) {
        toast('warning', `Bỏ qua "${f.name}": không phải âm thanh, ảnh hoặc video.`);
        continue;
      }
      try {
        let a: MediaAsset;
        try {
          a = await importAssetFile(f);
        } catch (e) {
          // a video the app cannot decode: offer an H.264 proxy (desktop app)
          if (!(e instanceof SourceError) || e.code !== 'undecodable') throw e;
          const proxy = await offerProxy(electron()?.getPathForFile(f), f.name, e.codec);
          if (!proxy) throw e;
          a = await importAssetFile(f, { proxy: { path: proxy, codec: e.codec } });
        }
        useEditor.getState().commit(`Nhập ${KIND_NAME[a.kind]} "${a.name}"`, (d) => addAsset(d, a));
        out.push(a);
      } catch (e) {
        const hint = e instanceof SourceError ? e.hint : undefined;
        toast('error', `Không nhập được "${f.name}": ${(e as Error).message}`, hint, hint ? 15000 : undefined);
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
    // 2.4 D: added music is lowered under the voice by default (not when it replaces the original audio)
    const clip = makeAudioClip(asset, start, replace ? {} : { duck: true });
    st.commit(replace ? `Thay âm thanh gốc bằng "${asset.name}"` : `Thêm âm thanh "${asset.name}"`, (d) => {
      let nd: ProjectDoc = addAudioClip(d, clip);
      if (replace) nd = { ...nd, tracks: nd.tracks.map((tr) => (tr.kind === 'audio' ? { ...tr, muted: true } : tr)) };
      return nd;
    });
    select('music', [clip.id]);
    toast('success', replace ? `Đã thay âm thanh nền: tắt tiếng âm thanh gốc, thêm "${asset.name}". Bật lại tiếng gốc ở biểu tượng loa của làn Âm thanh gốc.` : `Đã thêm "${asset.name}" vào làn Âm thanh thêm.`);
    return;
  }
  // videos always go to the "Video phủ" lane; pictures too when dropped there
  if (asset.kind === 'video' || lane === 'overlay') {
    addOverlayAt(asset, start, lane === 'overlay' ? row : undefined);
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

/**
 * 2.4: put a video (B-roll, screen recording) or a picture on the "Video
 * phủ" lane at t, sized to fit the frame (≤ 86 % wide, ≤ 80 % high).
 */
export function addOverlayAt(asset: MediaAsset, t: number, row?: number): void {
  const st = useEditor.getState();
  if (asset.kind === 'audio') return;
  const frameAspect = st.doc.aspect.w / st.doc.aspect.h;
  const srcAspect = (asset.width ?? 16) / (asset.height ?? 9);
  const w = Math.max(0.1, Math.min(0.86, 0.8 * srcAspect / frameAspect));
  const clip = makeOverlayClip(asset, t < 0.5 ? 0 : t, { w, row: row ?? 0 }, DEFAULT_IMAGE_SECONDS);
  st.commit(`Thêm video phủ "${asset.name}"`, (d) => addOverlayClip(d, clip));
  const placed = items(useEditor.getState().doc, 'overlay').find((c) => c.id === clip.id);
  select('overlay', [clip.id]);
  if (placed && row !== undefined && placed.row !== row) toast('info', `Đã đặt "${asset.name}" ở lớp ${placed.row + 1} vì lớp kia đang có video phủ trùng thời gian.`);
  else toast('success', `Đã thêm "${asset.name}" vào làn Video phủ. Chỉnh khung, bo góc, keyframe ở tab "Video phủ" bên phải.`);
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
    let r = await relinkAsset(a, file);
    if (!r.ok && a.kind === 'video' && file.size === a.size) {
      // same file, but not decodable here: make (or reuse) its proxy
      const proxy = await offerProxy(electron()?.getPathForFile(file), a.name, a.videoCodec);
      if (proxy) {
        r = await relinkAsset(a, file, { proxyPath: proxy });
        if (r.ok) useEditor.getState().commit(`Gắn bản proxy cho "${a.name}"`, (d) => ({ ...d, assets: d.assets.map((x) => (x.id === a.id ? { ...x, proxyPath: proxy } : x)) }));
      }
    }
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
  const used =
    items(st.doc, 'music').filter((c) => c.assetId === id).length +
    items(st.doc, 'image').filter((c) => c.assetId === id).length +
    items(st.doc, 'overlay').filter((c) => c.assetId === id).length;
  st.commit(`Xóa "${a.name}" khỏi thư viện`, (d) => removeAsset(d, id));
  if (used) toast('info', `Đã xóa "${a.name}" và ${used} mục dùng file này trên timeline (có thể Hoàn tác).`);
}
