// 2.4.x "AI edit Video" có duyệt, 2 bước:
//   Bước 1 "Chép lời + AI đề xuất": chép lời, luật tự động + Gemini đề xuất chỗ
//     cắt, tìm tiếng nói không có chữ → "Kịch bản duyệt" (sửa được, tải / mở
//     lại .txt). Timeline không đổi.
//   Bước 2 "Duyệt và cắt": đọc kịch bản đã duyệt, căn theo mốc từng từ, dời
//     điểm cắt vào chỗ lặng, cắt, làm mượt, tạo phụ đề, áp phong cách đã học:
//     một bước Hoàn tác.
// Cùng "Rà từ đệm còn sót" (trước khi cắt: đánh dấu trong bản duyệt; sau khi
// cắt: cắt thẳng trên timeline) và SRT bản duyệt (giờ video gốc).
import { create } from 'zustand';
import { undo as hUndo } from '../core/history';
import {
  clipsSignature,
  coverage,
  cutsFromReview,
  findUntranscribedSpeech,
  hitCuts,
  markInReview,
  parseReviewScript,
  proposalDoc,
  readReview,
  renderReview,
  ReviewError,
  scanFillers,
  withVoice,
  type FillerHit,
  type ReviewInput,
  type ReviewResult,
  type VoiceGap,
} from '../core/reviewScript';
import { applyCuts, mergeCuts, refineCuts, smoothJumpCuts, type CleanupCut, type EnergyEnvelope } from '../core/speechCleanup';
import { mapWordsToTimeline, segmentOptionsFor, wordsToCues } from '../core/subtitles';
import { cuesToSrtText } from '../core/srtEdit';
import { mainClips, timelineDuration, withMainClips } from '../core/timeline';
import { items, setCues, subtitleStyle } from '../core/tracks';
import { fmtT } from '../core/cutScript';
import type { ProjectDoc, ReviewDraft, TranscriptWord } from '../core/types';
import { engine } from '../media/player';
import { maskSecrets } from '../storage/settings';
import { askChoice } from './choice';
import {
  analyzeSpeech,
  buildCleanup,
  cleanupConsent,
  cleanupOptions,
  cleanupPrecheck,
  isCleanupRunning,
  sourceEnvelope,
  startCleanupJob,
  summarize,
} from './cleanupActions';
import { announceLearnedStyle, withLearnedStyle } from './learnedStyleActions';
import { toast, useEditor } from './store';
import { safeFileName, saveTextFile, SRT, TXT } from './textFiles';

/** History label of step 2 (a new step 2 right after it replaces it: one undo still goes back to before the cut). */
export const REVIEW_STEP2_LABEL = 'AI edit Video: duyệt và cắt';
export const SCAN_CUT_LABEL = 'Cắt từ đệm còn sót';

export interface ScanState {
  /** Before the cut: marks in the review. After: cuts on the timeline. */
  when: 'before' | 'after';
  hits: FillerHit[];
  minDur: number;
}

interface ReviewUi {
  open: boolean;
  /** Bumped when the text is replaced from outside the window (new step 1, marks of the scan, opened .txt). */
  stamp: number;
  scan: ScanState | null;
}

export const useReviewUi = create<ReviewUi>(() => ({ open: false, stamp: 0, scan: null }));

const num = (v: number, d = 1) => v.toFixed(d).replace('.', ',');

function docName(doc: ProjectDoc): string {
  return doc.source?.name ?? doc.name;
}

/** Everything the review is read against: the timeline of step 1, the words, the proposal. */
export function reviewInput(doc: ProjectDoc, d: ReviewDraft, words: TranscriptWord[]): ReviewInput {
  return {
    name: docName(doc),
    topic: d.topic,
    sourceLabel: d.source,
    sourceDuration: doc.source?.duration ?? timelineDuration(doc),
    clips: mainClips(doc),
    words,
    cuts: d.cuts as CleanupCut[],
    voice: d.voice,
    sections: d.sections,
  };
}

