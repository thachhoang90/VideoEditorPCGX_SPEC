// "Tối ưu video có thoại bằng AI" (2.3.6) / tab "AI edit Video" (2.3.8):
// ElevenLabs transcribes the audio (word timings), Gemini reads the transcript
// and points out retakes / stumbles / fillers / off-script talk, local rules
// add long silences, fillers and word repeats; 2.3.8 then moves every cut edge
// to the quietest point of the audio, drops useless tiny cuts, smooths the
// jump cuts (morph cut by default) and rebuilds the subtitles from the words
// that remain. The cut script / subtitles windows (cutEditActions.ts) read the
// edit back from the timeline itself.
import { CLEANUP_SCHEMA, SYSTEM_CLEANUP, cleanupPrompt } from '../ai/prompts';
import { transcribeElevenLabs } from '../ai/elevenlabs';
import { mockMode, mockSpeechTranscript } from '../ai/mock';
import {
  applyCuts,
  DEFAULT_CLEANUP,
  detectCuts,
  jumpCutCount,
  mergeCuts,
  REASON_LABEL,
  refineCuts,
  smoothJumpCuts,
  snapToWords,
  type CleanupCut,
  type CleanupOptions,
  type CutReason,
  type EnergyEnvelope,
} from '../core/speechCleanup';
import { formatBytes } from '../core/format';
import { mapWordsToTimeline, segmentOptionsFor, wordsToCues } from '../core/subtitles';
import { isImageClip, mainClips, withMainClips } from '../core/timeline';
import { items, setCues, subtitleStyle } from '../core/tracks';
import { formatSentences, wordsToSentences } from '../core/transcript';
import type { CleanupLog, Clip, ProjectDoc, SmoothKind, Transcript, TranscriptWord } from '../core/types';
import type { SourceRef } from '../media/source';
import { extractAudio } from '../media/aiMediaClient';
import { computeEnergy, energyFromAnalysis } from '../media/energyClient';
import { engine } from '../media/player';
import { maskSecrets, useSettings } from '../storage/settings';
import { geminiJson, transcribeWithGemini } from './aiActions';
import { askChoice } from './choice';
import { requestConsent, type ConsentItem } from './consent';
import { setDialog, startTask, toast, useEditor } from './store';
import { announceLearnedStyle, withLearnedStyle } from './learnedStyleActions';

export const CLEANUP_TASK = 'Tối ưu video có thoại';

let running = false;

/** An "AI edit Video" job (step 1, step 2, cut at once, filler scan) is running. */
export function isCleanupRunning(): boolean {
  return running;
}

export function cleanupOptions(doc: ProjectDoc): CleanupOptions {
  return { ...DEFAULT_CLEANUP, ...(doc.short.cleanup ?? {}) };
}

interface BuildOptions {
  smooth: SmoothKind;
  smoothDur: number;
  regenSubs: boolean;
  log: Omit<CleanupLog, 'removed' | 'cuts' | 'smooth'>;
}

/**
 * The edited project for a cut list: start from `base` (the main-track clips
 * before any cut), remove the cuts, smooth the jump cuts, rebuild the
 * subtitles from the words that remain (or let the old ones follow).
 */
export function buildCleanup(d: ProjectDoc, base: Clip[], cuts: CleanupCut[], words: TranscriptWord[], o: BuildOptions): { doc: ProjectDoc; removed: number; madeSubs: number } {
  const start = withMainClips(d, base.map((c) => ({ ...c })));
  const r = applyCuts(start, cuts);
  let nd = withMainClips(r.doc, smoothJumpCuts(mainClips(r.doc), o.smooth, o.smoothDur));
  let madeSubs = 0;
  if (o.regenSubs || !items(d, 'subtitle').length) {
    const style = subtitleStyle(d);
    const cues = wordsToCues(mapWordsToTimeline(words, mainClips(nd)), segmentOptionsFor(style));
    madeSubs = cues.length;
    nd = setCues(nd, cues);
  }
  nd = { ...nd, cleanupLog: { ...o.log, removed: r.removed, cuts, smooth: { kind: o.smooth, dur: o.smoothDur } } };
  return { doc: nd, removed: r.removed, madeSubs };
}

