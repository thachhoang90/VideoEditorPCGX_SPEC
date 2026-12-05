// "Chuyển Short bằng AI": ElevenLabs = ears (word timestamps), Gemini = brain
// (segment choice). Exact cut points are computed locally afterwards.
import { GEMINI } from '../config/app';
import { AiJsonError, parseAiResponse, postprocessAll, type PostContext } from '../core/aiPostprocess';
import { meanEnergy } from '../core/audioAnalysis';
import { formatBytes } from '../core/format';
import { quietPoints } from '../core/snap';
import { replaceWithSegments } from '../core/timeline';
import { withShortAspect } from '../core/project';
import { formatSentences, segmentsToWords, wordsPerMinute, wordsToSentences } from '../core/transcript';
import type { AiOption, ProjectDoc, SceneInfo, Transcript } from '../core/types';
import { transcribeElevenLabs } from '../ai/elevenlabs';
import { blobToBase64, generateJson, GeminiOverloadError, uploadGeminiFile, type GeminiPart } from '../ai/gemini';
import { mockMode, mockOptionsJson, mockTranscript } from '../ai/mock';
import { OPTIONS_SCHEMA, SYSTEM_EDITOR, TRANSCRIBE_SCHEMA, sceneLine, speechPrompt, transcribePrompt, visualPrompt } from '../ai/prompts';
import { extractAudio, makeProxy, sceneThumbs } from '../media/aiMediaClient';
import { engine } from '../media/player';
import { fallbackModels, maskSecrets, useSettings } from '../storage/settings';
import { requestConsent, type ConsentItem } from './consent';
import { analysisInputs } from './shortActions';
import { analysisBeforeShort } from './analysisActions';
import { startTask, toast, useEditor } from './store';
import { announceLearnedStyle, withLearnedStyle } from './learnedStyleActions';

export function aiAvailable(): { ok: boolean; reason?: string } {
  if (mockMode()) return { ok: true };
  if (!useSettings.getState().keys.gemini) {
    return { ok: false, reason: 'Chưa có API key Gemini. Vào Cài đặt (góc trên bên phải) → nhập key Gemini → Kiểm tra kết nối.' };
  }
  return { ok: true };
}

export class AiFlowError extends Error {}

const MAX_SCENES_FOR_IMAGES = 120;

let running: { abort: () => void } | null = null;
let preparing = false;

export function isAiRunning(): boolean {
  return !!running;
}

