// "Tối ưu video có thoại bằng AI" (2.3.6): ElevenLabs transcribes the audio
// (word timings), Gemini reads the transcript and points out retakes / stumbles
// / fillers, local rules add long silences, fillers and word repeats, then the
// ranges are cut from the main track and a log is kept for the editor.
import { CLEANUP_SCHEMA, SYSTEM_CLEANUP, cleanupPrompt } from '../ai/prompts';
import { transcribeElevenLabs } from '../ai/elevenlabs';
import { mockMode, mockSpeechTranscript } from '../ai/mock';
import { applyCuts, DEFAULT_CLEANUP, detectCuts, mergeCuts, REASON_LABEL, snapToWords, type CleanupCut, type CleanupOptions, type CutReason } from '../core/speechCleanup';
import { formatBytes } from '../core/format';
import { mapWordsToTimeline, wordsToCues } from '../core/subtitles';
import { isImageClip, mainClips } from '../core/timeline';
import { items, setCues, subtitleStyle } from '../core/tracks';
import { formatSentences, wordsToSentences } from '../core/transcript';
import type { ProjectDoc, Transcript } from '../core/types';
import { extractAudio } from '../media/aiMediaClient';
import { engine } from '../media/player';
import { maskSecrets, useSettings } from '../storage/settings';
import { geminiJson, transcribeWithGemini } from './aiActions';
import { askChoice } from './choice';
import { requestConsent, type ConsentItem } from './consent';
import { setDialog, startTask, toast, useEditor } from './store';

export const CLEANUP_TASK = 'Tối ưu video có thoại';

let running = false;

export function cleanupOptions(doc: ProjectDoc): CleanupOptions {
  return { ...DEFAULT_CLEANUP, ...(doc.short.cleanup ?? {}) };
}