function header(i: ReviewInput) {
  return { name: i.name, topic: i.topic, sourceLabel: i.sourceLabel, sourceDuration: i.sourceDuration };
}

function cutCount(d: Pick<ReviewDraft, 'cuts'>) {
  return { n: d.cuts.length, summary: summarize(d.cuts) };
}

/** The timeline the review is cut from: now, or before the step 2 that was just made. */
function reviewBase(): { doc: ProjectDoc; replaceLast: boolean } | null {
  const st = useEditor.getState();
  const d = st.review;
  if (!d) return null;
  if (clipsSignature(mainClips(st.doc)) === d.baseSig) return { doc: st.doc, replaceLast: false };
  const last = st.history.past[st.history.past.length - 1];
  if (last && last.label === REVIEW_STEP2_LABEL && last.after === st.doc && clipsSignature(mainClips(last.before)) === d.baseSig) return { doc: last.before, replaceLast: true };
  return null;
}

// ---------------- the window ----------------

export function openReview(): void {
  if (!useEditor.getState().review) {
    toast('info', 'Chưa có Kịch bản duyệt. Chạy "Bước 1: Chép lời + AI đề xuất" trước.');
    return;
  }
  engine.pause();
  useReviewUi.setState({ open: true });
}

export function closeReview(): void {
  useReviewUi.setState({ open: false, scan: null });
}

/** Keep the text being edited with the project (saved, autosaved). */
export function setReviewText(text: string): void {
  const r = useEditor.getState().review;
  if (!r || r.text === text) return;
  useEditor.setState((s) => (s.review ? { review: { ...s.review, text }, revision: s.revision + 1, dirty: true } : {}));
}

function replaceReviewText(text: string, patch: Partial<ReviewDraft> = {}): void {
  useEditor.setState((s) => (s.review ? { review: { ...s.review, ...patch, text }, revision: s.revision + 1, dirty: true } : {}));
  useReviewUi.setState((s) => ({ stamp: s.stamp + 1 }));
}

// ---------------- Bước 1 ----------------

export async function runReviewStep1(): Promise<void> {
  if (isCleanupRunning()) return;
  const c = cleanupPrecheck();
  if (!c) return;
  const old = useEditor.getState().review;
  const edited = !!old && !old.appliedAt && old.text !== old.original;
  const choice = await askChoice({
    title: 'Bước 1: Chép lời + AI đề xuất',
    message:
      'App chép lời bằng ElevenLabs, nhờ Gemini đọc bản chép lời và dùng luật tự động để đề xuất chỗ cắt: khoảng lặng dài, tiếng đệm (à, ừ, ừm, ờ), lặp từ, nói vấp, câu nói lại, lời hậu trường. App tìm cả chỗ có tiếng nói mà bản chép lời không có chữ.',
    detail: `Kết quả là Kịch bản duyệt để bạn đọc và sửa. Timeline chưa bị cắt: cắt ở Bước 2.${edited ? ' Kịch bản duyệt đang sửa dở sẽ được thay bằng đề xuất mới.' : ''}`,
    options: [
      { id: 'cancel', label: 'Hủy, quay lại' },
      { id: 'ok', label: 'Chạy Bước 1', kind: 'primary' },
    ],
    cancelId: 'cancel',
    testId: 'review-step1-dialog',
  });
  if (choice !== 'ok') return;
  if (!(await cleanupConsent(c))) return;
  const j = startCleanupJob();
  if (!j) return;
  try {
    const a = await analyzeSpeech(c, j.job);
    if (!a) return;
    const duration = c.src.duration;
    j.job.step('Đang tìm tiếng nói không có chữ…', 0.88);
    const voice = findUntranscribedSpeech(a.words, a.env, duration, { minDur: a.opts.voiceMin });
    // tiny pauses are never cut (refining drops them): not worth a mark
    const proposal = mergeCuts([...a.local, ...a.gem], duration).filter((x) => x.reason !== 'silence' || x.end - x.start >= a.opts.minCut);
    const doc = useEditor.getState().doc;
    const draft: ReviewDraft = {
      createdAt: new Date().toISOString(),
      source: a.source,
      topic: a.topic,
      sections: a.sections,
      cuts: proposal,
      voice,
      voiceMin: a.opts.voiceMin,
      original: '',
      text: '',
      baseSig: clipsSignature(mainClips(doc)),
    };
    const input = reviewInput(doc, draft, a.words);
    const text = renderReview(proposalDoc(input), header(input), cutCount(draft));
    draft.original = text;
    draft.text = text;
    useEditor.setState((s) => ({ review: draft, revision: s.revision + 1, dirty: true }));
    useReviewUi.setState((s) => ({ open: true, stamp: s.stamp + 1, scan: null }));
    engine.pause();
    toast(
      'success',
      `Bước 1 xong: AI đề xuất cắt ${proposal.length} chỗ${voice.length ? `, ${voice.length} chỗ có tiếng nhưng không có chữ` : ''}. Đọc, sửa Kịch bản duyệt rồi bấm "Bước 2: Duyệt và cắt". Timeline chưa đổi.`,
      undefined,
      9000,
    );
  } catch (e) {
    if ((e as DOMException)?.name === 'AbortError') toast('info', 'Đã hủy Bước 1.');
    else toast('error', `Bước 1 thất bại: ${maskSecrets((e as Error).message ?? String(e))}`);
  } finally {
    j.done();
  }
}

