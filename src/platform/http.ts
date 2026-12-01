// HTTP client for the two external APIs. Web: fetch directly (CORS).
// Electron: the main process performs the request (no CORS dependency).
import { electron, type ElectronHttpRequest } from './electron';
import { maskSecrets } from '../storage/settings';

export type HttpBody =
  | { kind: 'json'; value: unknown }
  | { kind: 'text'; value: string; contentType: string }
  | { kind: 'form'; parts: Array<{ name: string; value?: string; file?: { name: string; type: string; blob: Blob } }> }
  | { kind: 'raw'; blob: Blob; contentType: string };

export interface HttpRequest {
  url: string;
  method?: 'GET' | 'POST' | 'DELETE';
  headers?: Record<string, string>;
  body?: HttpBody;
  signal?: AbortSignal;
}

export interface HttpResponse {
  status: number;
  ok: boolean;
  headers: Record<string, string>;
  text: string;
  json<T = unknown>(): T;
}

export class HttpError extends Error {
  constructor(
    message: string,
    public readonly status: number,
    public readonly body: string,
  ) {
    super(maskSecrets(message));
  }
}

export class NetworkError extends Error {}

let reqSeq = 0;

export async function httpRequest(req: HttpRequest): Promise<HttpResponse> {
  const el = electron();
  if (el) return electronRequest(req, el);
  const headers: Record<string, string> = { ...(req.headers ?? {}) };
  let body: BodyInit | undefined;
  if (req.body) {
    switch (req.body.kind) {
      case 'json':
        headers['Content-Type'] = 'application/json';
        body = JSON.stringify(req.body.value);
        break;
      case 'text':
        headers['Content-Type'] = req.body.contentType;
        body = req.body.value;
        break;
      case 'form': {
        const fd = new FormData();
        for (const p of req.body.parts) {
          if (p.file) fd.append(p.name, p.file.blob, p.file.name);
          else fd.append(p.name, p.value ?? '');
        }
        body = fd;
        break;
      }
      case 'raw':
        headers['Content-Type'] = req.body.contentType;
        body = req.body.blob;
        break;
    }
  }
  let res: Response;
  try {
    res = await fetch(req.url, { method: req.method ?? (body ? 'POST' : 'GET'), headers, body, signal: req.signal });
  } catch (e) {
    if ((e as DOMException)?.name === 'AbortError') throw e;
    throw new NetworkError(
      'Không kết nối được tới máy chủ API. Kiểm tra mạng; nếu mạng ổn, có thể trình duyệt chặn CORS (xem KNOWN_ISSUES.md) — hãy dùng bản Windows portable.',
    );
  }
  const text = await res.text();
  const h: Record<string, string> = {};
  res.headers.forEach((v, k) => (h[k] = v));
  return wrap(res.status, h, text);
}

async function electronRequest(req: HttpRequest, el: NonNullable<ReturnType<typeof electron>>): Promise<HttpResponse> {
  const id = `r${++reqSeq}`;
  const headers: Record<string, string> = { ...(req.headers ?? {}) };
  let body: ElectronHttpRequest['body'];
  if (req.body) {
    switch (req.body.kind) {
      case 'json':
        headers['Content-Type'] = 'application/json';
        body = JSON.stringify(req.body.value);
        break;
      case 'text':
        headers['Content-Type'] = req.body.contentType;
        body = req.body.value;
        break;
      case 'form':
        body = {
          multipart: await Promise.all(
            req.body.parts.map(async (p) =>
              p.file ? { name: p.name, file: { name: p.file.name, type: p.file.type, data: await p.file.blob.arrayBuffer() } } : { name: p.name, value: p.value ?? '' },
            ),
          ),
        };
        break;
      case 'raw':
        headers['Content-Type'] = req.body.contentType;
        body = await req.body.blob.arrayBuffer();
        break;
    }
  }
  const onAbort = () => void el.httpAbort(id);
  req.signal?.addEventListener('abort', onAbort);
  try {
    const r = await el.http({ id, url: req.url, method: req.method ?? (body ? 'POST' : 'GET'), headers, body });
    if (req.signal?.aborted) throw new DOMException('Aborted', 'AbortError');
    if (r.status === 0) throw new NetworkError('Không kết nối được tới máy chủ API. Kiểm tra mạng.');
    return wrap(r.status, r.headers, r.body);
  } finally {
    req.signal?.removeEventListener('abort', onAbort);
  }
}

function wrap(status: number, headers: Record<string, string>, text: string): HttpResponse {
  return {
    status,
    ok: status >= 200 && status < 300,
    headers,
    text,
    json<T>() {
      return JSON.parse(text) as T;
    },
  };
}

/** Short API error description (masked) from a response body. */
export function apiErrorText(res: HttpResponse): string {
  let msg = res.text.slice(0, 400);
  try {
    const j = JSON.parse(res.text);
    msg = j?.error?.message ?? j?.detail?.message ?? (typeof j?.detail === 'string' ? j.detail : JSON.stringify(j?.detail ?? j)).slice(0, 400);
  } catch {
    /* keep raw text */
  }
  return maskSecrets(`HTTP ${res.status}: ${msg}`);
}
