// App-level actions that connect the UI, the store and the media layer.
import { findPreset, FREE_ASPECT_ID, SOURCE_ASPECT_ID } from '../config/aspects';
import { defaultExportName, outputFps, outputSize, videoBitrate, audioBitrate } from '../core/exportSettings';
import { docFromFile, newProject, parseProject, ProjectParseError, serializeProject, withSourceAspect } from '../core/project';
import { makeClip, mainClips, timelineDuration, withMainClips } from '../core/timeline';
import type { AnalysisCache, ProjectDoc, SourceInfo, UserFontRef } from '../core/types';
import { formatDuration, formatSeconds } from '../core/format';
import { engine } from '../media/player';
import { hashHead, mediaUrl, matchesSource, probeSource, refName, refSize, SourceError, type SourceRef } from '../media/source';
import { pickOutputSink, SaveCancelled } from '../media/outputSink';
import { ExportCancelled, runExport, verifyOutput, type GraphicsProvider } from '../media/exportClient';
import { docLayout, exportScene } from '../graphics/docScene';
import { graphicsRanges, isHtmlPreset, sceneFamilies } from '../graphics/model';
import { hostHtml } from '../graphics/host';
import type { ExportJob } from '../media/exportTypes';
import { duckForExport } from './audioActions';
import { userSoundsFor } from './soundActions';
import { assetById, getTrack, items, subtitleStyle } from '../core/tracks';
import { overlaysInDrawOrder } from '../core/overlay';
import { assetRuntime, forgetAsset, restoreAssets } from '../media/assets';
import { SUBTITLE_FONT_FILES } from '../media/fonts';
import { electron, type GfxStats } from '../platform/electron';
import { idbGet, idbSet } from '../storage/idb';
import { markSessionClean } from '../storage/autosave';
import { startTask, toast, useEditor } from './store';
import { usePlayback } from './playback';
import { ANALYSIS_TASK_LABEL, stopAnalysis } from './analysisActions';
import { askChoice } from './choice';
import { useSettings } from '../storage/settings';
import { offerProxy } from './proxyActions';
import { sourceLoaded } from './audioFxActions';
import { loadUserFonts, missingUserFonts, sceneFonts } from '../fonts/library';

let revokeUrl: (() => void) | null = null;

function fingerprint(info: { name: string; size: number; hash1mb: string }): string {
  return `${info.size}:${info.hash1mb}`;
}

