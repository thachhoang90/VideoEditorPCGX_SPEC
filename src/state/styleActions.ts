// "AI học phong cách" (2.3.6): learn the editing formula of a reference video
// (YouTube link → temporary download in the Windows app, or a local file),
// show it as a Vietnamese summary, save it as <tên>.style.json. Only the
// formula is kept; the downloaded video is deleted right after the analysis.
import { create } from 'zustand';
import { STYLE_SCHEMA, SYSTEM_STYLE, stylePrompt } from '../ai/prompts';
import { mockMode } from '../ai/mock';
import {
  brollStats,
  energyDb,
  hookStats,
  localTips,
  motionStats,
  musicStats,
  pacingStats,
  transitionStats,
  type StyleFormula,
  type SubtitleLook,
} from '../core/styleMath';
import { applyStyle, styleOutSize, type StyleApplyOptions } from '../core/styleApply';
import { parseStyleFormula } from '../core/styleFormula';
import { buildLearnedKit, clusterColors, kitPromptLines, kitSchema, mockKitReading, paletteFrames, parseKitReading, sfxStats, type KitReading } from '../graphics/styleKit';
import { mainClips } from '../core/timeline';
import { runAnalysisOnce, runStyleWorker } from '../media/analysisRunner';
import { probeSource, type SourceRef } from '../media/source';
import { electron } from '../platform/electron';
import { maskSecrets, useSettings } from '../storage/settings';
import { geminiJson } from './aiActions';
import { askChoice } from './choice';
import { requestConsent } from './consent';
import { startTask, toast, useEditor } from './store';
import { setLearnedStyle } from './learnedStyleActions';

/** Longer reference videos are measured on their first 10 minutes. */
export const STYLE_MAX_SECONDS = 600;
export const STYLE_TASK = 'AI học phong cách';

interface StyleState {
  open: boolean;
  phase: 'input' | 'working' | 'result';
  progress: number | null;
  stage: string;
  formula: StyleFormula | null;
  error?: string;
  /** 2.3.8: last lines of the yt-dlp log (shown under "Chi tiết lỗi"). */
  errorDetail?: string;
  /** 2.3.8: offer "Cập nhật yt-dlp rồi thử lại". */
  canUpdate?: boolean;
  /** 2.3.8: link of the last YouTube attempt (for "thử lại"). */
  lastUrl?: string;
  /** 2.3.8: what the last "Áp dụng phong cách" did. */
  applied?: string[];
  /** Message about the deleted download (shown under the summary). */
  cleanupNote?: string;
}

export const useStyleLearn = create<StyleState>(() => ({ open: false, phase: 'input', progress: null, stage: '', formula: null }));

let cancelers: Array<() => void> = [];
let busy = false;

export function openStyleLearn(): void {
  useStyleLearn.setState({ open: true, error: undefined, errorDetail: undefined, canUpdate: false });
}

export function closeStyleLearn(): void {
  if (busy) cancelStyleLearn();
  useStyleLearn.setState({ open: false });
}

export function cancelStyleLearn(): void {
  for (const c of cancelers) c();
  cancelers = [];
  void electron()?.styleCancel();
}

export function resetStyleLearn(): void {
  useStyleLearn.setState({ phase: 'input', formula: null, error: undefined, errorDetail: undefined, canUpdate: false, cleanupNote: undefined, progress: null, stage: '', applied: undefined });
}

function progress(p: number | null, stage: string): void {
  useStyleLearn.setState({ progress: p, stage });
}

function aiAvailable(): boolean {
  return !!mockMode() || !!useSettings.getState().keys.gemini;
}

