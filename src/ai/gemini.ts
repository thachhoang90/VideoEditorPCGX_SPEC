// Gemini REST client ("não"): generateContent with structured output, the
// Files API (multipart upload) and model listing for the connection test.
import { GEMINI } from '../config/app';
import { apiErrorText, httpRequest, type HttpResponse } from '../platform/http';
import { isRetryableStatus, retryDelayMs, sleep, type RetryNotice } from '../platform/retry';

export type GeminiPart =
  | { text: string }
  | { inlineData: { mimeType: string; data: string } }
  | { fileData: { mimeType: string; fileUri: string } };

export async function listGeminiModels(key: string, signal?: AbortSignal): Promise<string[]> {
  const res = await httpRequest({ url: `${GEMINI.baseUrl}/v1beta/models?pageSize=1000`, headers: { 'x-goog-api-key': key }, signal });
  if (!res.ok) throw new Error(apiErrorText(res));
  const j = res.json<{ models?: Array<{ name: string; supportedGenerationMethods?: string[] }> }>();
  return (j.models ?? [])
    .filter((m) => !m.supportedGenerationMethods || m.supportedGenerationMethods.includes('generateContent'))
    .map((m) => m.name.replace(/^models\//, ''))
    .filter((n) => n.startsWith('gemini'))
    .sort();
}

export async function testGeminiKey(key: string, model: string, signal?: AbortSignal): Promise<{ ok: boolean; message: string; models: string[] }> {
  if (!key) return { ok: false, message: 'Chưa nhập key.', models: [] };
  try {
    const models = await listGeminiModels(key, signal);
    const has = models.includes(model);
    return {
      ok: true,
      models,
      message: has
        ? `Kết nối Gemini thành công. Model "${model}" khả dụng.`
        : `Kết nối thành công nhưng không thấy model "${model}" trong danh sách (${models.length} model). Hãy chọn model khác trong ô gợi ý.`,
    };
  } catch (e) {
    const m = (e as Error).message;
    if (/API_KEY_INVALID|API key not valid|401|403/i.test(m)) return { ok: false, message: 'Key Gemini không hợp lệ hoặc chưa bật Gemini API.', models: [] };
    return { ok: false, message: m, models: [] };
  }
}

export class GeminiBlockedError extends Error {}

interface GenerateArgs {
  key: string;
  model: string;
  /** Tried in order after the main model keeps failing with overload errors. */
  fallbackModels?: string[];
  system: string;
  parts: GeminiPart[];
  schema: object;
  temperature?: number;
  signal?: AbortSignal;
  /** Called before each wait (overload / rate limit). */
  onRetry?: (n: RetryNotice) => void;
  /** Called when switching to a fallback model. */
  onFallback?: (model: string, reason: string) => void;
  /** Attempts per model (default 4). */
  maxAttempts?: number;
}

export interface GenerateResult {
  text: string;
  model: string;
}

export class GeminiOverloadError extends Error {}

/**
 * generateContent with JSON output constrained by a JSON Schema.
 * Overload / rate-limit errors (408, 429, 5xx) are retried with backoff, then
 * the fallback models are tried. Returns the raw text and the model used.
 */
export async function generateJson(a: GenerateArgs): Promise<GenerateResult> {
  const models = [a.model, ...(a.fallbackModels ?? [])].map((m) => m.trim()).filter((m, i, arr) => m && arr.indexOf(m) === i);
  const maxAttempts = a.maxAttempts ?? 4;
  const base = {
    systemInstruction: { parts: [{ text: a.system }] },
    contents: [{ role: 'user', parts: a.parts }],
  };
  const configs = [
    { responseMimeType: 'application/json', responseJsonSchema: a.schema, temperature: a.temperature ?? 0.7 },
    // Fallback for models that only accept the newer response_format field.
    { responseFormat: { text: { mimeType: 'APPLICATION_JSON', schema: a.schema } }, temperature: a.temperature ?? 0.7 },
  ];
  let lastErr = '';
  let lastStatus = 0;
  for (let mi = 0; mi < models.length; mi++) {
    const model = models[mi];
    if (mi > 0) a.onFallback?.(model, lastErr);
    const url = `${GEMINI.baseUrl}/v1beta/models/${encodeURIComponent(model)}:generateContent`;
    let cfg = 0;
    let nextModel = false;
    for (let attempt = 1; attempt <= maxAttempts && !nextModel; attempt++) {
      let res: HttpResponse;
      try {
        res = await httpRequest({
          url,
          method: 'POST',
          headers: { 'x-goog-api-key': a.key },
          body: { kind: 'json', value: { ...base, generationConfig: configs[cfg] } },
          signal: a.signal,
        });
      } catch (e) {
        if ((e as DOMException)?.name === 'AbortError') throw e;
        // network hiccup: treat like a temporary error
        lastErr = (e as Error).message;
        lastStatus = 0;
        if (attempt < maxAttempts) {
          const delayMs = retryDelayMs(attempt);
          a.onRetry?.({ attempt, maxAttempts, delayMs, status: 0, model });
          await sleep(delayMs, a.signal);
        }
        continue;
      }
      if (res.ok) return { text: extractText(res.json()), model };
      lastErr = apiErrorText(res);
      lastStatus = res.status;
      if (res.status === 400 && cfg === 0 && /response_?json_?schema|responseJsonSchema|Unknown name|schema/i.test(res.text)) {
        cfg = 1; // retry immediately with the other structured-output field
        attempt--;
        continue;
      }
      if (isRetryableStatus(res.status)) {
        if (attempt < maxAttempts) {
          const delayMs = retryDelayMs(attempt, res.headers, res.text);
          a.onRetry?.({ attempt, maxAttempts, delayMs, status: res.status, model });
          await sleep(delayMs, a.signal);
        }
        continue;
      }
      // Unknown / unavailable model → try the next one; other errors are final.
      if (res.status === 404) {
        nextModel = true;
        continue;
      }
      throw new Error(`Gemini lỗi: ${lastErr}`);
    }
  }
  if (lastStatus === 0 || isRetryableStatus(lastStatus)) {
    throw new GeminiOverloadError(
      `Gemini đang quá tải hoặc giới hạn lượt gọi (${lastStatus ? `HTTP ${lastStatus}` : 'lỗi mạng'}). Đã thử lại ${maxAttempts} lần với ${models.length > 1 ? `các model ${models.join(', ')}` : `model ${models[0]}`}. Hãy thử lại sau vài phút hoặc đổi model trong Cài đặt.`,
    );
  }
  throw new Error(`Gemini lỗi: ${lastErr}`);
}

interface GenResponse {
  candidates?: Array<{ content?: { parts?: Array<{ text?: string; thought?: boolean }> }; finishReason?: string }>;
  promptFeedback?: { blockReason?: string };
}

export function extractText(j: GenResponse): string {
  if (j.promptFeedback?.blockReason) throw new GeminiBlockedError(`Gemini từ chối yêu cầu (${j.promptFeedback.blockReason}).`);
  const c = j.candidates?.[0];
  if (!c) throw new Error('Gemini không trả về kết quả.');
  const text = (c.content?.parts ?? [])
    .filter((p) => !p.thought && typeof p.text === 'string')
    .map((p) => p.text)
    .join('');
  if (!text && c.finishReason && c.finishReason !== 'STOP') throw new GeminiBlockedError(`Gemini dừng sớm (${c.finishReason}).`);
  return text;
}

export interface GeminiFile {
  name: string;
  uri: string;
  mimeType: string;
  state?: string;
}

/** Upload a blob with the Files API (single multipart request), then wait until ACTIVE. */
export async function uploadGeminiFile(
  key: string,
  blob: Blob,
  mimeType: string,
  displayName: string,
  signal?: AbortSignal,
  onState?: (s: string) => void,
): Promise<GeminiFile> {
  const boundary = `pcgx${Math.random().toString(36).slice(2)}`;
  const meta = JSON.stringify({ file: { displayName } });
  const body = new Blob([
    `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${meta}\r\n`,
    `--${boundary}\r\nContent-Type: ${mimeType}\r\n\r\n`,
    blob,
    `\r\n--${boundary}--\r\n`,
  ]);
  const res = await httpRequest({
    url: `${GEMINI.baseUrl}/upload/v1beta/files`,
    method: 'POST',
    headers: { 'x-goog-api-key': key, 'X-Goog-Upload-Protocol': 'multipart' },
    body: { kind: 'raw', blob: body, contentType: `multipart/related; boundary=${boundary}` },
    signal,
  });
  if (!res.ok) throw new Error(`Tải file lên Gemini thất bại: ${apiErrorText(res)}`);
  let file = res.json<{ file: GeminiFile }>().file;
  const started = Date.now();
  while (file.state && file.state !== 'ACTIVE') {
    if (file.state === 'FAILED') throw new Error('Gemini xử lý file thất bại.');
    if (Date.now() - started > 10 * 60 * 1000) throw new Error('Gemini xử lý file quá lâu.');
    onState?.(file.state);
    await new Promise((r) => setTimeout(r, 2500));
    if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
    const g = await httpRequest({ url: `${GEMINI.baseUrl}/v1beta/${file.name}`, headers: { 'x-goog-api-key': key }, signal });
    if (!g.ok) throw new Error(`Không kiểm tra được trạng thái file: ${apiErrorText(g)}`);
    file = g.json<GeminiFile>();
  }
  return file;
}

export function blobToBase64(blob: Blob): Promise<string> {
  return blob.arrayBuffer().then((buf) => {
    const u8 = new Uint8Array(buf);
    let s = '';
    for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, Array.from(u8.subarray(i, i + 0x8000)));
    return btoa(s);
  });
}