export async function runAiShort(): Promise<void> {
  if (running || preparing) return;
  if (!useEditor.getState().doc.source || !useEditor.getState().sourceRef) return;
  const avail0 = aiAvailable();
  if (!avail0.ok) {
    toast('error', avail0.reason!);
    return;
  }
  preparing = true;
  try {
    if (!(await analysisBeforeShort('Chuyển Short bằng AI'))) return;
  } finally {
    preparing = false;
  }
  if (running) return;
  const st = useEditor.getState();
  const src = st.doc.source;
  const ref = st.sourceRef;
  if (!src || !ref) return;
  const avail = aiAvailable();
  if (!avail.ok) {
    toast('error', avail.reason!);
    return;
  }
  const mock = mockMode();
  const { settings, keys } = useSettings.getState();
  const short = st.doc.short;
  const ac = new AbortController();
  let cancelJob: (() => void) | null = null;
  const abort = () => {
    ac.abort();
    cancelJob?.();
  };
  running = { abort };
  const task = startTask('Chuyển Short bằng AI', abort);
  const step = (label: string, p: number | null) => task.update(p, label);
  const t0 = performance.now();

  try {
    const inp = analysisInputs()!;
    const scenes: SceneInfo[] = (useEditor.getState().analysis?.scenes ?? []) as SceneInfo[];
    if (!useEditor.getState().analysis?.done.video) toast('warning', 'Video chưa phân tích xong: AI chọn đoạn với dữ liệu hiện có (thiếu chuyển cảnh/khoảng lặng nên điểm cắt kém chính xác hơn).');
    const duration = src.duration;
    const elKey = keys.elevenlabs;
    const deep = short.deepAnalysis && duration <= settings.deepMaxMinutes * 60;
    if (short.deepAnalysis && !deep) toast('info', `Phân tích sâu chỉ dùng cho video ngắn hơn ${settings.deepMaxMinutes} phút (chỉnh trong Cài đặt).`);

    // ---------- consent (first time per provider) ----------
    const existing = useEditor.getState().transcript;
    const needTranscript = !short.noSpeech && !existing && src.hasAudio;
    const audioBytes = Math.round((duration * 64_000) / 8);
    const items: ConsentItem[] = [];
    if (needTranscript) {
      items.push(
        elKey
          ? { provider: 'elevenlabs', what: 'Âm thanh của video (AAC mono ~64 kbps) để chép lời', bytes: audioBytes }
          : { provider: 'google', what: 'Âm thanh của video (AAC mono ~64 kbps) để chép lời bằng Gemini', bytes: audioBytes },
      );
    }
    items.push(
      short.noSpeech
        ? { provider: 'google', what: 'Danh sách cảnh (mốc thời gian, mức chuyển động và âm thanh)', bytes: Math.max(2_000, scenes.length * 80) }
        : { provider: 'google', what: 'Bản chép lời dạng văn bản và danh sách cảnh (mốc thời gian)', bytes: Math.round(duration * 18) },
    );
    if (short.noSpeech || !src.hasAudio || (inp.silences.length > 0 && !useEditor.getState().analysis?.audio?.speechLikely)) {
      const n = Math.min(MAX_SCENES_FOR_IMAGES, Math.max(1, scenes.length));
      items.push({ provider: 'google', what: `Ảnh thumbnail 320×180 của ${n} cảnh (nhánh video không lời)`, bytes: n * 14_000 });
    }
    if (deep) items.push({ provider: 'google', what: 'Bản video 360p của toàn bộ video (Phân tích sâu, qua Files API)', bytes: Math.round(duration * 62_000) });
    // (also shown with the fake provider so the dialog itself is testable)
    const ok = await requestConsent(items);
    if (!ok) throw new DOMException('Aborted', 'AbortError');

    // ---------- 1. transcript ----------
    let transcript: Transcript | undefined = existing;
    if (needTranscript) {
      step('Đang tách âm thanh…', 0);
      let audio: Blob | null = null;
      if (!mock) {
        const job = extractAudio(ref, (p) => step('Đang tách âm thanh…', p * 0.2));
        cancelJob = job.cancel;
        audio = await job.promise;
        cancelJob = null;
      }
      if (mock) {
        transcript = mockTranscript(duration, inp.silences);
      } else if (elKey) {
        step(`Đang chép lời bằng ElevenLabs (${formatBytes(audio!.size)})…`, 0.22);
        transcript = await transcribeElevenLabs(audio!, {
          key: elKey,
          language: settings.transcribeLanguage,
          fileName: 'audio.aac',
          signal: ac.signal,
          onRetry: (n) => step(`ElevenLabs bận (HTTP ${n.status}): thử lại sau ${Math.round(n.delayMs / 1000)} giây (lần ${n.attempt + 1}/${n.maxAttempts})…`, 0.22),
        });
      } else {
        step('Đang chép lời bằng Gemini…', 0.22);
        transcript = await transcribeWithGemini(audio!, keys.gemini, settings.geminiModel, settings.transcribeLanguage, ac.signal, (s) => step(s, 0.25));
        toast('warning', 'Chép lời bằng Gemini (không có key ElevenLabs): độ chính xác điểm cắt thấp hơn.');
      }
      useEditor.setState((s) => ({ transcript, revision: s.revision + 1 }));
    }

    // ---------- 2. branch ----------
    const words = transcript?.words ?? [];
    const wpm = wordsPerMinute(words, duration);
    const noSpeech = short.noSpeech || !src.hasAudio || wpm < settings.noSpeechWpm;
    const count = Math.max(1, Math.min(3, short.optionCount));
    const target = short.targetDuration;

    // ---------- 3. Gemini request ----------
    const parts: GeminiPart[] = [];
    if (!noSpeech) {
      const sentences = wordsToSentences(words);
      parts.push({ text: speechPrompt({ transcript: formatSentences(sentences), scenes, duration, target, topic: short.topic, count, allowReorder: short.allowReorder }) });
    } else {
      const chosen = pickScenes(scenes, duration, MAX_SCENES_FOR_IMAGES);
      parts.push({ text: visualPrompt({ scenes: chosen, duration, target, topic: short.topic, count, allowReorder: short.allowReorder, withImages: true, withVideo: deep }) });
      let images: string[] = [];
      if (!mock) {
        step(`Đang chuẩn bị ảnh ${chosen.length} cảnh…`, 0.3);
        const job = sceneThumbs(ref, chosen.map((s) => (s.start + s.end) / 2), (p) => step(`Đang chuẩn bị ảnh ${chosen.length} cảnh…`, 0.3 + p * 0.1));
        cancelJob = job.cancel;
        images = await job.promise;
        cancelJob = null;
      }
      chosen.forEach((s, i) => {
        parts.push({ text: sceneLine(i, s) });
        if (images[i]) parts.push({ inlineData: { mimeType: 'image/jpeg', data: images[i] } });
      });
      if (deep && !mock) {
        step('Đang tạo bản 360p cho Phân tích sâu…', 0.4);
        const job = makeProxy(ref, (p) => step('Đang tạo bản 360p cho Phân tích sâu…', 0.4 + p * 0.2));
        cancelJob = job.cancel;
        const proxy = await job.promise;
        cancelJob = null;
        step(`Đang tải bản 360p lên Gemini (${formatBytes(proxy.size)})…`, 0.6);
        const f = await uploadGeminiFile(keys.gemini, proxy, 'video/mp4', `${src.name}-360p.mp4`, ac.signal, () => step('Gemini đang xử lý video…', 0.65));
        parts.unshift({ fileData: { mimeType: f.mimeType || 'video/mp4', fileUri: f.uri } });
      }
    }

    const ctx: PostContext = {
      duration,
      target,
      keepOrder: !short.allowReorder,
      words: noSpeech ? undefined : words,
      silences: inp.silences,
      quiet: quietPoints(inp.silences, inp.energy),
      segScore: (a, b) => (inp.energy ? meanEnergy(inp.energy.data, inp.energy.rate, a, b) : 0) + motionScore(inp.motion, a, b),
    };

    let options: AiOption[] = [];
    for (let attempt = 1; attempt <= 2; attempt++) {
      step(attempt === 1 ? 'Gemini đang chọn đoạn…' : 'JSON lỗi, đang thử lại lần 2…', 0.7);
      const text = mock
        ? mock === 'bad'
          ? '{"options": [ {"title": "thiếu ngoặc"'
          : mockOptionsJson(duration, target, count, scenes)
        : (await geminiJson({ system: SYSTEM_EDITOR, parts, schema: OPTIONS_SCHEMA, signal: ac.signal, step: (l) => step(l, 0.7), label: 'Gemini đang chọn đoạn' })).text;
      try {
        options = postprocessAll(parseAiResponse(text), ctx);
        if (!options.length) throw new AiJsonError('Không có phương án hợp lệ sau hậu xử lý');
        break;
      } catch (e) {
        if (e instanceof GeminiOverloadError) throw e;
        if (!(e instanceof AiJsonError) || attempt === 2) {
          throw new AiFlowError(
            `Gemini trả về dữ liệu không dùng được (${(e as Error).message}) sau 2 lần thử. Hãy thử lại sau, đổi model trong Cài đặt, hoặc dùng "Chuyển Short thủ công".`,
          );
        }
      }
    }

    // ---------- 4. show & load the best option ----------
    options = options.slice(0, count);
    useEditor.getState().commit('Chuyển Short bằng AI', (d) => applyOption({ ...d, aiOptions: options }, options[0]));
    useEditor.setState({ selection: null });
    engine.pause();
    engine.seek(0);
    const secs = Math.round((performance.now() - t0) / 1000);
    toast(
      'success',
      `AI đã tạo ${options.length} phương án (${noSpeech ? 'nhánh không lời' : `${Math.round(wpm)} từ/phút`}) sau ${secs} giây. Đã nạp phương án điểm cao nhất lên timeline.`,
    );
    announceLearnedStyle();
  } catch (e) {
    if ((e as DOMException)?.name === 'AbortError') toast('info', 'Đã hủy Chuyển Short bằng AI.');
    else toast('error', maskSecrets((e as Error).message ?? String(e)), e instanceof AiFlowError ? undefined : 'Gợi ý: có thể dùng "Chuyển Short thủ công" (chạy offline).', 15000);
  } finally {
    running = null;
    task.done();
  }
}