/** YouTube link: Windows app downloads it to a temp folder with yt-dlp. */
export async function learnFromYoutube(url: string, name: string, useAi: boolean, opts: { updateFirst?: boolean } = {}): Promise<'done' | 'pick-file' | 'failed'> {
  const el = electron();
  if (!el) {
    useStyleLearn.setState({ error: 'Bản web không tải được video YouTube (trình duyệt chặn). Hãy dùng bản Windows, hoặc chọn file video có sẵn trên máy.', errorDetail: undefined, canUpdate: false });
    return 'pick-file';
  }
  if (busy) return 'failed';
  busy = true;
  useStyleLearn.setState({ phase: 'working', error: undefined, errorDetail: undefined, canUpdate: false, cleanupNote: undefined, lastUrl: url });
  const task = startTask(STYLE_TASK, cancelStyleLearn);
  let dir: string | null = null;
  try {
    if (opts.updateFirst) {
      progress(null, 'Đang cập nhật yt-dlp…');
      try {
        const t = await el.styleUpdateTool();
        toast('info', `yt-dlp ${t.version}`);
      } catch (e) {
        toast('warning', `Không cập nhật được yt-dlp: ${(e as Error).message}`);
      }
    }
    progress(null, 'Đang tải video về thư mục tạm…');
    el.onStyleProgress((p) => progress(p.pct * 0.3, `Đang tải video về thư mục tạm… ${Math.round(p.pct * 100)}%`));
    let r = await el.styleDownload(url);
    if (!r.ok && r.code === 'NO_TOOL') {
      const c = await askChoice({
        title: 'Cần công cụ tải video',
        message: 'Để tải video YouTube, app dùng yt-dlp (công cụ mã nguồn mở, khoảng 18 MB, tải từ trang GitHub chính thức của yt-dlp). Tải về máy một lần?',
        detail: 'Hoặc chọn file video có sẵn trên máy để phân tích thay.',
        options: [
          { id: 'cancel', label: 'Hủy' },
          { id: 'pick', label: 'Chọn file trên máy' },
          { id: 'install', label: 'Tải yt-dlp', kind: 'primary' },
        ],
        cancelId: 'cancel',
        testId: 'ytdlp-dialog',
      });
      if (c === 'pick') {
        useStyleLearn.setState({ phase: 'input' });
        return 'pick-file';
      }
      if (c !== 'install') {
        useStyleLearn.setState({ phase: 'input' });
        return 'failed';
      }
      progress(null, 'Đang tải yt-dlp…');
      await el.styleInstallTool();
      progress(null, 'Đang tải video về thư mục tạm…');
      r = await el.styleDownload(url);
    }
    if (!r.ok) {
      if (r.code === 'CANCELLED') {
        useStyleLearn.setState({ phase: 'input', error: 'Đã hủy.' });
        return 'failed';
      }
      useStyleLearn.setState({
        phase: 'input',
        error: `Không tải được video: ${r.message} Bạn có thể chọn file video có sẵn trên máy để phân tích thay.`,
        errorDetail: 'detail' in r ? r.detail : undefined,
        canUpdate: 'canUpdate' in r ? !!r.canUpdate : false,
      });
      return 'pick-file';
    }
    dir = r.dir;
    const st = await el.statFile(r.path);
    const mediaUrl = await el.registerMedia(r.path);
    const ref: SourceRef = { kind: 'url', url: mediaUrl, name: r.title || 'video YouTube', size: st?.size ?? 0 };
    let audioRef: SourceRef | undefined;
    if (r.audioPath) {
      const ast = await el.statFile(r.audioPath);
      audioRef = { kind: 'url', url: await el.registerMedia(r.audioPath), name: 'audio', size: ast?.size ?? 0 };
    }
    for (const n of r.notes ?? []) toast('warning', n);
    await analyzeReference(ref, { type: 'youtube', label: url, name: name || r.title || 'Phong cách mới', useAi, audioRef });
    return 'done';
  } catch (e) {
    if ((e as DOMException)?.name === 'AbortError') {
      useStyleLearn.setState({ phase: 'input', error: 'Đã hủy.' });
    } else useStyleLearn.setState({ phase: 'input', error: maskSecrets((e as Error).message ?? String(e)) });
    return 'failed';
  } finally {
    if (dir) {
      const ok = await el.styleCleanup(dir).catch(() => false);
      useStyleLearn.setState({ cleanupNote: ok ? 'Đã xóa video tải về khỏi thư mục tạm.' : 'Không xóa được thư mục tạm; app sẽ xóa khi đóng.' });
    }
    busy = false;
    task.done();
  }
}