/** Import a new video (replaces the source; resets the timeline unless relinking). */
export async function importVideo(ref: SourceRef, opts: { relink?: boolean } = {}): Promise<boolean> {
  const st = useEditor.getState();
  const task = startTask('Đang đọc video…');
  useEditor.setState({ sourceStatus: 'loading', sourceError: undefined });
  try {
    if (opts.relink && st.doc.source) {
      const m = await matchesSource(ref, st.doc.source);
      if (!m.ok) {
        toast('error', `Video không khớp với dự án (${m.reason}).`, `Dự án cần: ${st.doc.source.name}`);
        useEditor.setState({ sourceStatus: 'missing' });
        return false;
      }
      if (m.reason) toast('warning', `Lưu ý: ${m.reason}.`);
    }
    const el = electron();
    const origPath = el && ref.kind === 'file' ? el.getPathForFile(ref.file) || undefined : ref.kind === 'url' ? st.doc.source?.path : undefined;
    let info: SourceInfo;
    try {
      info = await probeSource(ref);
      if (origPath) info.path = origPath;
    } catch (e) {
      // 2.4 (desktop): HEVC / ProRes… → play, edit and export an H.264 proxy
      const viaProxy = await openViaProxy(e, ref, origPath, opts.relink ? st.doc.source?.proxyPath : undefined);
      if (!viaProxy) throw e;
      info = viaProxy.info;
      ref = viaProxy.ref;
    }
    stopAnalysis();
    revokeUrl?.();
    const media = mediaUrl(ref);
    revokeUrl = media.revoke;

    const cached = await idbGet<AnalysisCache>('analysis', fingerprint(info)).catch(() => undefined);
    // A hand-written project without "source": keep its clips, clamp them to the video.
    const adoptTimeline = !opts.relink && !st.doc.source && mainClips(st.doc).length > 0;
    if (adoptTimeline) {
      useEditor.setState((s) => {
        const clips = mainClips(s.doc)
          .map((c) => (c.kind === 'image' ? c : { ...c, sourceStart: Math.min(c.sourceStart, info.duration), sourceEnd: Math.min(c.sourceEnd, info.duration) }))
          .filter((c) => c.sourceEnd - c.sourceStart >= 0.05);
        return {
          sourceRef: ref,
          sourceStatus: 'ready',
          doc: withSourceAspect(withMainClips({ ...s.doc, source: info }, clips)),
          analysis: s.analysis ?? cached,
          revision: s.revision + 1,
        };
      });
    } else if (opts.relink) {
      useEditor.setState((s) => ({
        sourceRef: ref,
        sourceStatus: 'ready',
        // 2.4 E: keep the sound processed in the tab Âm thanh (the file is checked by sourceLoaded)
        doc: withSourceAspect({ ...s.doc, source: { ...info, name: s.doc.source?.name ?? info.name, ...(s.doc.source?.audioFx ? { audioFx: s.doc.source.audioFx } : {}) } }),
        analysis: s.analysis ?? cached,
      }));
    } else {
      useEditor.getState().commit('Nạp video', (d) => {
        const base: ProjectDoc = { ...d, source: info, aiOptions: [], activeAiOptionId: undefined };
        const name = d.name === 'Dự án mới' ? info.name.replace(/\.[^.]+$/, '') : d.name;
        return withSourceAspect(withMainClips({ ...base, name }, [makeClip(0, info.duration)]));
      });
      useEditor.setState({ sourceRef: ref, sourceStatus: 'ready', analysis: cached, transcript: undefined, review: undefined, selection: null });
    }
    engine.setSource(media.url);
    usePlayback.setState({ time: 0 });
    sourceLoaded(info.proxyPath ?? info.path);
    // 2.2.5: analysis no longer starts by itself — the user presses
    // "Chạy phân tích video" (left panel) when it is needed.
    const analysis = useEditor.getState().analysis;
    const analysed = !!analysis?.done.audio && !!analysis?.done.video;
    toast(
      'success',
      `Đã nạp "${info.name}" (${formatDuration(info.duration)}, ${info.width}×${info.height}).${analysed || opts.relink ? '' : ' Bấm "Chạy phân tích video" khi cần khung tự bám chủ thể, ảnh thu nhỏ và điểm chuyển cảnh.'}`,
    );
    return true;
  } catch (err) {
    const msg = err instanceof SourceError ? err.message : `Không mở được video: ${(err as Error)?.message ?? err}`;
    const hint = err instanceof SourceError ? err.hint : undefined;
    useEditor.setState({ sourceStatus: useEditor.getState().doc.source ? 'missing' : 'error', sourceError: msg });
    toast('error', msg, hint, 15000);
    return false;
  } finally {
    task.done();
  }
}

/**
 * The source cannot be decoded here: in the desktop app, reuse the project's
 * proxy, or offer to make one. The returned info still names the original
 * file (name, size, hash, path, codec) so the project and its analysis cache
 * stay tied to it; `proxyPath` says what is actually read.
 */
async function openViaProxy(err: unknown, ref: SourceRef, origPath: string | undefined, known: string | undefined): Promise<{ info: SourceInfo; ref: SourceRef } | null> {
  const el = electron();
  if (!el || !origPath || !(err instanceof SourceError) || err.code !== 'undecodable') return null;
  let proxyPath = known && (await el.statFile(known)) ? known : null;
  proxyPath ??= await offerProxy(origPath, refName(ref), err.codec);
  if (!proxyPath) return null;
  const st = await el.statFile(proxyPath);
  const pref: SourceRef = { kind: 'url', url: await el.registerMedia(proxyPath), name: refName(ref), size: st?.size ?? 0 };
  const p = await probeSource(pref);
  return {
    ref: pref,
    info: {
      ...p,
      name: refName(ref),
      size: refSize(ref),
      hash1mb: await hashHead(ref),
      videoCodec: err.codec ?? p.videoCodec,
      path: origPath,
      proxyPath,
      lastModified: ref.kind === 'file' ? ref.file.lastModified : ref.lastModified,
    },
  };
}

export async function saveAnalysisCache(analysis: AnalysisCache): Promise<void> {
  const src = useEditor.getState().doc.source;
  if (!src) return;
  await idbSet('analysis', fingerprint(src), analysis).catch(() => {});
}