function applyOption(d: ProjectDoc, opt: AiOption): ProjectDoc {
  const next: ProjectDoc = {
    ...replaceWithSegments(
      withShortAspect(d),
      opt.segments.map((s, i) => ({ start: s.start, end: s.end, reason: `${opt.title} — ${i === 0 ? 'Hook: ' : ''}${s.reason || opt.reason}` })),
      'ai',
    ),
    activeAiOptionId: opt.id,
  };
  // 2.4 E (việc 0): the ticked parts of the learnt style, same undo step
  return withLearnedStyle(next, useEditor.getState().transcript?.words ?? null);
}

export function loadAiOption(id: string): void {
  const st = useEditor.getState();
  const opt = st.doc.aiOptions.find((o) => o.id === id);
  if (!opt) return;
  st.commit(`Nạp phương án AI "${opt.title}"`, (d) => applyOption(d, opt));
  announceLearnedStyle();
  useEditor.setState({ selection: null });
  engine.pause();
  engine.seek(0);
}

/**
 * Gemini call with the app's retry policy: overload / rate-limit errors are
 * retried with backoff (progress shown in the task), then the fallback model
 * from Settings is used.
 */
export async function geminiJson(o: {
  system: string;
  parts: GeminiPart[];
  schema: object;
  signal: AbortSignal;
  step: (label: string) => void;
  label: string;
  temperature?: number;
  key?: string;
  model?: string;
}): Promise<{ text: string; model: string }> {
  const { settings, keys } = useSettings.getState();
  const model = o.model || settings.geminiModel || GEMINI.defaultModel;
  const r = await generateJson({
    key: o.key || keys.gemini,
    model,
    fallbackModels: fallbackModels(settings),
    system: o.system,
    parts: o.parts,
    schema: o.schema,
    temperature: o.temperature,
    signal: o.signal,
    onRetry: (n) =>
      o.step(
        `${n.model ?? 'Gemini'} ${n.status === 429 ? 'đang giới hạn lượt gọi' : n.status ? `đang quá tải (HTTP ${n.status})` : 'lỗi mạng'}: thử lại sau ${Math.round(n.delayMs / 1000)} giây (lần ${n.attempt + 1}/${n.maxAttempts})…`,
      ),
    onFallback: (m) => {
      o.step(`Chuyển sang model dự phòng ${m}…`);
      toast('warning', `Model ${model} đang quá tải, chuyển sang model dự phòng ${m}.`);
    },
  });
  o.step(`${o.label} (${r.model})…`);
  return r;
}

