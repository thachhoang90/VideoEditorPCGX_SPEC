// 2.4 D — bộ trộn khi xuất (media/audioMix.ts) đặt tiếng hiệu ứng đúng từng
// mẫu: kết quả = tổng sfxClipSamples (cùng hàm với xem trước), nhân đôi ra 2 kênh.
import { describe, expect, it } from 'vitest';
import { renderMix } from '../../src/media/audioMix';
import { sfxClipSamples } from '../../src/audio/sfxRender';
import { genSound, makeSfxClip } from '../../src/core/sfx';

describe('trộn tiếng hiệu ứng khi xuất', () => {
  it('đúng từng mẫu, qua ranh giới khối, đoạn bị cắt mép, làn tắt tiếng thì im', async () => {
    const R = 48000;
    const clips = [
      makeSfxClip(genSound('whoosh', { seed: 4, len: 0.8 }), 0.5, { volume: 1 }),
      makeSfxClip(genSound('pop', { seed: 1 }), 0.95, { volume: 1.2, offset: 0.02, duration: 0.1 }),
      makeSfxClip(genSound('type', { seed: 3, len: 1.2 }), 1.7, { volume: 0.8 }),
    ];
    const ref = new Float32Array(3 * R);
    for (const c of clips) {
      const x = sfxClipSamples(c, R)!;
      const s = Math.round(c.start * R);
      for (let i = 0; i < x.length && s + i < ref.length; i++) ref[s + i] += x[i];
    }
    const job = { main: null, clips: [], mainMuted: true, music: [], musicMuted: false, outRate: R, channels: 2, duration: 3, sfx: clips };
    const got: Float32Array[] = [new Float32Array(3 * R), new Float32Array(3 * R)];
    for await (const b of renderMix(job, 7000)) for (let c = 0; c < 2; c++) got[c].set(b.planes[c], Math.round(b.start * R));
    let maxErr = 0;
    for (let i = 0; i < ref.length; i++) maxErr = Math.max(maxErr, Math.abs(got[0][i] - ref[i]), Math.abs(got[1][i] - ref[i]));
    expect(maxErr).toBeLessThan(1e-7);
    let silent = 0;
    for await (const b of renderMix({ ...job, sfxMuted: true }, 7000)) for (const v of b.planes[0]) silent = Math.max(silent, Math.abs(v));
    expect(silent).toBe(0);
  });
});