// ---------------- Bước 2 ----------------

/** Level curve for step 2 / the scan (cached after step 1; measured again after a restart). */
async function envelopeNow(): Promise<EnergyEnvelope | null | undefined> {
  const st = useEditor.getState();
  const ref = st.sourceRef;
  const dur = st.doc.source?.duration;
  if (!ref || !dur) return null;
  const j = startCleanupJob();
  if (!j) return undefined;
  try {
    return (await sourceEnvelope(ref, dur, j.job, 0.1)).env;
  } catch (e) {
    if ((e as DOMException)?.name === 'AbortError') {
      toast('info', 'Đã hủy.');
      return undefined;
    }
    return null;
  } finally {
    j.done();
  }
}

/** Read the reviewed text (error → toast, null). */
function readText(text: string, input: ReviewInput): ReviewResult | null {
  try {
    return cutsFromReview(readReview(text, input), input, cleanupOptions(useEditor.getState().doc));
  } catch (e) {
    toast('error', e instanceof ReviewError ? e.message : `Không đọc được Kịch bản duyệt: ${(e as Error).message}`, undefined, 9000);
    return null;
  }
}

/**
 * Cut the video as the review says (one undo step). 'applied' closes the
 * window; 'kept' leaves it open (cancelled, error).
 */
export async function applyReviewStep2(text: string): Promise<'applied' | 'kept'> {
  if (isCleanupRunning()) return 'kept';
  const st = useEditor.getState();
  const draft = st.review;
  if (!draft) {
    toast('info', 'Chưa có Kịch bản duyệt. Chạy Bước 1 trước.');
    return 'kept';
  }
  if (!st.doc.source || !st.sourceRef || st.sourceStatus !== 'ready') {
    toast('error', 'Nạp video trước khi cắt.');
    return 'kept';
  }
  setReviewText(text);
  const words = st.transcript?.words ?? [];
  if (!words.length) {
    toast('error', 'Dự án không còn bản chép lời. Chạy lại Bước 1.');
    return 'kept';
  }
  let base = reviewBase();
  if (!base) {
    const c = await askChoice({
      title: 'Timeline đã thay đổi sau Bước 1',
      message: 'Các đoạn trên timeline không còn như lúc chạy Bước 1 (đã cắt, kéo hoặc thêm đoạn). Kịch bản duyệt được tính theo timeline lúc đó.',
      detail: 'Nên Hoàn tác (Ctrl+Z) về lúc chạy Bước 1, hoặc chạy lại Bước 1 để có đề xuất mới. "Vẫn cắt" chỉ cắt thêm trên timeline hiện tại, không lấy lại được phần đã cắt.',
      options: [
        { id: 'cancel', label: 'Hủy' },
        { id: 'redo', label: 'Chạy lại Bước 1' },
        { id: 'apply', label: 'Vẫn cắt theo bản duyệt', kind: 'danger' },
      ],
      cancelId: 'cancel',
      testId: 'review-changed-dialog',
    });
    if (c === 'redo') {
      closeReview();
      void runReviewStep1();
      return 'kept';
    }
    if (c !== 'apply') return 'kept';
    base = { doc: useEditor.getState().doc, replaceLast: false };
  }
  const input = reviewInput(base.doc, draft, words);
  const r = readText(text, input);
  if (!r) return 'kept';
  const env = await envelopeNow();
  if (env === undefined) return 'kept';
  const opts = cleanupOptions(base.doc);
  const dur = input.sourceDuration;
  // speech without words that stays is a sound: no cut edge goes into it
  const pseudo = r.keptVoice.map((v) => ({ text: '~', start: v.start, end: v.end }));
  const cuts = refineCuts(r.cuts, [...r.words, ...pseudo], dur, opts, env);
  if (!cuts.length && !r.stats.fixed) {
    toast('info', 'Kịch bản duyệt không còn chỗ nào cần cắt.');
    return 'kept';
  }
  const pre = applyCuts(base.doc, cuts);
  const after = timelineDuration(pre.doc);
  const hasSubs = items(base.doc, 'subtitle').length > 0;
  const regen = opts.regenSubs || !hasSubs;
  const s = r.stats;
  const notes: string[] = [];
  if (s.kept) notes.push(`Giữ lại ${s.kept} chỗ AI đề xuất cắt${s.keptUnits > s.kept ? ` (${s.keptUnits} từ / khoảng lặng)` : ''}.`);
  if (s.added) notes.push(`Cắt thêm ${s.added} từ: “${s.addedText.join(' ')}${s.added > s.addedText.length ? ' …' : ''}”.`);
  if (s.voiceCut) notes.push(`Cắt ${s.voiceCut} chỗ có tiếng nhưng không có chữ.`);
  if (s.fixed) notes.push(`Sửa chữ ${s.fixed} từ (chỉ đổi phụ đề${regen ? '' : '; đang tắt "Tạo lại phụ đề" nên chỉ lưu vào bản chép lời'}).`);
  notes.push(`Sau đó: làm mượt điểm cắt${regen ? ', tạo lại phụ đề theo lời giữ lại' : ''}, áp phong cách đã học (nếu có). Một lần Hoàn tác (Ctrl+Z) đưa video về đúng trước Bước 2.`);
  const ok = await askChoice({
    title: 'Bước 2: Duyệt và cắt',
    message: cuts.length
      ? `Sẽ cắt ${cuts.length} chỗ, bớt ${num(pre.removed)} giây (${summarize(cuts)}). Video còn ${fmtT(after)}.`
      : 'Không có chỗ nào cần cắt; chỉ cập nhật chữ.',
    detail: notes.join(' '),
    options: [
      { id: 'no', label: 'Chưa, duyệt tiếp' },
      { id: 'yes', label: 'Cắt theo bản duyệt', kind: 'primary' },
    ],
    cancelId: 'no',
    testId: 'review-apply-dialog',
  });
  if (ok !== 'yes') return 'kept';

  const now = useEditor.getState();
  if (base.replaceLast) {
    // the previous step 2 is replaced: one undo still goes back to before the cut
    const h = hUndo(now.history);
    useEditor.setState({ doc: base.doc, history: h.history });
  } else if (now.doc !== base.doc) {
    toast('warning', 'Timeline vừa thay đổi: bấm lại "Cắt theo bản duyệt".');
    return 'kept';
  }
  let removed = 0;
  let madeSubs = 0;
  useEditor.getState().commit(REVIEW_STEP2_LABEL, (d) => {
    const b = buildCleanup(d, mainClips(d), cuts, r.words, {
      smooth: opts.smooth,
      smoothDur: opts.smoothDur,
      regenSubs: regen,
      log: { at: new Date().toISOString(), source: `${draft.source} · đã duyệt`, topic: draft.topic, sections: draft.sections },
    });
    removed = b.removed;
    madeSubs = b.madeSubs;
    return withLearnedStyle(b.doc, r.words);
  });
  // spelling fixes go into the transcript (the cut script, "Phụ đề sau cắt", later steps read it)
  useEditor.setState((x) => ({
    ...(s.fixed && x.transcript ? { transcript: { ...x.transcript, words: r.words } } : {}),
    review: x.review ? { ...x.review, text, appliedAt: new Date().toISOString() } : x.review,
    revision: x.revision + 1,
    selection: null,
  }));
  closeReview();
  engine.pause();
  engine.seek(0);
  toast(
    'success',
    `Bước 2 xong: đã cắt ${cuts.length} chỗ, bớt ${num(removed)} giây.${madeSubs ? ` Đã tạo ${madeSubs} dòng phụ đề.` : ''} Hoàn tác (Ctrl+Z) để về trước Bước 2.`,
    undefined,
    9000,
  );
  announceLearnedStyle();
  return 'applied';
}

