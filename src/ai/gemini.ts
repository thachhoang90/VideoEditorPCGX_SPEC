// Gemini REST client ("não"): generateContent with structured output, the
// Files API (multipart upload) and model listing for the connection test.
import { GEMINI } from '../config/app';
import { apiErrorText, httpRequest } from '../platform/http';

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
  system: string;
  parts: GeminiPart[];
  schema: object;
  temperature?: number;
  signal?: AbortSignal;
}

/** generateContent with JSON output constrained by a JSON Schema. Returns the raw text. */
export async function generateJson(a: GenerateArgs): Promise<string> {
  const url = `${GEMINI.baseUrl}/v1beta/models/${encodeURIComponent(a.model)}:generateContent`;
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
  for (let i = 0; i < configs.length; i++) {
    const res = await httpRequest({
      url,
      method: 'POST',
      headers: { 'x-goog-api-key': a.key },
      body: { kind: 'json', value: { ...base, generationConfig: configs[i] } },
      signal: a.signal,
    });
    if (res.ok) return extractText(res.json());
    lastErr = apiErrorText(res);
    const schemaProblem = res.status === 400 && /response_?json_?schema|responseJsonSchema|Unknown name|schema/i.test(res.text);
    if (!schemaProblem) break;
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