/** A video file already on this computer (web and Windows). */
export async function learnFromFile(file: File, name: string, useAi: boolean): Promise<void> {
  if (busy) return;
  busy = true;
  useStyleLearn.setState({ phase: 'working', error: undefined, cleanupNote: undefined });
  const task = startTask(STYLE_TASK, cancelStyleLearn);
  try {
    await analyzeReference({ kind: 'file', file }, { type: 'file', label: file.name, name: name || file.name.replace(/\.[^.]+$/, ''), useAi });
    useStyleLearn.setState({ cleanupNote: 'File của bạn không bị sửa hay sao chép; app chỉ đọc để đo.' });
  } catch (e) {
    if ((e as DOMException)?.name === 'AbortError') useStyleLearn.setState({ phase: 'input', error: 'Đã hủy.' });
    else useStyleLearn.setState({ phase: 'input', error: maskSecrets((e as Error).message ?? String(e)) });
  } finally {
    busy = false;
    task.done();
  }
}

async function analyzeReference(ref: SourceRef, o: { type: 'youtube' | 'file'; label: string; name: string; useAi: boolean; audioRef?: SourceRef }): Promise<void> {
  progress(null, 'Đang đọc video…');
  const info = await probeSource(ref);
  const seconds = Math.min(info.duration, STYLE_MAX_SECONDS);

  // 1. scenes, audio, faces (the normal analysis, on this video only)
  const an = runAnalysisOnce(
    {
      source: ref,
      audioSource: o.audioRef,
      duration: info.duration,
      width: info.width,
      height: info.height,
      fps: info.fps,
      hasAudio: info.hasAudio || !!o.audioRef,
      skipAudio: false,
      baseUrl: import.meta.env.BASE_URL,
      limit: seconds,
    },
    (p, stage) => progress(0.3 + p * 0.45, stage),
  );
  cancelers.push(an.cancel);
  const a = await an.promise;

  // 2. zoom / shake + frames for the AI reader
  // 2.4 E.3: 3 hook frames + 13 spread over the rest (palette, graphics read by the AI)
  const rest = Array.from({ length: 13 }, (_, k) => 3 + ((seconds - 3.5) * (k + 1)) / 14).filter((t) => t > 3 && t < seconds - 0.2);
  const frameTimes = [0.5, 1.5, 2.5].filter((t) => t < seconds).concat(rest);
  const cutTimes = a.scenes.map((sc) => sc.start).filter((t) => t > 0.7 && t < seconds - 0.7);
  const sw = runStyleWorker({ source: ref, seconds, width: info.width, height: info.height, sampleFps: 4, frameTimes, cutTimes }, (p, stage) => progress(0.75 + p * 0.15, stage));
  cancelers.push(sw.cancel);
  const sres = await sw.promise;
  cancelers = [];

  // 3. numbers
  const scenes = a.scenes.filter((s) => s.start < seconds);
  const db = a.audio ? energyDb(a.audio) : null;
  const rate = a.audio?.rate ?? 50;
  const pacing = pacingStats(scenes, seconds);
  const motion = motionStats(sres.motion, seconds);
  const transitions = transitionStats(sres.transitions ?? []);
  const hook = hookStats(scenes, a.reframe, db, rate, sres.motion);
  const broll = brollStats(scenes, a.reframe, seconds);
  const music = db ? musicStats(db, !!a.audio?.speechLikely, seconds, rate) : { present: false, belowVoiceDb: null, relative: null, loudness: -80, description: 'Video không có âm thanh.' };
  const sfx = db ? sfxStats(db, rate, seconds) : { present: false, perMinute: 0, count: 0 };
  const swatches = sres.swatches ?? [];
  let reading: KitReading | null = null;

  // 4. the AI reader: subtitle look, what the hook does (optional)
  let subtitles: SubtitleLook = { found: false };
  let aiReader: string | null = null;
  let aiTips: string[] = [];
  let hookDesc: string | undefined;
  let brollDesc: string | undefined;
  if (o.useAi && aiAvailable() && sres.frames.length) {
    const ok = await requestConsent([{ provider: 'google', what: `${sres.frames.length} ảnh khung hình (512 px) của video mẫu và số liệu đo được, để đọc kiểu phụ đề, hook và bộ phong cách đồ họa`, bytes: sres.frames.reduce((n, f) => n + (f.data.length * 3) / 4, 0) }]);
    if (ok) {
      progress(0.92, 'AI đang xem khung hình…');
      try {
        const numbers = [
          `- Cảnh: ${pacing.shots}, dài trung bình ${pacing.avgShot}s, ${pacing.cutsPerMinute} lần cắt/phút`,
          `- 3 giây đầu: ${hook.cuts} lần cắt, chuyển động ${hook.motion}`,
          `- Zoom: ${motion.punchIns} zoom giật, ${motion.smoothZooms} zoom chậm; rung ${motion.shakes} lần`,
          `- B-roll: ${broll.applicable ? `${broll.count} lần` : 'không áp dụng'}`,
          `- Âm thanh: ${music.description}`,
        ].join('\n');
        let text: string;
        if (mockMode()) {
          text = JSON.stringify({
            subtitles: { found: true, position: 'dưới', posY: 0.72, sizePct: 0.055, color: '#FFFFFF', outline: true, outlineColor: '#000000', box: false, wordsPerLine: 4, linesPerCue: 2, uppercase: false, emphasis: 'đổi màu vàng cho từ khóa', emphasisColor: '#FFD400', fontStyle: 'chữ đậm không chân', animation: 'bật lên từng cụm' },
            hook: 'Mở bằng câu hỏi gây tò mò, cắt nhanh 2 cảnh',
            broll: 'Ảnh minh họa toàn khung xen giữa lời nói',
            overall: 'Nhịp nhanh, phụ đề to ở nửa dưới, nhấn từ khóa bằng màu',
            tips: ['Mở đầu bằng câu hỏi trong 3 giây', 'Giữ mỗi cảnh dưới 3 giây', 'Nhấn từ khóa bằng màu vàng'],
            kit: mockKitReading(swatches),
          });
        } else {
          const parts = [
            { text: stylePrompt({ frames: sres.frames, seconds, numbers }) + kitPromptLines(sres.frames.length) },
            ...sres.frames.map((f) => ({ inlineData: { mimeType: 'image/jpeg', data: f.data } })),
          ];
          const ac = new AbortController();
          cancelers.push(() => ac.abort());
          const schema = { ...STYLE_SCHEMA, properties: { ...STYLE_SCHEMA.properties, kit: kitSchema() } };
          text = (await geminiJson({ system: SYSTEM_STYLE, parts, schema, temperature: 0.2, signal: ac.signal, step: (l) => progress(0.93, l), label: 'AI đang xem khung hình' })).text;
          cancelers = [];
        }
        const j = JSON.parse(text.replace(/^```(?:json)?|```$/g, ''));
        subtitles = cleanLook(j?.subtitles);
        hookDesc = typeof j?.hook === 'string' ? j.hook.slice(0, 300) : undefined;
        brollDesc = typeof j?.broll === 'string' ? j.broll.slice(0, 300) : undefined;
        aiTips = Array.isArray(j?.tips) ? j.tips.filter((x: unknown) => typeof x === 'string').slice(0, 5).map((x: string) => x.slice(0, 200)) : [];
        aiReader = mockMode() ? 'provider giả lập' : 'Gemini';
        reading = parseKitReading(j?.kit, sres.frames.length);
      } catch (e) {
        if ((e as DOMException)?.name === 'AbortError') throw e;
        toast('warning', `AI không đọc được khung hình (${maskSecrets((e as Error).message)}). Công thức chỉ gồm số liệu đo được.`);
      }
    }
  }

  // 2.4 E.3: the style kit — colours measured on the frames with graphics, the rest read by the AI
  const kit = swatches.length
    ? buildLearnedKit({ clusters: clusterColors(paletteFrames(swatches, reading?.frames)), reading, reader: reading ? aiReader : null, look: subtitles, frames: swatches.length, sfx })
    : undefined;
  const base = { pacing, hook: { ...hook, description: hookDesc }, subtitles, motion, broll: { ...broll, description: brollDesc }, music, transitions };
  const formula: StyleFormula = {
    app: 'video-editor-pcgx',
    kind: 'style-formula',
    version: 3,
    name: o.name.trim() || 'Phong cách mới',
    createdAt: new Date().toISOString(),
    source: { type: o.type, label: o.label, duration: Math.round(info.duration * 10) / 10, analysedSeconds: Math.round(seconds * 10) / 10, width: info.width, height: info.height, fps: Math.round(info.fps * 100) / 100 },
    ...base,
    tips: [...localTips(base), ...aiTips],
    aiReader,
    ...(kit ? { kit } : {}),
  };
  progress(1, 'Xong');
  useStyleLearn.setState({ phase: 'result', formula });
  // 2.4 E (việc 0): the new style is used by the tabs AI short video / AI edit Video
  setLearnedStyle(formula);
  toast('success', `Đã học phong cách "${formula.name}". Đã chọn làm phong cách cho tab AI short video và AI edit Video.`);
}

