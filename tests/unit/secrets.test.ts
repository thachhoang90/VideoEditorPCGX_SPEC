import { describe, expect, it } from 'vitest';
import { maskSecrets, useSettings } from '../../src/storage/settings';

describe('log masking', () => {
  it('masks configured keys and key-looking parameters', () => {
    useSettings.setState({ keys: { elevenlabs: 'sk_live_abcdef123456', gemini: 'AIzaSyD-very-secret' } });
    const msg = 'POST https://x/?key=AIzaSyD-very-secret failed; header xi-api-key: sk_live_abcdef123456; "x-goog-api-key":"zzz"';
    const out = maskSecrets(msg);
    expect(out).not.toContain('AIzaSyD-very-secret');
    expect(out).not.toContain('sk_live_abcdef123456');
    expect(out).not.toContain('zzz');
    expect(out).toContain('***');
  });
});
