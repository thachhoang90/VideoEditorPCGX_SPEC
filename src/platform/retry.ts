// Retry policy for the external APIs. Overload / rate-limit responses
// (HTTP 408, 429, 5xx, e.g. Gemini "503 model is currently experiencing high
// demand") are temporary: wait with backoff (honouring the server's hint) and
// try again; the caller may then switch to a fallback model.

export const RETRYABLE_STATUS = new Set([408, 429, 500, 502, 503, 504]);

export function isRetryableStatus(status: number): boolean {
  return RETRYABLE_STATUS.has(status);
}

/** Base backoff per attempt (1-based), seconds. */
const BACKOFF_S = [2, 5, 10, 20, 30];
export const MAX_DELAY_MS = 30_000;

/**
 * Delay before the next attempt. Uses, in order: Google RetryInfo
 * (`error.details[].retryDelay: "13s"`), the Retry-After header, then the
 * backoff table with ±20 % jitter. Capped at 30 s.
 */
export function retryDelayMs(attempt: number, headers: Record<string, string> = {}, body = '', rnd: () => number = Math.random): number {
  let hint: number | null = null;
  try {
    const j = JSON.parse(body);
    const details: Array<{ retryDelay?: string }> = j?.error?.details ?? [];
    for (const d of details) {
      const m = typeof d.retryDelay === 'string' ? /^([\d.]+)s$/.exec(d.retryDelay) : null;
      if (m) hint = Number(m[1]) * 1000;
    }
  } catch {
    /* not JSON */
  }
  const ra = headers['retry-after'] ?? headers['Retry-After'];
  if (hint === null && ra) {
    const s = Number(ra);
    if (Number.isFinite(s)) hint = s * 1000;
    else {
      const t = Date.parse(ra);
      if (Number.isFinite(t)) hint = Math.max(0, t - Date.now());
    }
  }
  if (hint !== null) return Math.min(MAX_DELAY_MS, Math.max(500, hint));
  const base = BACKOFF_S[Math.min(BACKOFF_S.length - 1, Math.max(0, attempt - 1))] * 1000;
  return Math.min(MAX_DELAY_MS, Math.round(base * (0.8 + rnd() * 0.4)));
}

export function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(new DOMException('Aborted', 'AbortError'));
    const t = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(t);
      reject(new DOMException('Aborted', 'AbortError'));
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

export interface RetryNotice {
  attempt: number;
  maxAttempts: number;
  delayMs: number;
  status: number;
  model?: string;
}