/** "Khôi phục bản AI đề xuất". */
export function originalReviewText(): string {
  return useEditor.getState().review?.original ?? '';
}

// ---------------- files ----------------

export async function downloadReviewText(text: string): Promise<void> {
  const doc = useEditor.getState().doc;
  const name = `${safeFileName(docName(doc))}_kich-ban-duyet.txt`;
  try {
    if (await saveTextFile(name, text, TXT)) toast('success', `Đã lưu Kịch bản duyệt "${name}".`);
  } catch (e) {
    toast('error', `Không lưu được file: ${(e as Error).message}`);
  }
}

/** A .txt saved earlier (or edited in another program): checked, then shown in the window. */
export async function openReviewFile(file: File): Promise<string | null> {
  const text = (await file.text()).replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  try {
    const parsed = parseReviewScript(text);
    if (!parsed.some((p) => p.kind === 'keep')) throw new ReviewError('File không có đoạn [ĐOẠN … | Nguồn: …] nào.');
  } catch (e) {
    toast('error', `"${file.name}" không phải Kịch bản duyệt: ${(e as Error).message}`, undefined, 9000);
    return null;
  }
  const name = docName(useEditor.getState().doc);
  const m = /^KỊCH BẢN DUYỆT:\s*(.+)$/m.exec(text);
  if (m && m[1].trim() !== name) toast('warning', `Kịch bản này của "${m[1].trim()}", video đang mở là "${name}". Kiểm tra mốc Nguồn trước khi cắt.`, undefined, 9000);
  replaceReviewText(text);
  toast('success', `Đã mở "${file.name}".`);
  return text;
}

