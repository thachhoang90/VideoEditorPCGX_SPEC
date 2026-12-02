// Subtitles: "Tạo phụ đề tự động AI" (ElevenLabs), SRT import / export.
import { mainClips, timelineDuration } from '../core/timeline';
import { items, setCues, subtitleStyle } from '../core/tracks';
import { mapWordsToTimeline, parseSrt, SrtError, toSrt, wordsToCues } from '../core/subtitles';
import { formatBytes } from '../core/format';
import type { TranscriptWord } from '../core/types';
import { transcribeElevenLabs } from '../ai/elevenlabs';
import { mockMode, mockTranscript } from '../ai/mock';
import { timelineAudio } from '../media/aiMediaClient';
import { electron } from '../platform/electron';
import { maskSecrets, useSettings } from '../storage/settings';
import { requestConsent } from './consent';
import { startTask, toast, useEditor } from './store';
import { transcribeWithGemini } from './aiActions';

let running = false;

export function subtitlesAvailable(): { ok: boolean; reason?: string } {
  if (mockMode()) return { ok: true };
  const { keys } = useSettings.getState();
  if (!keys.elevenlabs && !keys.gemini) return { ok: false, reason: 'Cần API key ElevenLabs (hoặc Gemini) trong Cài đặt để tạo phụ đề tự động.' };
  return { ok: true };
}

/**
 * Transcribe the edited timeline and fill the subtitle track.
 * A transcript already in the project (from "Chuyển Short bằng AI") is reused
 * for free; otherwise only the timeline's own audio is sent (saves credits).
 */
export async function autoSubtitles(): Promise<void> {
  if (running) return;
  const st = useEditor.getState();
  const src = st.doc.source;
  const ref = st.sourceRef;
  if (!src || !ref || st.sourceStatus !== 'ready') {
    toast('error', 'Nạp video trước khi tạo phụ đề.');
    return;
  }
  const clips = mainClips(st.doc);
  if (!clips.length) {
    toast('error', 'Timeline đang trống.');
    return;
  }
  if (!src.hasAudio) {
    toast('error', 'Video không có âm thanh để tạo phụ đề.');
    return;
  }
  const avail = subtitlesAvailable();
  if (!avail.ok) {
    toast('error', avail.reason!);
    return;
  }
  const mock = mockMode();
  const { keys, settings } = useSettings.getState();
  const duration = timelineDuration(st.doc);
  const ac = new AbortController();
  let cancelJob: (() => void) | null = null;
  running = true;
  const task = startTask('Tạo phụ đề tự động AI', () => {
    ac.abort();
    cancelJob?.();
  });
  try {
    let words: TranscriptWord[] = [];
    let source = '';
    const cached = st.transcript;
    if (cached && !cached.approximate && cached.words.length) {
      words = mapWordsToTimeline(cached.words, clips);
      source = 'bản chép lời đã có trong dự án (không tốn thêm credit)';
    } else {
      const useEl = mock || !!keys.elevenlabs;
      const ok = await requestConsent([
        {
          provider: useEl ? 'elevenlabs' : 'google',
          what: `Âm thanh của phần đã dựng (${duration.toFixed(0)} giây, AAC mono ~64 kbps) để tạo phụ đề`,
          bytes: Math.round((duration * 64_000) / 8),
        },
      ]);
      if (!ok) throw new DOMException('Aborted', 'AbortError');
      task.update(0, 'Đang dựng âm thanh của timeline…');
      if (mock) {
        words = mockTranscript(duration, []).words;
        source = 'provider giả lập';
      } else {
        const job = timelineAudio(ref, clips, (p) => task.update(p * 0.3, 'Đang dựng âm thanh của timeline…'));
        cancelJob = job.cancel;
        const audio = await job.promise;
        cancelJob = null;
        if (useEl) {
          task.update(0.35, `Đang gửi ${formatBytes(audio.size)} tới ElevenLabs…`);
          const t = await transcribeElevenLabs(audio, {
            key: keys.elevenlabs,
            language: settings.transcribeLanguage,
            fileName: 'timeline.aac',
            signal: ac.signal,
            onRetry: (n) => task.update(0.35, `ElevenLabs bận (HTTP ${n.status}): thử lại sau ${Math.round(n.delayMs / 1000)} giây…`),
          });
          words = t.words;
          source = 'ElevenLabs Scribe v2';
        } else {
          task.update(0.35, 'Đang chép lời bằng Gemini…');
          const t = await transcribeWithGemini(audio, keys.gemini, settings.geminiModel, settings.transcribeLanguage, ac.signal, (s) => task.update(0.4, s));
          words = t.words;
          source = 'Gemini (mốc thời gian gần đúng)';
        }
      }
    }
    if (!words.length) {
      toast('warning', 'Không nhận ra lời nói nào trong phần đã dựng.');
      return;
    }
    const style = subtitleStyle(useEditor.getState().doc);
    const cues = wordsToCues(words, { maxCharsPerLine: style.maxCharsPerLine }).filter((c) => c.start < duration);
    const had = items(useEditor.getState().doc, 'subtitle').length;
    useEditor.getState().commit('Tạo phụ đề tự động AI', (d) => setCues(d, cues));
    toast('success', `Đã tạo ${cues.length} dòng phụ đề từ ${source}.${had ? ` Thay ${had} dòng cũ (có thể Hoàn tác).` : ''}`);
  } catch (e) {
    if ((e as DOMException)?.name === 'AbortError') toast('info', 'Đã hủy tạo phụ đề.');
    else toast('error', `Tạo phụ đề thất bại: ${maskSecrets((e as Error).message ?? String(e))}`);
  } finally {
    running = false;
    task.done();
  }
}

