// Subtitles: "Tạo phụ đề tự động AI" (ElevenLabs), SRT import / export.
import { isImageClip, mainClips, timelineDuration } from '../core/timeline';
import { items, setCues, subtitleStyle } from '../core/tracks';
import { mapWordsToTimeline, parseSrt, SrtError, wordsToCues } from '../core/subtitles';
import { sourceCuesToTimeline, timelineCuesToSource } from '../core/reviewScript';
import { formatBytes } from '../core/format';
import type { ProjectDoc, TranscriptWord } from '../core/types';
import { transcribeElevenLabs } from '../ai/elevenlabs';
import { mockMode, mockTranscript } from '../ai/mock';
import { timelineAudio } from '../media/aiMediaClient';
import { maskSecrets, useSettings } from '../storage/settings';
import { requestConsent } from './consent';
import { askChoice } from './choice';
import { saveSrt, SRT_KIND_LABEL, srtFileName } from './reviewActions';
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

/** The timeline shows the source as it is (nothing cut, moved or sped up): both time bases are the same. */
export function sameTimeBase(doc: ProjectDoc): boolean {
  return mainClips(doc)
    .filter((c) => !isImageClip(c))
    .every((c) => Math.abs(c.start - c.sourceStart) < 0.005 && (c.speed || 1) === 1);
}

/**
 * Import an .srt. 2.4.x: on a cut timeline the user says whether its times
 * are those of the original video (each line moves to where its speech is
 * now; lines of a removed part are dropped) or of the edited video.
 */
export async function importSrtFile(file: File): Promise<void> {
  try {
    let cues = parseSrt(await file.text());
    if (!cues.length) {
      toast('warning', 'File .srt không có dòng phụ đề nào.');
      return;
    }
    const doc0 = useEditor.getState().doc;
    let dropped = 0;
    let onSource = false;
    if (!sameTimeBase(doc0)) {
      const looksSource = /gio-video-goc|ban-duyet/i.test(file.name);
      const c = await askChoice({
        title: 'Mốc giờ của file .srt',
        message: `"${file.name}" tính giờ theo video nào?`,
        detail:
          'Timeline đã được cắt nên giờ của video gốc và video đã dựng khác nhau.\n' +
          '• Giờ video gốc (chưa cắt): file làm từ video quay gốc (SRT bản duyệt, phụ đề làm ở phần mềm khác). App dời từng dòng tới chỗ câu đó nằm trên timeline; dòng thuộc phần đã cắt bị bỏ.\n' +
          '• Giờ video đã dựng: file làm từ video đã cắt (SRT sau cắt). App đặt nguyên giờ lên timeline.',
        options: [
          { id: 'cancel', label: 'Hủy' },
          { id: 'source', label: 'Giờ video gốc (chưa cắt)', kind: looksSource ? 'primary' : 'default' },
          { id: 'timeline', label: 'Giờ video đã dựng', kind: looksSource ? 'default' : 'primary' },
        ],
        cancelId: 'cancel',
        testId: 'srt-import-dialog',
        width: 520,
      });
      if (c === 'cancel') return;
      if (c === 'source') {
        const r = sourceCuesToTimeline(cues, mainClips(doc0));
        cues = r.cues;
        dropped = r.dropped;
        onSource = true;
        if (!cues.length) {
          toast('warning', 'Mọi dòng của file đều nằm trong phần đã cắt: không còn dòng nào để nhập.');
          return;
        }
      }
    }
    const had = items(useEditor.getState().doc, 'subtitle').length;
    useEditor.getState().commit(`Nhập phụ đề "${file.name}"`, (d) => setCues(d, cues));
    const end = cues[cues.length - 1].end;
    const dur = timelineDuration(useEditor.getState().doc);
    toast(
      'success',
      `Đã nhập ${cues.length} dòng phụ đề${onSource ? ' (đổi từ giờ video gốc sang giờ video đã dựng)' : ''}.${dropped ? ` Bỏ ${dropped} dòng thuộc phần đã cắt.` : ''}${had ? ` Thay ${had} dòng cũ (có thể Hoàn tác).` : ''}${end > dur + 1 ? ' Lưu ý: phụ đề dài hơn timeline, phần thừa sẽ không hiện.' : ''}`,
    );
  } catch (e) {
    toast('error', e instanceof SrtError ? e.message : `Không đọc được file .srt: ${(e as Error).message}`);
  }
}

/** Export the subtitles: "SRT sau cắt" (edited video, to post) or "SRT bản duyệt" (original video's time). */
export async function exportSrtFile(): Promise<void> {
  const { doc } = useEditor.getState();
  const cues = items(doc, 'subtitle');
  if (!cues.length) {
    toast('info', 'Chưa có phụ đề để xuất.');
    return;
  }
  const c = await askChoice({
    title: 'Xuất phụ đề SRT',
    message: 'Chọn mốc giờ của file .srt:',
    detail:
      `• ${SRT_KIND_LABEL.final}: khớp video xuất ra từ timeline, dùng khi đăng video. File "${srtFileName(doc, 'final')}".\n` +
      `• ${SRT_KIND_LABEL.review}: cùng các dòng phụ đề, tính theo giờ của video quay gốc (chưa cắt), để đối chiếu hoặc dựng lại ở phần mềm khác. File "${srtFileName(doc, 'review')}".`,
    options: [
      { id: 'cancel', label: 'Hủy' },
      { id: 'review', label: SRT_KIND_LABEL.review },
      { id: 'final', label: SRT_KIND_LABEL.final, kind: 'primary' },
    ],
    cancelId: 'cancel',
    testId: 'srt-export-dialog',
    width: 600,
  });
  if (c === 'final') await saveSrt(cues, 'final');
  else if (c === 'review') await saveSrt(timelineCuesToSource(cues, mainClips(doc)), 'review');
}
