// 2.4 E — "AI đạo diễn đồ họa" (tab AI edit Video): the words of the edited
// timeline (transcript, or the subtitles), the 34 templates, the style kit
// and the density go to the AI (Gemini, or the mock with ?mockAI=1); its
// graphics plan is checked and clamped (src/graphics/plan.ts) and put on the
// timeline with its sounds and stressed words in ONE undo step. Running it
// again replaces the previous AI draft; graphics added by hand stay.
import { create } from 'zustand';
import { GEMINI } from '../config/app';
import { geminiDirector, mockDirector, type GraphicsDirectorProvider } from '../ai/director';
import { mockMode } from '../ai/mock';
import { applyKit } from '../graphics/kitApply';
import { directorAnswerToPlan, DIRECTOR_MAX_WORDS, wordsFromCues, type DirectorInput } from '../graphics/director';
import { DENSITY_LABEL, planReportText, type PlanApplyReport, type PlanDensity } from '../graphics/plan';
import { kitOf, LEARNED_KIT_ID } from '../graphics/styleKit';
import { mainClips, timelineDuration } from '../core/timeline';
import { items } from '../core/tracks';
import type { TranscriptWord } from '../core/types';
import { fallbackModels, maskSecrets, useSettings } from '../storage/settings';
import { askChoice } from './choice';
import { requestConsent } from './consent';
import { applyGraphicsPlan, problemsDetail, timelineWordsNow } from './planActions';
import { autoSubtitles } from './subtitleActions';
import { startTask, toast, useEditor } from './store';

export const DIRECTOR_TASK = 'AI đạo diễn đồ họa';

/** Result of the last run, shown under the button. */
export interface DirectorRun {
  report: PlanApplyReport;
  dropped: number;
  clamped: number;
  seconds: number;
  provider: string;
  density: PlanDensity;
  kit: string | null;
  words: number;
  wordsFrom: 'transcript' | 'subtitles';
}

export const useDirector = create<{ last: DirectorRun | null }>(() => ({ last: null }));

export function directorAvailable(): { ok: boolean; reason?: string } {
  if (mockMode()) return { ok: true };
  if (!useSettings.getState().keys.gemini) return { ok: false, reason: 'Cần API key Gemini trong Cài đặt.' };
  return { ok: true };
}

/** Words of the edited timeline: the transcript (exact) or the subtitles (time spread over each line). */
export function directorWords(): { words: TranscriptWord[]; from: 'transcript' | 'subtitles' } | null {
  const st = useEditor.getState();
  if (st.transcript && !st.transcript.approximate) {
    const w = timelineWordsNow();
    if (w?.length) return { words: w, from: 'transcript' };
  }
  const cues = items(st.doc, 'subtitle');
  if (cues.length) {
    const w = wordsFromCues(cues, st.transcript ? timelineWordsNow() : null);
    if (w.length) return { words: w, from: 'subtitles' };
  }
  return null;
}

let running = false;

/**
 * Make a graphics draft. `kitId`: style kit to apply first (same undo step);
 * undefined = keep the project's kit.
 */