/** What "AI edit Video" needs before anything (video, sound, keys). */
export interface CleanupStart {
  src: NonNullable<ProjectDoc['source']>;
  ref: SourceRef;
  mock: boolean;
  keys: ReturnType<typeof useSettings.getState>['keys'];
  settings: ReturnType<typeof useSettings.getState>['settings'];
}

export function cleanupPrecheck(): CleanupStart | null {
  const st = useEditor.getState();
  const src = st.doc.source;
  const ref = st.sourceRef;
  if (!src || !ref || st.sourceStatus !== 'ready') {
    toast('error', 'Nạp video trước khi tối ưu.');
    return null;
  }
  if (!src.hasAudio) {
    toast('error', 'Video không có âm thanh: không có lời thoại để tối ưu.');
    return null;
  }
  if (!mainClips(st.doc).some((c) => !isImageClip(c))) {
    toast('error', 'Timeline không có đoạn video nào.');
    return null;
  }
  const mock = !!mockMode();
  const { keys, settings } = useSettings.getState();
  if (!mock && !keys.elevenlabs && !keys.gemini) {
    toast('error', 'Cần API key ElevenLabs (chép lời) và Gemini (đọc bản chép lời) trong Cài đặt.');
    setDialog('settings', true);
    return null;
  }
  return { src, ref, mock, keys, settings };
}

/** Ask to send the sound / the transcript (what is not already in the project). */
export async function cleanupConsent(c: CleanupStart): Promise<boolean> {
  const existing = useEditor.getState().transcript;
  const reuse = !!existing && !existing.approximate && existing.words.length > 0;
  const useEl = c.mock || !!c.keys.elevenlabs;
  const useGemini = c.mock || !!c.keys.gemini;
  const duration = c.src.duration;
  const consent: ConsentItem[] = [];
  if (!reuse) consent.push({ provider: useEl ? 'elevenlabs' : 'google', what: 'Âm thanh của video (AAC mono ~64 kbps) để chép lời', bytes: Math.round((duration * 64_000) / 8) });
  if (useGemini) consent.push({ provider: 'google', what: 'Bản chép lời dạng văn bản (mốc thời gian) để tìm đoạn nói lại, nói vấp, hậu trường', bytes: Math.round(duration * 18) });
  return requestConsent(consent);
}

/** A running job: progress, cancel. */
export interface JobCtl {
  step: (label: string, p: number | null) => void;
  signal: AbortSignal;
  setCancel: (fn: (() => void) | null) => void;
}

// the level curve of the source (100 values a second), kept for step 2 / the filler scan
let envCache: { ref: SourceRef; env: EnergyEnvelope } | null = null;

/**
 * Audio level of the source (cut edges go to the quietest point; speech
 * without words). The fake transcript of the test mode does not match the
 * real audio: skipped there unless `&mockEnergy`.
 */
export async function sourceEnvelope(ref: SourceRef, duration: number, job: JobCtl, at = 0.5): Promise<{ env: EnergyEnvelope | null; note: string }> {
  if (mockMode() && !new URLSearchParams(window.location.search).has('mockEnergy')) return { env: null, note: '' };
  if (envCache?.ref === ref) return { env: envCache.env, note: '' };
  try {
    job.step('Đang đo mức âm thanh để đặt điểm cắt…', at);
    const j = computeEnergy(ref, duration, (p) => job.step('Đang đo mức âm thanh để đặt điểm cắt…', at + p * 0.1));
    job.setCancel(j.cancel);
    const env = await j.promise;
    job.setCancel(null);
    envCache = { ref, env };
    return { env, note: '' };
  } catch (e) {
    job.setCancel(null);
    if ((e as DOMException)?.name === 'AbortError') throw e;
    const env = energyFromAnalysis(useEditor.getState().analysis?.audio);
    return { env, note: env ? '' : ' (không đo được mức âm thanh: điểm cắt theo mốc chép lời)' };
  }
}

export interface SpeechAnalysis {
  words: TranscriptWord[];
  /** "ElevenLabs Scribe v2 + Gemini (…)" */
  source: string;
  env: EnergyEnvelope | null;
  opts: CleanupOptions;
  /** Local rules and Gemini, source time, not merged. */
  local: CleanupCut[];
  gem: CleanupCut[];
  topic?: string;
  sections?: Array<{ start: number; title: string }>;
}