function hex(v: unknown): string | undefined {
  return typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v.trim()) ? v.trim().toUpperCase() : undefined;
}
function numIn(v: unknown, lo: number, hi: number): number | undefined {
  const n = Number(v);
  return Number.isFinite(n) && n >= lo && n <= hi ? Math.round(n * 1000) / 1000 : undefined;
}
function text(v: unknown, max = 120): string | undefined {
  return typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : undefined;
}

/** Keep only well-formed fields of the AI answer (no free text from the video). */
function cleanLook(v: any): SubtitleLook {
  if (!v || typeof v !== 'object' || !v.found) return { found: false };
  const pos = ['trên', 'giữa', 'dưới'].includes(v.position) ? v.position : undefined;
  return {
    found: true,
    position: pos,
    posY: numIn(v.posY, 0, 1),
    sizePct: numIn(v.sizePct, 0.01, 0.25),
    color: hex(v.color),
    outline: typeof v.outline === 'boolean' ? v.outline : undefined,
    outlineColor: hex(v.outlineColor),
    box: typeof v.box === 'boolean' ? v.box : undefined,
    boxColor: hex(v.boxColor),
    wordsPerLine: numIn(v.wordsPerLine, 1, 20),
    linesPerCue: numIn(v.linesPerCue, 1, 4),
    uppercase: typeof v.uppercase === 'boolean' ? v.uppercase : undefined,
    emphasis: text(v.emphasis),
    emphasisColor: hex(v.emphasisColor),
    fontStyle: text(v.fontStyle),
    animation: text(v.animation),
  };
}

