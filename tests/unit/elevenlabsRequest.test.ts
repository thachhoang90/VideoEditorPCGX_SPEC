// 2.4.x: the speech-to-text request keeps the fillers (no_verbatim=false), so
// the review and the cut rules see every ừm / ờ the speaker said.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { transcribeElevenLabs } from '../../src/ai/elevenlabs';

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('ElevenLabs Speech to Text: yêu cầu gửi đi', () => {
  it('giữ từ đệm (no_verbatim=false), mốc theo từ, scribe_v2, tiếng Việt', async () => {
    let sent: FormData | null = null;
    vi.stubGlobal('fetch', async (_url: string, init: RequestInit) => {
      sent = init.body as FormData;
      const body = JSON.stringify({
        language_code: 'vie',
        words: [
          { text: 'ừm', start: 0.1, end: 0.4, type: 'word' },
          { text: ' ', start: 0.4, end: 0.5, type: 'spacing' },
          { text: 'chào', start: 0.5, end: 0.8, type: 'word' },
        ],
      });
      return new Response(body, { status: 200, headers: { 'content-type': 'application/json' } });
    });
    const t = await transcribeElevenLabs(new Blob([new Uint8Array(8)], { type: 'audio/aac' }), { key: 'k', language: 'vi', fileName: 'audio.aac' });
    expect(sent).not.toBeNull();
    const f = sent as unknown as FormData;
    expect(f.get('no_verbatim')).toBe('false');
    expect(f.get('model_id')).toBe('scribe_v2');
    expect(f.get('timestamps_granularity')).toBe('word');
    expect(f.get('language_code')).toBe('vi');
    expect(f.get('file')).toBeInstanceOf(Blob);
    // the filler comes back as a word of its own
    expect(t.words.map((w) => w.text)).toEqual(['ừm', 'chào']);
  });
});