/**
 * Transcript (reused when the project has one), level curve, local rules and
 * Gemini's reading. Nothing on the timeline changes. null: no speech.
 */
export async function analyzeSpeech(c: CleanupStart, job: JobCtl): Promise<SpeechAnalysis | null> {
  const { mock, keys, settings, ref, src } = c;
  const step = job.step;
  const existing = useEditor.getState().transcript;
  const reuse = !!existing && !existing.approximate && existing.words.length > 0;
  const useEl = mock || !!keys.elevenlabs;
  const useGemini = mock || !!keys.gemini;
  const duration = src.duration;
  // 1. transcript (source time)
  let transcript: Transcript;
  let source: string;
  if (reuse) {
    transcript = existing!;
    source = 'bản chép lời đã có trong dự án';
  } else if (mock) {
    transcript = mockSpeechTranscript();
    source = 'provider giả lập';
    // kept like a real one: the cut script and "Phụ đề sau cắt" read the words from the project
    useEditor.setState((s) => ({ transcript, revision: s.revision + 1 }));
  } else {
    step('Đang tách âm thanh…', 0);
    const j = extractAudio(ref, (p) => step('Đang tách âm thanh…', p * 0.25));
    job.setCancel(j.cancel);
    const audio = await j.promise;
    job.setCancel(null);
    if (useEl) {
      step(`Đang chép lời bằng ElevenLabs (${formatBytes(audio.size)})…`, 0.3);
      transcript = await transcribeElevenLabs(audio, {
        key: keys.elevenlabs,
        language: settings.transcribeLanguage,
        fileName: 'audio.aac',
        signal: job.signal,
        onRetry: (n) => step(`ElevenLabs bận (HTTP ${n.status}): thử lại sau ${Math.round(n.delayMs / 1000)} giây…`, 0.3),
      });
      source = 'ElevenLabs Scribe v2';
    } else {
      step('Đang chép lời bằng Gemini…', 0.3);
      transcript = await transcribeWithGemini(audio, keys.gemini, settings.geminiModel, settings.transcribeLanguage, job.signal, (s) => step(s, 0.35));
      source = 'Gemini (mốc thời gian gần đúng)';
      toast('warning', 'Không có key ElevenLabs: chép lời bằng Gemini, điểm cắt kém chính xác hơn.');
    }
    useEditor.setState((s) => ({ transcript, revision: s.revision + 1 }));
  }
  const words = transcript.words;
  if (!words.length) {
    toast('warning', 'Không nhận ra lời nói nào trong video.');
    return null;
  }

  // 2. audio level
  const { env, note: envNote } = await sourceEnvelope(ref, duration, job);

  // 3. local rules
  const opts = cleanupOptions(useEditor.getState().doc);
  step('Đang tìm khoảng lặng, tiếng đệm, lặp từ…', 0.62);
  const local = detectCuts(words, duration, opts);

  // 4. Gemini reads the transcript (retakes, stumbles, off-script talk…)
  let gem: CleanupCut[] = [];
  let topic: string | undefined;
  let sections: Array<{ start: number; title: string }> | undefined;
  if (useGemini && !mock) {
    try {
      const lines = formatSentences(wordsToSentences(words, { maxWords: 18, pause: 0.45 }));
      const { text } = await geminiJson({
        system: SYSTEM_CLEANUP,
        parts: [{ text: cleanupPrompt(lines) }],
        schema: CLEANUP_SCHEMA,
        temperature: 0,
        signal: job.signal,
        step: (l) => step(l, 0.75),
        label: 'Gemini đang đọc bản chép lời',
      });
      const g = parseGeminiCleanup(text, duration, opts);
      gem = snapToWords(g.cuts, words);
      topic = g.topic;
      sections = g.sections;
    } catch (e) {
      if ((e as DOMException)?.name === 'AbortError') throw e;
      toast('warning', `Gemini không trả lời được (${maskSecrets((e as Error).message)}). Chỉ dùng quy tắc tự động.`);
    }
  } else if (mock) {
    topic = 'Bài học giữ ấm cho trẻ (giả lập)';
    sections = words.length ? [{ start: words[0].start, title: 'Mở đầu' }, ...(words.length > 12 ? [{ start: words[12].start, title: 'Bài học đầu tiên' }] : [])] : [];
  }
  return { words, source: `${source}${gem.length ? ' + Gemini' : ''}${envNote}`, env, opts, local, gem, topic, sections };
}