export async function runSpeechCleanup(): Promise<void> {
  if (running) return;
  const st = useEditor.getState();
  const src = st.doc.source;
  const ref = st.sourceRef;
  if (!src || !ref || st.sourceStatus !== 'ready') {
    toast('error', 'Nạp video trước khi tối ưu.');
    return;
  }
  if (!src.hasAudio) {
    toast('error', 'Video không có âm thanh: không có lời thoại để tối ưu.');
    return;
  }
  if (!mainClips(st.doc).some((c) => !isImageClip(c))) {
    toast('error', 'Timeline không có đoạn video nào.');
    return;
  }
  const mock = mockMode();
  const { keys, settings } = useSettings.getState();
  if (!mock && !keys.elevenlabs && !keys.gemini) {
    toast('error', 'Cần API key ElevenLabs (chép lời) và Gemini (đọc bản chép lời) trong Cài đặt.');
    setDialog('settings', true);
    return;
  }
  const choice = await askChoice({
    title: 'Tối ưu video có thoại bằng AI',
    message:
      'App sẽ chép lời bằng ElevenLabs, nhờ Gemini đọc bản chép lời, rồi tự cắt: khoảng lặng dài, tiếng đệm (à, ừ, ừm, ờ), lặp từ, nói vấp, và các câu nói lại (giữ lần nói sau cùng).',
    detail: 'Danh sách các đoạn đã cắt hiện trong bảng nhật ký ngay dưới nút. Có thể Hoàn tác (Ctrl+Z).',
    options: [
      { id: 'cancel', label: 'Hủy, quay lại' },
      { id: 'ok', label: 'Xác nhận tối ưu video', kind: 'primary' },
    ],
    cancelId: 'cancel',
    testId: 'cleanup-dialog',
  });
  if (choice !== 'ok') return;

  const existing = useEditor.getState().transcript;
  const reuse = !!existing && !existing.approximate && existing.words.length > 0;
  const useEl = mock || !!keys.elevenlabs;
  const useGemini = mock || !!keys.gemini;
  const duration = src.duration;
  const consent: ConsentItem[] = [];
  if (!reuse) consent.push({ provider: useEl ? 'elevenlabs' : 'google', what: 'Âm thanh của video (AAC mono ~64 kbps) để chép lời', bytes: Math.round((duration * 64_000) / 8) });
  if (useGemini) consent.push({ provider: 'google', what: 'Bản chép lời dạng văn bản (mốc thời gian) để tìm đoạn nói lại, nói vấp', bytes: Math.round(duration * 18) });
  if (!(await requestConsent(consent))) return;

  running = true;
  const ac = new AbortController();
  let cancelJob: (() => void) | null = null;
  const task = startTask(CLEANUP_TASK, () => {
    ac.abort();
    cancelJob?.();
  });
  const step = (label: string, p: number | null) => task.update(p, label);
  try {
    // 1. transcript (source time)
    let transcript: Transcript;
    let source: string;
    if (reuse) {
      transcript = existing!;
      source = 'bản chép lời đã có trong dự án';
    } else if (mock) {
      transcript = mockSpeechTranscript();
      source = 'provider giả lập';
    } else {
      step('Đang tách âm thanh…', 0);
      const job = extractAudio(ref, (p) => step('Đang tách âm thanh…', p * 0.25));
      cancelJob = job.cancel;
      const audio = await job.promise;
      cancelJob = null;
      if (useEl) {
        step(`Đang chép lời bằng ElevenLabs (${formatBytes(audio.size)})…`, 0.3);
        transcript = await transcribeElevenLabs(audio, {
          key: keys.elevenlabs,
          language: settings.transcribeLanguage,
          fileName: 'audio.aac',
          signal: ac.signal,
          onRetry: (n) => step(`ElevenLabs bận (HTTP ${n.status}): thử lại sau ${Math.round(n.delayMs / 1000)} giây…`, 0.3),
        });
        source = 'ElevenLabs Scribe v2';
      } else {
        step('Đang chép lời bằng Gemini…', 0.3);
        transcript = await transcribeWithGemini(audio, keys.gemini, settings.geminiModel, settings.transcribeLanguage, ac.signal, (s) => step(s, 0.35));
        source = 'Gemini (mốc thời gian gần đúng)';
        toast('warning', 'Không có key ElevenLabs: chép lời bằng Gemini, điểm cắt kém chính xác hơn.');
      }
      useEditor.setState((s) => ({ transcript, revision: s.revision + 1 }));
    }
    const words = transcript.words;
    if (!words.length) {
      toast('warning', 'Không nhận ra lời nói nào trong video.');
      return;
    }

    // 2. local rules
    const opts = cleanupOptions(useEditor.getState().doc);
    step('Đang tìm khoảng lặng, tiếng đệm, lặp từ…', 0.6);
    const local = detectCuts(words, duration, opts);

    // 3. Gemini reads the transcript (retakes, stumbles…)
    let gem: CleanupCut[] = [];
    if (useGemini && !mock) {
      try {
        const lines = formatSentences(wordsToSentences(words, { maxWords: 18, pause: 0.45 }));
        const { text } = await geminiJson({
          system: SYSTEM_CLEANUP,
          parts: [{ text: cleanupPrompt(lines) }],
          schema: CLEANUP_SCHEMA,
          temperature: 0,
          signal: ac.signal,
          step: (l) => step(l, 0.75),
          label: 'Gemini đang đọc bản chép lời',
        });
        gem = parseGeminiCuts(text, duration, opts);
        gem = snapToWords(gem, words);
      } catch (e) {
        if ((e as DOMException)?.name === 'AbortError') throw e;
        toast('warning', `Gemini không trả lời được (${maskSecrets((e as Error).message)}). Chỉ dùng quy tắc tự động.`);
      }
    }
    const cuts = mergeCuts([...local, ...gem], duration);
    if (!cuts.length) {
      toast('info', 'Không tìm thấy khoảng lặng, tiếng đệm hay câu nói lại nào cần cắt.');
      return;
    }

    // 4. cut, log, subtitles (only if the project has none yet)
    const style = subtitleStyle(useEditor.getState().doc);
    let removed = 0;
    let madeSubs = 0;
    useEditor.getState().commit('Tối ưu video có thoại', (d) => {
      const r = applyCuts(d, cuts);
      removed = r.removed;
      let nd: ProjectDoc = {
        ...r.doc,
        cleanupLog: { at: new Date().toISOString(), source: `${source}${gem.length ? ' + Gemini' : ''}`, removed: r.removed, cuts },
      };
      if (!items(d, 'subtitle').length) {
        const cues = wordsToCues(mapWordsToTimeline(words, mainClips(nd)), { maxCharsPerLine: style.maxCharsPerLine });
        madeSubs = cues.length;
        nd = setCues(nd, cues);
      }
      return nd;
    });
    useEditor.setState({ selection: null });
    engine.pause();
    engine.seek(0);
    const counts = summarize(cuts);
    toast('success', `Đã cắt ${cuts.length} đoạn, bớt ${removed.toFixed(1).replace('.', ',')} giây (${counts}).${madeSubs ? ` Đã tạo ${madeSubs} dòng phụ đề.` : ''} Xem nhật ký dưới nút.`, undefined, 9000);
  } catch (e) {
    if ((e as DOMException)?.name === 'AbortError') toast('info', 'Đã hủy tối ưu video.');
    else toast('error', `Tối ưu video thất bại: ${maskSecrets((e as Error).message ?? String(e))}`);
  } finally {
    running = false;
    task.done();
  }
}

/** "12 khoảng lặng, 3 à / ừ / ừm, …" */
export function summarize(cuts: Array<{ reason: CutReason }>): string {
  const n = new Map<CutReason, number>();
  for (const c of cuts) n.set(c.reason, (n.get(c.reason) ?? 0) + 1);
  return (['silence', 'filler', 'repeat', 'stumble', 'retake'] as CutReason[])
    .filter((r) => n.get(r))
    .map((r) => `${n.get(r)} ${REASON_LABEL[r].toLowerCase()}`)
    .join(', ');
}

function parseGeminiCuts(text: string, duration: number, o: CleanupOptions): CleanupCut[] {
  const j = JSON.parse(text.replace(/^```(?:json)?|```$/g, ''));
  const list: unknown[] = Array.isArray(j?.cuts) ? j.cuts : [];
  const allowed: Record<string, boolean> = { retake: o.retakes, stumble: o.retakes || o.repeats, filler: o.fillers, repeat: o.repeats };
  const out: CleanupCut[] = [];
  for (const c of list as Array<{ start?: unknown; end?: unknown; reason?: unknown; text?: unknown }>) {
    const s = Number(c.start);
    const e = Number(c.end);
    const r = String(c.reason) as CutReason;
    if (!Number.isFinite(s) || !Number.isFinite(e) || e <= s || s < 0 || e > duration + 1 || !allowed[r]) continue;
    // a single "cut" longer than 20 s is more likely a misunderstanding than a retake
    if (e - s > 20) continue;
    out.push({ start: s, end: Math.min(e, duration), reason: r, text: typeof c.text === 'string' ? c.text : undefined, by: 'gemini' });
  }
  return out;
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