function fileName(name: string): string {
  return `${name.replace(/[\\/:*?"<>|]/g, '_').trim() || 'phong-cach'}.style.json`;
}

/** Save the formula as <tên>.style.json. */
export async function saveFormula(f: StyleFormula, name: string): Promise<boolean> {
  const formula = { ...f, name: name.trim() || f.name };
  const json = JSON.stringify(formula, null, 2);
  const fname = fileName(formula.name);
  const el = electron();
  try {
    if (el) {
      const p = await el.showSaveDialog({ defaultPath: fname, filters: [{ name: 'Công thức phong cách', extensions: ['json'] }] });
      if (!p) return false;
      await el.writeTextFile(p, json);
    } else {
      const w = window as unknown as { showSaveFilePicker?: (o: unknown) => Promise<FileSystemFileHandle> };
      if (typeof w.showSaveFilePicker === 'function') {
        const h = await w.showSaveFilePicker({ suggestedName: fname, types: [{ description: 'Công thức phong cách', accept: { 'application/json': ['.json'] } }] });
        const wr = await h.createWritable();
        await wr.write(json);
        await wr.close();
      } else {
        const a = document.createElement('a');
        a.href = URL.createObjectURL(new Blob([json], { type: 'application/json' }));
        a.download = fname;
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
      }
    }
    useStyleLearn.setState({ formula });
    // keep the name of the style used by the AI tabs in step with the saved file
    const cur = useEditor.getState().doc.learnedStyle;
    if (cur && cur.formula.createdAt === f.createdAt && cur.formula.name !== formula.name) {
      useEditor.getState().commit('Đổi tên phong cách', (d) => (d.learnedStyle ? { ...d, learnedStyle: { ...d.learnedStyle, formula } } : d));
    }
    toast('success', `Đã lưu công thức "${fname}".`);
    return true;
  } catch (e) {
    if ((e as DOMException)?.name !== 'AbortError') toast('error', `Không lưu được công thức: ${(e as Error).message}`);
    return false;
  }
}