export async function runGraphicsDirector(o: { density?: PlanDensity; kitId?: string | null } = {}): Promise<boolean> {
  if (running) return false;
  const st0 = useEditor.getState();
  if (!st0.doc.source || st0.sourceStatus !== 'ready' || !mainClips(st0.doc).length) {
    toast('error', 'Nạp video và có ít nhất một đoạn trên timeline trước khi dùng AI đạo diễn đồ họa.');
    return false;
  }
  const avail = directorAvailable();
  if (!avail.ok) {
    toast('error', avail.reason!);
    return false;
  }
  const density = o.density ?? useSettings.getState().settings.directorDensity;
  // the words: transcript, or subtitles; none → offer to make the subtitles first
  let got = directorWords();
  if (!got) {
    const id = await askChoice({
      title: 'AI đạo diễn đồ họa',
      message: 'AI cần lời nói có mốc thời gian để đặt đồ họa đúng lúc. Dự án chưa có phụ đề hay bản chép lời.',
      detail: 'Bấm "Tạo phụ đề trước" để app chép lời phần đã dựng (như nút Tạo phụ đề tự động AI), rồi tiếp tục.',
      options: [
        { id: 'subs', label: 'Tạo phụ đề trước', kind: 'primary' },
        { id: 'cancel', label: 'Hủy' },
      ],
      cancelId: 'cancel',
      testId: 'director-need-words',
    });
    if (id !== 'subs') return false;
    await autoSubtitles();
    got = directorWords();
    if (!got) return false;
  }
  const st = useEditor.getState();
  const doc = st.doc;
  const kit = o.kitId === undefined ? (kitOf(doc) ?? null) : o.kitId ? (kitOf(doc, o.kitId) ?? null) : null;
  const duration = timelineDuration(doc);
  const input: DirectorInput = {
    words: got.words,
    duration,
    kit,
    density,
    aspect: { w: doc.aspect.w, h: doc.aspect.h },
    media: doc.assets.map((a) => ({ name: a.name, kind: a.kind === 'image' ? 'ảnh' : a.kind === 'audio' ? 'âm thanh' : 'video' })),
  };
  const mock = mockMode();
  const { keys, settings } = useSettings.getState();
  const provider: GraphicsDirectorProvider = mock ? mockDirector : geminiDirector(keys.gemini, settings.geminiModel || GEMINI.defaultModel, fallbackModels(settings));
  const sent = Math.min(got.words.length, DIRECTOR_MAX_WORDS);
  const ok = await requestConsent([
    {
      provider: 'google',
      what: `Lời nói của phần đã dựng (${sent} từ: chữ và mốc thời gian), danh sách mẫu đồ họa, bộ phong cách và mật độ, để AI lên kế hoạch đồ họa. Không gửi hình hay âm thanh.`,
      bytes: sent * 14 + 9000,
    },
  ]);
  if (!ok) return false;
  running = true;
  const ac = new AbortController();
  const task = startTask(DIRECTOR_TASK, () => ac.abort());
  const t0 = performance.now();
  try {
    task.update(0.1, `Đang gửi ${sent} từ cho ${provider.label}…`);
    const answer = await provider.plan(input, {
      signal: ac.signal,
      onRetry: (n) => task.update(0.2, `${n.model ?? 'Gemini'} ${n.status === 429 ? 'đang giới hạn lượt gọi' : 'đang bận'}: thử lại sau ${Math.round(n.delayMs / 1000)} giây…`),
      onFallback: (m) => toast('warning', `Model chính đang quá tải, chuyển sang model dự phòng ${m}.`),
    });
    task.update(0.8, 'Đang kiểm tra kế hoạch đồ họa…');
    const text = mock === 'bad' ? '{ đây không phải JSON' : answer.text;
    const { plan, error } = directorAnswerToPlan(text);
    if (!plan) {
      toast('error', `${error ?? 'AI trả về kế hoạch không đọc được.'} Hãy thử lại.`, undefined, 12000);
      return false;
    }
    const now = useEditor.getState().doc;
    // the learnt kit may have been learnt again since it was applied: compare its colours / fonts too
    const kitChanged = (kit?.id ?? null) !== (now.styleKit ?? null) || (!!kit && kit.id === LEARNED_KIT_ID && JSON.stringify(now.theme) !== JSON.stringify(kit.theme));
    const r = applyGraphicsPlan(plan, {
      density,
      markAi: true,
      replace: 'ai',
      words: got.words,
      label: `AI đạo diễn đồ họa (${DENSITY_LABEL[density]}${kit ? `, ${kit.name}` : ''})`,
      pre: kitChanged ? (d) => applyKit(d, kit).doc : undefined,
    });
    const seconds = (performance.now() - t0) / 1000;
    if (!r || !r.report.added) {
      toast('warning', 'AI không đưa ra đồ họa nào dùng được cho đoạn này.', r ? problemsDetail(r.checked) : undefined, 15000);
      return false;
    }
    useDirector.setState({
      last: { report: r.report, dropped: r.checked.dropped, clamped: r.checked.clamped, seconds, provider: `${provider.label}${answer.model && answer.model !== 'mock' ? ` (${answer.model})` : ''}`, density, kit: kit?.name ?? null, words: sent, wordsFrom: got.from },
    });
    const head = kitChanged && kit ? `Áp bộ "${kit.name}". ` : '';
    toast(r.checked.problems.length ? 'warning' : 'success', `${head}${planReportText(r.report, r.checked)}`, problemsDetail(r.checked), 12000);
    return true;
  } catch (e) {
    if ((e as DOMException)?.name === 'AbortError') toast('info', 'Đã hủy AI đạo diễn đồ họa.');
    else toast('error', `AI đạo diễn đồ họa thất bại: ${maskSecrets((e as Error).message ?? String(e))}`, undefined, 15000);
    return false;
  } finally {
    running = false;
    task.done();
  }
}

/** Take the AI graphics (and their sounds) away, one undo step. */
export function clearDirectorDraft(): number {
  const st = useEditor.getState();
  const ids = new Set(items(st.doc, 'graphic').filter((c) => c.auto === 'ai').map((c) => c.id));
  if (!ids.size) {
    toast('info', 'Chưa có đồ họa nào do AI đặt.');
    return 0;
  }
  st.commit('Bỏ bản nháp đồ họa AI', (d) => ({
    ...d,
    tracks: d.tracks.map((t) => (t.kind === 'graphic' ? { ...t, clips: t.clips.filter((c) => !ids.has(c.id)) } : t.kind === 'sfx' ? { ...t, clips: t.clips.filter((s) => !s.graphicId || !ids.has(s.graphicId)) } : t)),
  }));
  toast('info', `Đã bỏ ${ids.size} đồ họa do AI đặt và tiếng của chúng. Ctrl+Z để lấy lại.`);
  return ids.size;
}
