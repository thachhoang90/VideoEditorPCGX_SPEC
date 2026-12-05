// ElevenLabs Speech to Text ("tai"): word-level timestamps + diarization.
// API: POST /v1/speech-to-text (multipart), header xi-api-key, model scribe_v2.
import { ELEVENLABS } from '../config/app';
import { apiErrorText, httpRequest, type HttpResponse } from '../platform/http';
import { isRetryableStatus, retryDelayMs, sleep, type RetryNotice } from '../platform/retry';
import type { Transcript, TranscriptWord } from '../core/types';

export async function testElevenLabsKey(key: string, signal?: AbortSignal): Promise<{ ok: boolean; message: string }> {
  if (!key) return { ok: false, message: 'Chưa nhập key.' };
  const res = await httpRequest({ url: `${ELEVENLABS.baseUrl}/v1/models`, headers: { 'xi-api-key': key }, signal });
  if (res.ok) {
    let hasScribe = false;
    try {
      const models = res.json<Array<{ model_id: string }>>();
      hasScribe = Array.isArray(models) && models.some((m) => m.model_id?.startsWith('scribe'));
    } catch {
      /* ignore */
    }
    return { ok: true, message: hasScribe ? 'Kết nối ElevenLabs thành công.' : 'Kết nối ElevenLabs thành công (danh sách model không liệt kê Scribe, vẫn thử được).' };
  }
  if (res.status === 401) {
    if (/missing_permissions|permission/i.test(res.text)) {
      return { ok: true, message: 'Key hợp lệ nhưng thiếu quyền đọc danh sách model; chức năng chép lời vẫn có thể hoạt động nếu key có quyền Speech to Text.' };
    }
    return { ok: false, message: 'Key ElevenLabs không hợp lệ (401).' };
  }
  return { ok: false, message: apiErrorText(res) };
}

interface ElWord {
  text: string;
  start?: number;
  end?: number;
  type: 'word' | 'spacing' | 'audio_event';
  speaker_id?: string;
}

export async function transcribeElevenLabs(
  audio: Blob,
  opts: { key: string; language: string; fileName: string; signal?: AbortSignal; onRetry?: (n: RetryNotice) => void },
): Promise<Transcript> {
  const parts: Array<{ name: string; value?: string; file?: { name: string; type: string; blob: Blob } }> = [
    { name: 'model_id', value: ELEVENLABS.modelId },
    { name: 'timestamps_granularity', value: 'word' },
    { name: 'diarize', value: 'true' },
    { name: 'tag_audio_events', value: 'false' },
    // 2.4.x: keep every filler (ừm, ờ, à…), false start and stutter in the text: the review shows them,
    // the cut rules find them (true would drop them from the words but leave them in the sound)
    { name: 'no_verbatim', value: 'false' },
    { name: 'file', file: { name: opts.fileName, type: audio.type || 'audio/aac', blob: audio } },
  ];
  if (opts.language && opts.language !== 'auto') parts.push({ name: 'language_code', value: opts.language });
  const maxAttempts = 3;
  let res: HttpResponse | null = null;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    res = await httpRequest({
      url: `${ELEVENLABS.baseUrl}/v1/speech-to-text`,
      method: 'POST',
      headers: { 'xi-api-key': opts.key },
      body: { kind: 'form', parts },
      signal: opts.signal,
    });
    if (res.ok || !isRetryableStatus(res.status) || attempt === maxAttempts) break;
    const delayMs = retryDelayMs(attempt, res.headers, res.text);
    opts.onRetry?.({ attempt, maxAttempts, delayMs, status: res.status });
    await sleep(delayMs, opts.signal);
  }
  if (!res || !res.ok) throw new Error(`ElevenLabs lỗi khi chép lời: ${res ? apiErrorText(res) : 'không có phản hồi'}`);
  const j = res.json<{ language_code?: string; words?: ElWord[] }>();
  return {
    provider: 'elevenlabs',
    language: j.language_code,
    approximate: false,
    createdAt: new Date().toISOString(),
    words: normaliseElevenLabsWords(j.words ?? []),
  };
}

export function normaliseElevenLabsWords(words: ElWord[]): TranscriptWord[] {
  const out: TranscriptWord[] = [];
  for (const w of words) {
    if (w.type !== 'word' || typeof w.start !== 'number' || typeof w.end !== 'number') continue;
    const text = w.text.trim();
    if (!text) continue;
    out.push({ text, start: w.start, end: Math.max(w.start, w.end), speaker: w.speaker_id });
  }
  out.sort((a, b) => a.start - b.start);
  return out;
}