export async function transcribeWithGemini(
  audio: Blob,
  key: string,
  model: string,
  language: string,
  signal: AbortSignal,
  onStep: (s: string) => void,
): Promise<Transcript> {
  let audioPart: GeminiPart;
  if (audio.size > GEMINI.inlineLimitBytes) {
    onStep(`Đang tải âm thanh lên Gemini (${formatBytes(audio.size)})…`);
    const f = await uploadGeminiFile(key, audio, 'audio/aac', 'audio.aac', signal);
    audioPart = { fileData: { mimeType: 'audio/aac', fileUri: f.uri } };
  } else {
    audioPart = { inlineData: { mimeType: 'audio/aac', data: await blobToBase64(audio) } };
  }
  onStep('Gemini đang chép lời…');
  for (let attempt = 1; attempt <= 2; attempt++) {
    const { text } = await geminiJson({ system: 'Bạn là công cụ chép lời chính xác.', parts: [audioPart, { text: transcribePrompt(language) }], schema: TRANSCRIBE_SCHEMA, temperature: 0, signal, step: onStep, label: 'Gemini đang chép lời', key, model });
    try {
      const j = JSON.parse(text.replace(/^```(?:json)?|```$/g, ''));
      const segs = (Array.isArray(j?.segments) ? j.segments : [])
        .map((s: { start: unknown; end: unknown; speaker?: unknown; text?: unknown }) => ({ start: Number(s.start), end: Number(s.end), speaker: s.speaker ? String(s.speaker) : undefined, text: String(s.text ?? '') }))
        .filter((s: { start: number; end: number }) => Number.isFinite(s.start) && Number.isFinite(s.end) && s.end > s.start);
      return { provider: 'gemini', language: j?.language, approximate: true, createdAt: new Date().toISOString(), words: segmentsToWords(segs) };
    } catch {
      if (attempt === 2) throw new AiFlowError('Gemini trả về bản chép lời không hợp lệ. Hãy thử lại hoặc dùng key ElevenLabs.');
    }
  }
  throw new AiFlowError('Không chép lời được.');
}

/** Keep at most `max` scenes for images: longest / most dynamic first, back in time order. */
function pickScenes(scenes: SceneInfo[], duration: number, max: number): SceneInfo[] {
  const list = scenes.length ? scenes : [{ start: 0, end: duration, motion: 0, energy: 0 }];
  if (list.length <= max) return list;
  return list
    .map((s, i) => ({ s, i, v: (s.end - s.start) * (0.5 + s.motion + s.energy) }))
    .sort((a, b) => b.v - a.v)
    .slice(0, max)
    .sort((a, b) => a.i - b.i)
    .map((x) => x.s);
}

function motionScore(m: Array<{ t: number; m: number }> | undefined, a: number, b: number): number {
  if (!m?.length) return 0;
  let s = 0;
  let n = 0;
  for (const x of m) {
    if (x.t < a) continue;
    if (x.t > b) break;
    s += x.m;
    n++;
  }
  return n ? Math.min(1, (s / n) * 8) : 0;
}