/** SRT of the words the review keeps, timed on the original video. */
export async function exportReviewSrt(text: string): Promise<void> {
  const st = useEditor.getState();
  const draft = st.review;
  const words = st.transcript?.words ?? [];
  if (!draft || !words.length) return;
  const base = reviewBase() ?? { doc: st.doc };
  const r = readText(text, reviewInput(base.doc, draft, words));
  if (!r) return;
  const cues = wordsToCues(r.keptWords, segmentOptionsFor(subtitleStyle(st.doc)));
  if (!cues.length) {
    toast('info', 'Kịch bản duyệt không còn lời nào.');
    return;
  }
  await saveSrt(cues, 'review');
}

export type SrtKind = 'review' | 'final';

export const SRT_KIND_LABEL: Record<SrtKind, string> = {
  review: 'SRT bản duyệt (giờ video gốc)',
  final: 'SRT sau cắt (giờ video đã dựng, để đăng)',
};

export function srtFileName(doc: ProjectDoc, kind: SrtKind): string {
  return `${safeFileName(docName(doc), 'phu-de')}_${kind === 'review' ? 'SRT-ban-duyet_gio-video-goc' : 'SRT-sau-cat_gio-video-da-dung'}.srt`;
}

/** Write cues as SRT (the sample's form: UTF-8, LF, numbered blocks). */
export async function saveSrt(cues: Array<{ start: number; end: number; text: string }>, kind: SrtKind): Promise<void> {
  const doc = useEditor.getState().doc;
  const name = srtFileName(doc, kind);
  try {
    if (await saveTextFile(name, cuesToSrtText(cues), SRT)) toast('success', `Đã xuất ${SRT_KIND_LABEL[kind]}: ${cues.length} dòng, file "${name}".`, undefined, 7000);
  } catch (e) {
    toast('error', `Không xuất được .srt: ${(e as Error).message}`);
  }
}