/** Start a job in the task bar (one "AI edit Video" job at a time). */
export function startCleanupJob(): { job: JobCtl; done: () => void } | null {
  if (running) return null;
  running = true;
  const ac = new AbortController();
  let cancelJob: (() => void) | null = null;
  const task = startTask(CLEANUP_TASK, () => {
    ac.abort();
    cancelJob?.();
  });
  return {
    job: { step: (label, p) => task.update(p, label), signal: ac.signal, setCancel: (fn) => (cancelJob = fn) },
    done: () => {
      running = false;
      task.done();
    },
  };
}

/** "Cắt luôn, không duyệt": analyse and cut in one go (one undo step). */
export async function runSpeechCleanup(): Promise<void> {
  if (running) return;
  const c = cleanupPrecheck();
  if (!c) return;
  const choice = await askChoice({
    title: 'Tối ưu video có thoại bằng AI (cắt luôn)',
    message:
      'App sẽ chép lời bằng ElevenLabs, nhờ Gemini đọc bản chép lời, rồi tự cắt: khoảng lặng dài, tiếng đệm (à, ừ, ừm, ờ), lặp từ, nói vấp, câu nói lại (giữ lần nói sau cùng) và lời hậu trường. Điểm cắt được đặt vào chỗ lặng nhất của âm thanh, các điểm cắt được làm mượt theo tùy chọn.',
    detail: 'Chế độ này cắt ngay, không qua Kịch bản duyệt. Danh sách các đoạn đã cắt hiện trong bảng nhật ký ngay dưới nút. Có thể Hoàn tác (Ctrl+Z).',
    options: [
      { id: 'cancel', label: 'Hủy, quay lại' },
      { id: 'ok', label: 'Xác nhận tối ưu video', kind: 'primary' },
    ],
    cancelId: 'cancel',
    testId: 'cleanup-dialog',
  });
  if (choice !== 'ok') return;
  if (!(await cleanupConsent(c))) return;
  const j = startCleanupJob();
  if (!j) return;
  const { job } = j;
  try {
    const a = await analyzeSpeech(c, job);
    if (!a) return;
    const { words, opts, env } = a;
    const duration = c.src.duration;
    job.step('Đang đặt điểm cắt vào chỗ lặng…', 0.85);
    const cuts = refineCuts(mergeCuts([...a.local, ...a.gem], duration), words, duration, opts, env);
    if (!cuts.length) {
      toast('info', 'Không tìm thấy khoảng lặng, tiếng đệm hay câu nói lại nào cần cắt.');
      return;
    }

    // 5. cut, smooth, subtitles, log
    let removed = 0;
    let madeSubs = 0;
    let smoothed = 0;
    useEditor.getState().commit('Tối ưu video có thoại', (d) => {
      const r = buildCleanup(d, mainClips(d), cuts, words, {
        smooth: opts.smooth,
        smoothDur: opts.smoothDur,
        regenSubs: opts.regenSubs,
        log: { at: new Date().toISOString(), source: a.source, topic: a.topic, sections: a.sections },
      });
      removed = r.removed;
      madeSubs = r.madeSubs;
      smoothed = opts.smooth === 'none' ? 0 : jumpCutCount(mainClips(r.doc));
      // 2.4 E (việc 0): the ticked parts of the learnt style, same undo step
      return withLearnedStyle(r.doc, words);
    });
    useEditor.setState({ selection: null });
    engine.pause();
    engine.seek(0);
    const counts = summarize(cuts);
    toast(
      'success',
      `Đã cắt ${cuts.length} đoạn, bớt ${removed.toFixed(1).replace('.', ',')} giây (${counts}).${smoothed ? ` Làm mượt ${smoothed} điểm cắt.` : ''}${madeSubs ? ` Đã tạo ${madeSubs} dòng phụ đề.` : ''} Xem nhật ký dưới nút.`,
      undefined,
      9000,
    );
    announceLearnedStyle();
  } catch (e) {
    if ((e as DOMException)?.name === 'AbortError') toast('info', 'Đã hủy tối ưu video.');
    else toast('error', `Tối ưu video thất bại: ${maskSecrets((e as Error).message ?? String(e))}`);
  } finally {
    j.done();
  }
}