/** Open a saved .style.json and show its summary. */
export async function openFormulaFile(file: File): Promise<void> {
  try {
    let j: unknown;
    try {
      j = JSON.parse(await file.text());
    } catch {
      throw new Error('File không đọc được (không phải JSON).');
    }
    const r = parseStyleFormula(j);
    if (!r.formula) throw new Error(r.error);
    if (r.note) toast('warning', r.note);
    useStyleLearn.setState({ phase: 'result', formula: r.formula, error: undefined, cleanupNote: undefined, applied: undefined });
    setLearnedStyle(r.formula);
  } catch (e) {
    useStyleLearn.setState({ error: (e as Error).message });
  }
}

/**
 * 2.3.8: apply the formula to the current project — pacing, zooms,
 * transitions, shake, subtitles, B-roll pictures and music (core/styleApply.ts).
 * One step in the undo history.
 */
export function applyFormulaToProject(f: StyleFormula, o: StyleApplyOptions): string[] {
  const st = useEditor.getState();
  if (!st.doc.source || !mainClips(st.doc).length) {
    toast('error', 'Nạp video và có ít nhất một đoạn trên timeline trước khi áp dụng phong cách.');
    return [];
  }
  if (!Object.values(o).some(Boolean)) {
    toast('info', 'Chưa chọn mục nào để áp dụng.');
    return [];
  }
  const out = styleOutSize(st.doc.aspect);
  let report: string[] = [];
  st.commit(`Áp dụng phong cách "${f.name}"`, (d) => {
    const r = applyStyle(d, f, o, {
      words: st.transcript?.words ?? null,
      out,
      images: d.assets.filter((a) => a.kind === 'image'),
      audios: d.assets.filter((a) => a.kind === 'audio'),
    });
    report = r.report;
    return r.doc;
  });
  useStyleLearn.setState({ applied: report });
  toast('success', `Đã áp dụng phong cách "${f.name}" (${report.length} mục). Có thể Hoàn tác (Ctrl+Z).`, undefined, 6000);
  return report;
}

/** Only the subtitle part (kept for older callers). */
export function applyFormulaSubtitles(f: StyleFormula): void {
  if (!f.subtitles.found) {
    toast('info', 'Công thức này chưa có kiểu phụ đề.');
    return;
  }
  applyFormulaToProject(f, { pacing: false, zoom: false, transitions: false, shake: false, subtitles: true, broll: false, music: false });
}