// ---------------- "Rà từ đệm còn sót" ----------------

/** Before the cut: fillers among the words the review keeps, speech without words it keeps. */
export function scanReview(text: string): void {
  const st = useEditor.getState();
  const draft = st.review;
  const words = st.transcript?.words ?? [];
  if (!draft || !words.length) return;
  const base = reviewBase() ?? { doc: st.doc };
  const r = readText(text, reviewInput(base.doc, draft, words));
  if (!r) return;
  setReviewText(text);
  useReviewUi.setState({ scan: { when: 'before', hits: scanFillers(r.keptWords, r.keptVoice), minDur: draft.voiceMin } });
}

/** Before the cut: mark the chosen hits as cut in the review. */
export function markReviewHits(text: string, hits: FillerHit[]): void {
  const st = useEditor.getState();
  const draft = st.review;
  const words = st.transcript?.words ?? [];
  if (!draft || !hits.length) return;
  const base = reviewBase() ?? { doc: st.doc };
  const input = reviewInput(base.doc, draft, words);
  try {
    const next = renderReview(markInReview(readReview(text, input), hits), header(input), cutCount(draft));
    replaceReviewText(next);
    useReviewUi.setState({ scan: null });
    toast('success', `Đã đánh dấu cắt ${hits.length} chỗ trong Kịch bản duyệt ([-…-]). Bấm "Bước 2: Duyệt và cắt" khi xong.`);
  } catch (e) {
    toast('error', e instanceof ReviewError ? e.message : (e as Error).message);
  }
}

/** Words shown on the timeline now (source time). */
function shownWords(doc: ProjectDoc, words: TranscriptWord[]): TranscriptWord[] {
  const cov = coverage(mainClips(doc));
  return words.filter((w) => {
    const m = (w.start + w.end) / 2;
    return cov.some(([a, b]) => m >= a && m < b);
  });
}

function shownVoice(doc: ProjectDoc, voice: VoiceGap[]): VoiceGap[] {
  const cov = coverage(mainClips(doc));
  return voice.filter((v) => cov.some(([a, b]) => Math.min(b, v.end) - Math.max(a, v.start) >= (v.end - v.start) * 0.8));
}

/** After the cut: what is left on the timeline. */
export async function scanTimeline(minDur?: number): Promise<void> {
  const st = useEditor.getState();
  const words = st.transcript?.words ?? [];
  if (!st.doc.source || !words.length) {
    toast('info', 'Dự án chưa có bản chép lời. Chạy Bước 1 (hoặc Tối ưu video có thoại) trước.');
    return;
  }
  const md = minDur ?? cleanupOptions(st.doc).voiceMin;
  const env = await envelopeNow();
  if (env === undefined) return;
  const doc = useEditor.getState().doc;
  const voice = shownVoice(doc, findUntranscribedSpeech(words, env, doc.source!.duration, { minDur: md }));
  const hits = scanFillers(shownWords(doc, words), voice);
  useReviewUi.setState({ scan: { when: 'after', hits, minDur: md } });
  if (!env) toast('info', 'Không đo được mức âm thanh: chỉ rà các từ đệm có trong bản chép lời.');
}