/** Put (or change) the smoothing on every jump cut of the main track. */
export function applySmoothing(kind: SmoothKind, dur: number): void {
  const st = useEditor.getState();
  const n = jumpCutCount(mainClips(st.doc));
  st.commit('Làm mượt điểm cắt', (d) => {
    const nd = withMainClips(d, smoothJumpCuts(mainClips(d), kind, dur));
    return {
      ...nd,
      short: { ...nd.short, cleanup: { ...(nd.short.cleanup ?? {}), smooth: kind, smoothDur: dur } },
      cleanupLog: nd.cleanupLog ? { ...nd.cleanupLog, smooth: { kind, dur } } : nd.cleanupLog,
    };
  });
  if (!n) toast('info', 'Timeline chưa có điểm cắt nào giữa hai đoạn video liền nhau.');
  else toast('success', kind === 'none' ? `Đã bỏ làm mượt ở ${n} điểm cắt.` : `Đã làm mượt ${n} điểm cắt (Hoàn tác được).`);
}

/** "12 khoảng lặng, 3 à / ừ / ừm, …" */
export function summarize(cuts: Array<{ reason: CutReason }>): string {
  const n = new Map<CutReason, number>();
  for (const c of cuts) n.set(c.reason, (n.get(c.reason) ?? 0) + 1);
  return (['silence', 'filler', 'repeat', 'stumble', 'retake', 'offscript', 'manual'] as CutReason[])
    .filter((r) => n.get(r))
    .map((r) => `${n.get(r)} ${REASON_LABEL[r].toLowerCase()}`)
    .join(', ');
}

export function parseGeminiCleanup(text: string, duration: number, o: CleanupOptions): { cuts: CleanupCut[]; topic?: string; sections?: Array<{ start: number; title: string }> } {
  const j = JSON.parse(text.replace(/^```(?:json)?|```$/g, ''));
  const list: unknown[] = Array.isArray(j?.cuts) ? j.cuts : [];
  const allowed: Record<string, boolean> = { retake: o.retakes, stumble: o.retakes || o.repeats, filler: o.fillers, repeat: o.repeats, offscript: o.offscript };
  const cuts: CleanupCut[] = [];
  for (const c of list as Array<{ start?: unknown; end?: unknown; reason?: unknown; text?: unknown }>) {
    const s = Number(c.start);
    const e = Number(c.end);
    const r = String(c.reason) as CutReason;
    if (!Number.isFinite(s) || !Number.isFinite(e) || e <= s || s < 0 || e > duration + 1 || !allowed[r]) continue;
    // a single retake / off-script block may be long (behind the scenes); other reasons are short
    const max = r === 'offscript' || r === 'retake' ? 120 : 20;
    if (e - s > max) continue;
    cuts.push({ start: s, end: Math.min(e, duration), reason: r, text: typeof c.text === 'string' ? c.text.slice(0, 400) : undefined, by: 'gemini' });
  }
  const topic = typeof j?.topic === 'string' && j.topic.trim() ? j.topic.trim().slice(0, 200) : undefined;
  const sections = Array.isArray(j?.sections)
    ? (j.sections as Array<{ start?: unknown; title?: unknown }>)
        .map((x) => ({ start: Number(x.start), title: typeof x.title === 'string' ? x.title.trim().slice(0, 160) : '' }))
        .filter((x) => Number.isFinite(x.start) && x.start >= 0 && x.start <= duration && x.title)
        .sort((a, b) => a.start - b.start)
        .slice(0, 40)
    : undefined;
  return { cuts, topic, sections };
}

/** Timeline time where a source time is now (for jumping from the log). */
export function sourceToTimeline(doc: ProjectDoc, t: number): number | null {
  let best: number | null = null;
  for (const c of mainClips(doc)) {
    if (isImageClip(c)) continue;
    if (t >= c.sourceStart - 1e-3 && t <= c.sourceEnd + 1e-3) return c.start + (Math.max(t, c.sourceStart) - c.sourceStart) / (c.speed || 1);
    if (c.sourceStart >= t && best === null) best = c.start;
  }
  return best;
}