export async function importSrtFile(file: File): Promise<void> {
  try {
    const cues = parseSrt(await file.text());
    if (!cues.length) {
      toast('warning', 'File .srt không có dòng phụ đề nào.');
      return;
    }
    const had = items(useEditor.getState().doc, 'subtitle').length;
    useEditor.getState().commit(`Nhập phụ đề "${file.name}"`, (d) => setCues(d, cues));
    const end = cues[cues.length - 1].end;
    const dur = timelineDuration(useEditor.getState().doc);
    toast(
      'success',
      `Đã nhập ${cues.length} dòng phụ đề.${had ? ` Thay ${had} dòng cũ (có thể Hoàn tác).` : ''}${end > dur + 1 ? ' Lưu ý: phụ đề dài hơn timeline, phần thừa sẽ không hiện.' : ''}`,
    );
  } catch (e) {
    toast('error', e instanceof SrtError ? e.message : `Không đọc được file .srt: ${(e as Error).message}`);
  }
}

export async function exportSrtFile(): Promise<void> {
  const { doc } = useEditor.getState();
  const cues = items(doc, 'subtitle');
  if (!cues.length) {
    toast('info', 'Chưa có phụ đề để xuất.');
    return;
  }
  const text = toSrt(cues);
  const name = `${doc.name.replace(/[\\/:*?"<>|]/g, '_').trim() || 'phu-de'}.srt`;
  const el = electron();
  try {
    if (el) {
      const p = await el.showSaveDialog({ defaultPath: name, filters: [{ name: 'Phụ đề SRT', extensions: ['srt'] }] });
      if (!p) return;
      await el.writeTextFile(p, text);
    } else {
      const w = window as unknown as { showSaveFilePicker?: (o: unknown) => Promise<FileSystemFileHandle> };
      if (typeof w.showSaveFilePicker === 'function') {
        const h = await w.showSaveFilePicker({ suggestedName: name, types: [{ description: 'Phụ đề SRT', accept: { 'application/x-subrip': ['.srt'] } }] });
        const wr = await h.createWritable();
        await wr.write(text);
        await wr.close();
      } else {
        const a = document.createElement('a');
        a.href = URL.createObjectURL(new Blob([text], { type: 'application/x-subrip' }));
        a.download = name;
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
      }
    }
    toast('success', `Đã xuất ${cues.length} dòng phụ đề ra "${name}".`);
  } catch (e) {
    if ((e as DOMException)?.name !== 'AbortError') toast('error', `Không xuất được .srt: ${(e as Error).message}`);
  }
}