// ---------------- aspect ----------------

export function setAspectPreset(id: string): void {
  const p = findPreset(id);
  useEditor.getState().commit('Đổi tỉ lệ khung', (d) => {
    if (p) return { ...d, aspect: { preset: p.id, w: p.w, h: p.h } };
    // "Gốc": the ratio of the loaded video (kept as is until one is loaded)
    if (id === SOURCE_ASPECT_ID) return withSourceAspect({ ...d, aspect: { ...d.aspect, preset: SOURCE_ASPECT_ID } });
    return { ...d, aspect: { ...d.aspect, preset: FREE_ASPECT_ID } };
  });
}

export function setFreeAspect(w: number, h: number): void {
  if (!(w > 0 && h > 0)) return;
  useEditor.getState().commit('Đổi tỉ lệ khung', (d) => ({ ...d, aspect: { preset: FREE_ASPECT_ID, w, h } }));
}

// ---------------- project files ----------------

let projectHandle: FileSystemFileHandle | null = null;
let projectPath: string | null = null;

interface FsWindow {
  showSaveFilePicker?: (o: unknown) => Promise<FileSystemFileHandle>;
  showOpenFilePicker?: (o: unknown) => Promise<FileSystemFileHandle[]>;
}

function projectFileName(doc: ProjectDoc): string {
  const base = doc.name.replace(/[\\/:*?"<>|]/g, '_').trim() || 'du-an';
  return `${base}.timeline.json`;
}

/** Returns true when the project was written. */
export async function saveProject(saveAs = false): Promise<boolean> {
  const { doc, analysis, transcript, review } = useEditor.getState();
  const json = serializeProject(doc, analysis, transcript, review);
  const el = electron();
  try {
    if (el) {
      if (!projectPath || saveAs) {
        const p = await el.showSaveDialog({ defaultPath: projectFileName(doc), filters: [{ name: 'Dự án', extensions: ['json'] }] });
        if (!p) return false;
        projectPath = p;
      }
      await el.writeTextFile(projectPath, json);
    } else {
      const w = window as unknown as FsWindow;
      if (typeof w.showSaveFilePicker === 'function') {
        if (!projectHandle || saveAs) {
          projectHandle = await w.showSaveFilePicker({
            suggestedName: projectFileName(doc),
            types: [{ description: 'Dự án Video Editor PCGX', accept: { 'application/json': ['.json'] } }],
          });
        }
        const wr = await projectHandle.createWritable();
        await wr.write(json);
        await wr.close();
      } else {
        const blob = new Blob([json], { type: 'application/json' });
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = projectFileName(doc);
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
      }
    }
    useEditor.getState().markSaved();
    toast('success', 'Đã lưu dự án.');
    return true;
  } catch (e) {
    if ((e as DOMException)?.name === 'AbortError') return false;
    toast('error', `Không lưu được dự án: ${(e as Error).message}`);
    return false;
  }
}

/**
 * "Dự án mới": start a fresh session (empty timeline, no video). Unsaved
 * changes are confirmed first; running jobs other than the analysis must be
 * finished or cancelled.
 */
export async function createNewProject(): Promise<boolean> {
  const st = useEditor.getState();
  const busy = st.tasks.find((t) => t.label !== ANALYSIS_TASK_LABEL);
  if (busy) {
    toast('warning', `Đang chạy "${busy.label}". Hãy chờ xong hoặc bấm Hủy trước khi tạo dự án mới.`);
    return false;
  }
  const hasContent = !!st.doc.source || mainClips(st.doc).length > 0 || st.doc.assets.length > 0;
  if (st.dirty && hasContent) {
    const choice = await askChoice({
      title: 'Tạo dự án mới',
      message: `Dự án "${st.doc.name}" có thay đổi chưa lưu ra file.`,
      detail: 'Tạo dự án mới sẽ đóng video và timeline hiện tại (không hoàn tác được).',
      options: [
        { id: 'cancel', label: 'Hủy' },
        { id: 'discard', label: 'Không lưu', kind: 'danger' },
        { id: 'save', label: 'Lưu rồi tạo mới', kind: 'primary' },
      ],
      cancelId: 'cancel',
      testId: 'new-project-dialog',
    });
    if (choice === 'cancel') return false;
    if (choice === 'save' && !(await saveProject())) return false;
  }
  const oldAssets = useEditor.getState().doc.assets;
  stopAnalysis();
  engine.setSource(null);
  revokeUrl?.();
  revokeUrl = null;
  projectHandle = null;
  projectPath = null;
  useEditor.getState().loadDoc(newProject());
  useEditor.setState({ sourceRef: null, sourceStatus: 'none', sourceError: undefined, viewMode: 'output' });
  for (const a of oldAssets) forgetAsset(a.id);
  usePlayback.setState({ time: 0, playing: false, crop: null, sourceTime: 0, clipId: null });
  markSessionClean();
  toast('success', 'Đã tạo dự án mới. Nhập video để bắt đầu.');
  return true;
}

/** Open a .timeline.json. On the web the user must re-pick the video. */
export async function openProjectFromText(text: string, handle?: FileSystemFileHandle | null, path?: string | null): Promise<void> {
  try {
    const file = parseProject(text);
    stopAnalysis();
    engine.setSource(null);
    revokeUrl?.();
    revokeUrl = null;
    useEditor.getState().loadDoc(docFromFile(file), { analysis: file.analysis, transcript: file.transcript, review: file.review });
    void restoreAssets(file.assets);
    void warnMissingFonts(file.fonts);
    const needsVideo = !!file.source || file.tracks.some((t) => t.clips.length > 0);
    useEditor.setState({ sourceRef: null, sourceStatus: needsVideo ? 'missing' : 'none' });
    projectHandle = handle ?? null;
    projectPath = path ?? null;
    markSessionClean();
    usePlayback.setState({ time: 0 });
    toast('success', `Đã mở dự án "${file.name}".`);
    await reconnectSourceAutomatically();
  } catch (e) {
    const msg = e instanceof ProjectParseError ? e.message : (e as Error).message;
    toast('error', `Không mở được dự án: ${msg}`);
  }
}

/** 2.4 B: fonts imported on another computer are not in this app — say which (graphics fall back to Be Vietnam Pro). */
async function warnMissingFonts(refs: UserFontRef[] | undefined): Promise<void> {
  if (!refs?.length) return;
  await loadUserFonts();
  const miss = missingUserFonts(refs);
  if (miss.length)
    toast('warning', `Dự án dùng ${miss.length} font chưa có trong app: ${miss.map((f) => `"${f.family}" (${f.name})`).join(', ')}. Đồ họa dùng tạm Be Vietnam Pro; nhập lại file font qua nút "Nhập font" ở cột Thuộc tính.`, undefined, 12000);
}

/** Electron keeps absolute paths: reopen the source without asking. */
export async function reconnectSourceAutomatically(): Promise<boolean> {
  const el = electron();
  const src = useEditor.getState().doc.source;
  if (!el || !src?.path) return false;
  const st = await el.statFile(src.path);
  if (!st) {
    toast('warning', `Không tìm thấy video tại ${src.path}. Hãy chọn lại video nguồn.`);
    return false;
  }
  const url = await el.registerMedia(src.path);
  return importVideo({ kind: 'url', url, name: src.name, size: st.size, lastModified: st.mtimeMs }, { relink: true });
}

export async function openProjectDialog(): Promise<void> {
  const el = electron();
  if (el) {
    const p = await el.showOpenDialog({ filters: [{ name: 'Dự án', extensions: ['json'] }] });
    if (!p) return;
    await openProjectFromText(await el.readTextFile(p), null, p);
    return;
  }
  const w = window as unknown as FsWindow;
  if (typeof w.showOpenFilePicker === 'function') {
    try {
      const [h] = await w.showOpenFilePicker({
        types: [{ description: 'Dự án Video Editor PCGX', accept: { 'application/json': ['.json'] } }],
      });
      const f = await h.getFile();
      await openProjectFromText(await f.text(), h);
    } catch (e) {
      if ((e as DOMException)?.name !== 'AbortError') toast('error', (e as Error).message);
    }
    return;
  }
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = '.json,application/json';
  input.onchange = async () => {
    const f = input.files?.[0];
    if (f) await openProjectFromText(await f.text());
  };
  input.click();
}

// ---------------- export ----------------

export async function exportVideo(): Promise<void> {
  const { doc, sourceRef, analysis } = useEditor.getState();
  const src = doc.source;
  if (!src || !sourceRef) {
    toast('error', 'Chưa có video nguồn.');
    return;
  }
  const clips = mainClips(doc);
  if (clips.length === 0) {
    toast('error', 'Timeline đang trống.');
    return;
  }
  const size = outputSize(doc.aspect, doc.exportSettings.resolution, src.width, src.height);
  const fps = outputFps(src.fps, doc.exportSettings.fps);
  const duration = timelineDuration(doc);
  const name = defaultExportName(doc.name, doc.aspect, duration);
  engine.pause();
  let sink;
  try {
    sink = await pickOutputSink(name);
  } catch (e) {
    if (e instanceof SaveCancelled) return;
    toast('error', `Không mở được file để ghi: ${(e as Error).message}`);
    return;
  }
  const audioTrack = doc.tracks.find((t) => t.kind === 'audio');
  let extras: Awaited<ReturnType<typeof exportExtras>>;
  let gfx: Awaited<ReturnType<typeof prepareGraphics>>;
  let duck: ExportJob['duck'] = null;
  try {
    extras = await exportExtras(doc);
    // 2.4 D: the same ducking curve as the preview (the voice level is measured first when needed)
    duck = await duckForExport();
    gfx = await prepareGraphics(doc, size.width, size.height, duration, !!extras.subtitles);
    if (gfx.subtitlesInGraphics) extras = { ...extras, subtitles: null };
  } catch (e) {
    await sink.abort();
    toast('error', (e as Error).message);
    return;
  }
  const started = performance.now();
  let finished: { text: string; detail: string; warned?: boolean } | null = null;
  const running = runExport(
    {
      source: sourceRef,
      srcW: src.width,
      srcH: src.height,
      aspect: { w: doc.aspect.w, h: doc.aspect.h },
      clips,
      autoKeyframes: analysis?.reframe?.keyframes ?? [],
      outW: size.width,
      outH: size.height,
      fps,
      videoBitrate: videoBitrate(size, fps, doc.exportSettings.quality),
      audioBitrate: audioBitrate(doc.exportSettings.quality),
      includeAudio: src.hasAudio && !audioTrack?.muted,
      ...extras,
      graphics: gfx.ranges ? { ranges: gfx.ranges } : null,
      // 2.4 C: the canvas layouts belong to the "Đồ họa" lane: desktop only, like the graphics
      layout: gfx.layouts ? docLayout(doc, useEditor.getState().transcript) : [],
      duck,
      xfade: { ms: doc.audio?.xfadeMs, sourceDuration: src.duration },
    },
    sink,
    (p, detail) => task.update(p, detail),
    gfx.provider,
  );
  // the cancel button stops the encoder, then (desktop) the FFmpeg audio step
  const task = startTask(`Đang xuất ${size.width}×${size.height}…`, () => (postRunning ? void electron()?.toolsCancel() : running.cancel()));
  try {
    const result = await running.promise;
    const encodeMs = performance.now() - started;
    const capture = await gfx.close();
    task.setLabel('Đang kiểm tra file đầu ra…');
    task.update(null);
    const ref = await sink.readBack().catch(() => null);
    if (ref) {
      const v = await verifyOutput(ref);
      const okDur = Math.abs(v.duration - duration) <= 0.5;
      const okSize = v.width === size.width && v.height === size.height;
      const text = `Đã xuất "${sink.location}": ${v.width}×${v.height}, ${formatSeconds(v.duration)}, ${v.hasAudio ? 'có âm thanh' : 'không có âm thanh'}.`;
      if (okDur && okSize) finished = { text, detail: `${v.width}×${v.height}, ${formatSeconds(v.duration)}, ${v.hasAudio ? 'có âm thanh' : 'không có âm thanh'}` };
      else {
        toast('warning', `${text} Kết quả lệch so với dự kiến (${size.width}×${size.height}, ${formatSeconds(duration)}).`, undefined, 12000);
        finished = { text, detail: `${v.width}×${v.height}, ${formatSeconds(v.duration)} (lệch so với dự kiến)`, warned: true };
      }
      const graphics = result.graphics ? { ...result.graphics, captureMs: Math.round(capture?.ms ?? 0), retries: capture?.retries ?? 0, scale: capture?.scale ?? 1 } : undefined;
      const done: NonNullable<typeof lastExport> = { ...v, expectedDuration: duration, expectedW: size.width, expectedH: size.height, name: sink.location, transitions: result.transitions, overlays: result.overlays, graphics, layout: result.layout, encodeMs: Math.round(encodeMs), audioEncoder: result.audioEncoder };
      postRunning = true;
      // set when the file is final (after the FFmpeg audio step, desktop)
      lastExport = { ...done, ...(await postProcessAudio(sink.path, v.hasAudio, doc, task)) };
    } else {
      finished = { text: `Đã xuất "${sink.location}".`, detail: '' };
    }
  } catch (e) {
    if (e instanceof ExportCancelled) toast('info', 'Đã hủy xuất video. File dở dang đã bị xóa.');
    else toast('error', `Xuất video thất bại: ${(e as Error).message}`);
  } finally {
    postRunning = false;
    await gfx.close();
    task.done();
  }
  if (finished) await exportFinished(finished, sink.location, sink.path);
}

/**
 * 2.4 E (việc 0): after an export, ask whether to open the folder of the file
 * (desktop) or go back to the editor. "Không hỏi lại" lives in Cài đặt.
 */
async function exportFinished(f: { text: string; detail: string; warned?: boolean }, location: string, path: string | undefined): Promise<void> {
  const el = electron();
  if (!useSettings.getState().settings.askAfterExport) {
    if (!f.warned) toast('success', f.text, undefined, 9000);
    return;
  }
  const canOpen = !!(el?.showItemInFolder && path);
  const choice = await askChoice({
    title: 'Đã xuất video xong',
    message: `"${location}"${f.detail ? ` — ${f.detail}` : ''}.`,
    detail: canOpen ? `Lưu tại: ${path}` : 'File đã được lưu vào chỗ bạn chọn khi xuất (bản web không mở được thư mục).',
    options: canOpen
      ? [
          { id: 'back', label: 'Về màn hình dựng' },
          { id: 'open', label: 'Mở thư mục chứa file', kind: 'primary' },
        ]
      : [{ id: 'back', label: 'Về màn hình dựng', kind: 'primary' }],
    cancelId: 'back',
    testId: 'export-done',
  });
  if (choice === 'open' && path) await el?.showItemInFolder?.(path).catch(() => toast('error', 'Không mở được thư mục chứa file.'));
}

/**
 * 2.4 B: graphics layer of the export. Desktop: an offscreen window runs the
 * graphics runtime and the worker asks it for each frame that has graphics
 * (HTML subtitle presets included when subtitles are burned in). Web: no
 * capture window — warn that the file will not have the graphics and that
 * HTML subtitle presets are drawn in the classic style.
 */
async function prepareGraphics(
  doc: ProjectDoc,
  outW: number,
  outH: number,
  duration: number,
  burnSubs: boolean,
): Promise<{ ranges: Array<[number, number]> | null; provider?: GraphicsProvider; subtitlesInGraphics: boolean; layouts: boolean; close: () => Promise<GfxStats | null> }> {
  const none = { ranges: null, subtitlesInGraphics: false, layouts: false, close: async () => null };
  const el = electron();
  const htmlSubs = burnSubs && isHtmlPreset(subtitleStyle(doc));
  const transcript = useEditor.getState().transcript;
  const canCapture = !!el?.gfxOpen && !!el.gfxFrame && !!el.gfxClose;
  const scene = exportScene(doc, transcript, outW, outH, htmlSubs && canCapture);
  scene.items = scene.items.filter((it) => it.start < duration);
  const graphicCount = scene.items.filter((it) => it.kind === 'tpl').length;
  if (!canCapture) {
    if (graphicCount || htmlSubs) {
      const parts = [graphicCount ? `thiếu ${graphicCount} mục đồ họa (cả bố cục làm mờ, chia đôi, nền, phóng to)` : '', htmlSubs ? 'phụ đề vẽ theo kiểu Cổ điển' : ''].filter(Boolean);
      toast('warning', `Bản web chưa xuất được lớp đồ họa. Trong video xuất ra: ${parts.join('; ')}. Dùng bản Windows để xuất đủ.`, undefined, 12000);
    }
    return none;
  }
  if (!scene.items.length) return { ...none, layouts: true };
  const { fonts, missing } = await sceneFonts(sceneFamilies(scene), 'base64');
  if (missing.length) toast('warning', `Thiếu font ${missing.map((f) => `"${f}"`).join(', ')}: đồ họa dùng tạm Be Vietnam Pro.`, undefined, 9000);
  let opened: { id: number; scale: number };
  try {
    opened = await el!.gfxOpen!({ html: hostHtml(), scene, fonts, width: outW, height: outH });
  } catch (e) {
    throw new Error(`Không mở được lớp đồ họa để xuất: ${(e as Error).message}`);
  }
  let closed: Promise<GfxStats | null> | null = null;
  return {
    ranges: graphicsRanges(scene),
    provider: (t) => el!.gfxFrame!(opened.id, t),
    subtitlesInGraphics: htmlSubs,
    layouts: true,
    close: () => (closed ??= el!.gfxClose!(opened.id).catch(() => null)),
  };
}

let postRunning = false;

/**
 * 2.4 (desktop app): FFmpeg on the exported file — loudness normalised to
 * −14 LUFS (2 passes) and / or voice noise reduction. The picture is copied,
 * only the sound is encoded again; the file is replaced when it worked.
 */
async function postProcessAudio(
  path: string | undefined,
  hasAudio: boolean,
  doc: ProjectDoc,
  task: ReturnType<typeof startTask>,
): Promise<{ loudness?: { before?: number; after?: number; truePeak?: number }; denoised?: boolean }> {
  const el = electron();
  const { loudnorm } = doc.exportSettings;
  // 2.4 E: the voice already went through the noise filter in the tab Âm thanh
  const denoise = doc.exportSettings.denoise && !doc.source?.audioFx?.denoise;
  if (!el || !path || !hasAudio || (!loudnorm && !denoise)) return {};
  task.setLabel(loudnorm ? 'Đang chuẩn hóa âm lượng −14 LUFS (FFmpeg)…' : 'Đang lọc ồn giọng nói (FFmpeg)…');
  task.update(0);
  el.onToolsProgress((p) => {
    if (p.job === 'audio') task.update(p.pct, p.stage);
  });
  const r = await el.audioPost(path, { loudnorm: !!loudnorm, denoise: !!denoise, audioBitrate: audioBitrate(doc.exportSettings.quality) }).catch((e) => ({ ok: false as const, code: 'FAILED' as const, message: (e as Error).message }));
  if (r.ok) {
    const lu = (v?: number) => (v === undefined ? '?' : `${v.toFixed(1).replace('.', ',')} LUFS`);
    const tp = r.truePeak === undefined ? '' : `, đỉnh ${r.truePeak.toFixed(1).replace('.', ',')} dBTP`;
    toast('success', loudnorm ? `Đã chuẩn hóa âm lượng: ${lu(r.before)} → ${lu(r.after)}${tp}${denoise ? ', đã lọc ồn' : ''}.` : 'Đã lọc ồn giọng nói trong file xuất.', undefined, 9000);
    return { loudness: loudnorm ? { before: r.before, after: r.after, truePeak: r.truePeak } : undefined, denoised: !!denoise };
  }
  if (r.code === 'CANCELLED') toast('info', 'Đã hủy xử lý âm thanh: file xuất giữ âm thanh như lúc mã hóa.');
  else toast('warning', `Không xử lý được âm thanh (file xuất vẫn dùng được, âm thanh như lúc mã hóa): ${r.message}`, 'detail' in r ? r.detail : undefined, 15000);
  return {};
}

/** Added audio, "Video phủ" overlays, image overlays (decoded bitmaps), subtitles and fonts for the export worker. */
async function exportExtras(doc: ProjectDoc): Promise<Pick<ExportJob, 'music' | 'images' | 'overlays' | 'mainImages' | 'subtitles' | 'fonts' | 'sfx' | 'userSounds'>> {
  const total = timelineDuration(doc);
  const musicTrack = getTrack(doc, 'music');
  const music: ExportJob['music'] = [];
  const missing: string[] = [];
  if (!musicTrack?.muted) {
    for (const clip of items(doc, 'music')) {
      if (clip.start >= total) continue;
      const rt = assetRuntime(clip.assetId);
      if (!rt?.ref || rt.status !== 'ready') {
        missing.push(assetById(doc, clip.assetId)?.name ?? clip.assetId);
        continue;
      }
      music.push({ clip, source: rt.ref });
    }
  }
  // "Video phủ": picture from its own file (video) or a bitmap (picture); its sound joins the mix
  const overlays: ExportJob['overlays'] = [];
  const overlayTrack = getTrack(doc, 'overlay');
  for (const clip of overlaysInDrawOrder(items(doc, 'overlay'))) {
    if (clip.start >= total) continue;
    const asset = assetById(doc, clip.assetId);
    const rt = assetRuntime(clip.assetId);
    if (!asset || !rt || rt.status !== 'ready') {
      missing.push(asset?.name ?? clip.assetId);
      continue;
    }
    if (asset.kind === 'image') {
      if (!rt.image) {
        missing.push(asset.name);
        continue;
      }
      if (!overlayTrack?.hidden) overlays.push({ clip, srcW: rt.image.naturalWidth || asset.width || 512, srcH: rt.image.naturalHeight || asset.height || 512, bitmap: await createImageBitmap(rt.image) });
      continue;
    }
    if (!rt.ref) {
      missing.push(asset.name);
      continue;
    }
    if (!overlayTrack?.hidden) overlays.push({ clip, srcW: asset.width || 1280, srcH: asset.height || 720, source: rt.ref });
    if (!overlayTrack?.muted && asset.hasAudio && clip.volume > 0) {
      music.push({
        clip: { id: `ov_${clip.id}`, assetId: clip.assetId, sourceStart: clip.sourceStart, sourceEnd: clip.sourceEnd, start: clip.start, volume: clip.volume, speed: clip.speed || 1, fadeIn: 0, fadeOut: 0 },
        source: rt.ref,
      });
    }
  }
  const images: ExportJob['images'] = [];
  if (!getTrack(doc, 'image')?.hidden) {
    for (const clip of items(doc, 'image')) {
      if (clip.start >= total) continue;
      const rt = assetRuntime(clip.assetId);
      if (!rt?.image) {
        missing.push(assetById(doc, clip.assetId)?.name ?? clip.assetId);
        continue;
      }
      images.push({ clip, bitmap: await createImageBitmap(rt.image) });
    }
  }
  // pictures placed on the main track (image clips)
  const mainImages: ExportJob['mainImages'] = [];
  for (const id of new Set(mainClips(doc).filter((c) => c.kind === 'image' && c.assetId).map((c) => c.assetId!))) {
    const rt = assetRuntime(id);
    if (!rt?.image) {
      missing.push(assetById(doc, id)?.name ?? id);
      continue;
    }
    mainImages.push({ assetId: id, bitmap: await createImageBitmap(rt.image) });
  }
  // 2.4 D: sound effects (generated in the worker; user sounds decoded here)
  const sfx = getTrack(doc, 'sfx')?.muted ? [] : items(doc, 'sfx').filter((c) => c.start < total && c.volume > 0);
  const userSounds = await userSoundsFor(sfx);
  for (const c of sfx) if (!('gen' in c.sound) && !userSounds[c.sound.user]) missing.push(c.sound.name);
  if (missing.length) toast('warning', `Bỏ qua file thiếu khi xuất: ${Array.from(new Set(missing)).join(', ')}. Gắn lại ở thư viện để dùng.`);
  const subTrack = getTrack(doc, 'subtitle');
  const cues = items(doc, 'subtitle').filter((c) => c.start < total);
  const subtitles = doc.exportSettings.burnSubtitles && !subTrack?.hidden && cues.length ? { cues, style: subtitleStyle(doc) } : null;
  const titled = overlays.some((o) => o.clip.frame === 'mac' && !!o.clip.frameTitle);
  return { music, images, overlays, mainImages, subtitles, fonts: subtitles || titled ? SUBTITLE_FONT_FILES : [], sfx, userSounds };
}

/** Last verified export (read by E2E tests and the export dialog). */
export let lastExport:
  | (Awaited<ReturnType<typeof verifyOutput>> & { expectedDuration: number; expectedW: number; expectedH: number; name: string; transitions?: { morph: number; dissolve: number; other: number; fallback: number }; overlays?: { drawn: number; tilted: number; missing: number }; loudness?: { before?: number; after?: number; truePeak?: number }; denoised?: boolean; graphics?: { frames: number; empty: number; reused?: number; waitMs: number; captureMs: number; retries: number; scale: number }; layout?: { frames: number }; encodeMs?: number; audioEncoder?: string })
  | null = null;

/** Tests: forget the last export before starting another (a module binding cannot be set from outside). */
export function resetLastExport(): void {
  lastExport = null;
}
