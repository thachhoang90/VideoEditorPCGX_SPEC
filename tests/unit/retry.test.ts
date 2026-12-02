import { afterEach, describe, expect, it, vi } from 'vitest';
import { isRetryableStatus, retryDelayMs } from '../../src/platform/retry';
import { generateJson, GeminiOverloadError } from '../../src/ai/gemini';

const okBody = JSON.stringify({ candidates: [{ content: { parts: [{ text: '{"options":[]}' }] }, finishReason: 'STOP' }] });
const busyBody = JSON.stringify({
  error: { code: 503, message: 'This model is currently experiencing high demand.', status: 'UNAVAILABLE', details: [{ '@type': 'type.googleapis.com/google.rpc.RetryInfo', retryDelay: '0.5s' }] },
});

function stubFetch(responses: Array<{ status: number; body: string }>) {
  const calls: string[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      calls.push(url);
      const r = responses.shift() ?? { status: 503, body: busyBody };
      return new Response(r.body, { status: r.status, headers: { 'content-type': 'application/json' } });
    }),
  );
  return calls;
}

afterEach(() => vi.unstubAllGlobals());

describe('retry policy', () => {
  it('classifies statuses and honours server hints', () => {
    expect(isRetryableStatus(503)).toBe(true);
    expect(isRetryableStatus(429)).toBe(true);
    expect(isRetryableStatus(400)).toBe(false);
    expect(retryDelayMs(1, {}, busyBody)).toBe(500);
    expect(retryDelayMs(1, { 'retry-after': '7' })).toBe(7000);
    expect(retryDelayMs(1, { 'retry-after': '300' })).toBe(30000);
    expect(retryDelayMs(2, {}, '', () => 0.5)).toBe(5000);
  });
});

describe('generateJson retry + fallback', () => {
  it('retries a 503 then succeeds on the same model', async () => {
    const calls = stubFetch([
      { status: 503, body: busyBody },
      { status: 200, body: okBody },
    ]);
    const notices: number[] = [];
    const r = await generateJson({ key: 'k', model: 'main', fallbackModels: ['backup'], system: 's', parts: [{ text: 'x' }], schema: {}, onRetry: (n) => notices.push(n.status) });
    expect(r.model).toBe('main');
    expect(calls.length).toBe(2);
    expect(notices).toEqual([503]);
  });

  it('switches to the fallback model after repeated 503', async () => {
    const calls = stubFetch([
      { status: 503, body: busyBody },
      { status: 503, body: busyBody },
      { status: 200, body: okBody },
    ]);
    const fallbacks: string[] = [];
    const r = await generateJson({ key: 'k', model: 'main', fallbackModels: ['backup'], maxAttempts: 2, system: 's', parts: [{ text: 'x' }], schema: {}, onFallback: (m) => fallbacks.push(m) });
    expect(r.model).toBe('backup');
    expect(fallbacks).toEqual(['backup']);
    expect(calls[2]).toContain('/models/backup:generateContent');
  });

  it('gives a clear overload error when every model stays busy', async () => {
    stubFetch([]);
    await expect(generateJson({ key: 'k', model: 'main', fallbackModels: ['backup'], maxAttempts: 2, system: 's', parts: [{ text: 'x' }], schema: {} })).rejects.toBeInstanceOf(GeminiOverloadError);
  });

  it('does not retry a 400 that is not a schema problem', async () => {
    const calls = stubFetch([{ status: 400, body: JSON.stringify({ error: { message: 'API key not valid' } }) }]);
    await expect(generateJson({ key: 'k', model: 'main', system: 's', parts: [{ text: 'x' }], schema: {} })).rejects.toThrow(/API key not valid/);
    expect(calls.length).toBe(1);
  });
});