/** The length looked for changed: search again (before the cut the review gets the new marks). */
export async function rescan(minDur: number, text: string): Promise<string | null> {
  const scan = useReviewUi.getState().scan;
  if (!scan) return null;
  if (scan.when === 'after') {
    await scanTimeline(minDur);
    return null;
  }
  const st = useEditor.getState();
  const draft = st.review;
  const words = st.transcript?.words ?? [];
  if (!draft || !words.length || !st.doc.source) return null;
  const env = await envelopeNow();
  if (env === undefined) return null;
  if (!env) {
    toast('info', 'Không đo được mức âm thanh: không tìm được tiếng nói không có chữ.');
    return null;
  }
  const base = reviewBase() ?? { doc: st.doc };
  const input = reviewInput(base.doc, draft, words);
  let segs;
  try {
    segs = readReview(text, input);
  } catch (e) {
    toast('error', e instanceof ReviewError ? e.message : (e as Error).message);
    return null;
  }
  const voice = findUntranscribedSpeech(words, env, st.doc.source.duration, { minDur });
  const nextInput = { ...input, voice };
  const next = renderReview(withVoice(segs, voice), header(nextInput), cutCount(draft));
  const original = renderReview(proposalDoc(nextInput), header(nextInput), cutCount(draft));
  replaceReviewText(next, { voice, voiceMin: minDur, original });
  const r = cutsFromReview(readReview(next, nextInput), nextInput, cleanupOptions(st.doc));
  useReviewUi.setState({ scan: { when: 'before', hits: scanFillers(r.keptWords, r.keptVoice), minDur } });
  return next;
}

/** After the cut: cut the chosen hits on the timeline (one undo step). */
export async function cutTimelineHits(hits: FillerHit[]): Promise<void> {
  const st = useEditor.getState();
  const words = st.transcript?.words ?? [];
  if (!hits.length || !st.doc.source) return;
  const env = await envelopeNow();
  if (env === undefined) return;
  const doc = useEditor.getState().doc;
  const opts = cleanupOptions(doc);
  const dur = doc.source!.duration;
  const kept = shownWords(doc, words);
  const raw = hitCuts(hits, kept);
  const cuts = refineCuts(raw, words, dur, opts, env);
  if (!cuts.length) {
    toast('info', 'Các chỗ đã chọn quá ngắn để cắt.');
    return;
  }
  const hasSubs = items(doc, 'subtitle').length > 0;
  let removed = 0;
  useEditor.getState().commit(SCAN_CUT_LABEL, (d) => {
    const r = applyCuts(d, cuts);
    removed = r.removed;
    let nd = withMainClips(r.doc, smoothJumpCuts(mainClips(r.doc), opts.smooth, opts.smoothDur));
    if (opts.regenSubs || !hasSubs) nd = setCues(nd, wordsToCues(mapWordsToTimeline(words, mainClips(nd)), segmentOptionsFor(subtitleStyle(d))));
    const old = d.cleanupLog;
    const log = {
      ...(old ?? { at: '', source: 'Rà từ đệm còn sót' }),
      at: new Date().toISOString(),
      cuts: mergeCuts([...(old?.cuts ?? []).map((c) => ({ ...c })), ...cuts], dur),
      removed: Math.round(((old?.removed ?? 0) + r.removed) * 1000) / 1000,
    };
    return { ...nd, cleanupLog: log };
  });
  useReviewUi.setState({ scan: null });
  toast('success', `Đã cắt ${cuts.length} chỗ còn sót, bớt ${num(removed, 2)} giây. Có thể Hoàn tác (Ctrl+Z).`);
}

export function closeScan(): void {
  useReviewUi.setState({ scan: null });
}

/** Play a hit (1 s before, 0,6 s after) where it is on the timeline now; false: not on the timeline. */
export function previewHit(h: Pick<FillerHit, 'start' | 'end'>, timelineAt: (t: number) => number | null): boolean {
  const t = timelineAt(h.start);
  if (t === null) return false;
  engine.pause();
  engine.seek(Math.max(0, t - 1));
  engine.play();
  const stopAt = h.end - h.start + 1.6;
  window.setTimeout(() => engine.pause(), stopAt * 1000);
  return true;
}

