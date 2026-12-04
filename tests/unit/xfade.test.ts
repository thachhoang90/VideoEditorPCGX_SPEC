import { describe, expect, it } from 'vitest';
import { makeClip } from '../../src/core/timeline';
import { DEFAULT_XFADE_MS, EDGE_FADE, mainAudioPieces, pieceGain, windowCurve, xfadeSeconds } from '../../src/core/xfade';

const clip = (id: string, ss: number, se: number, start: number, extra = {}) => ({ ...makeClip(ss, se, { start, ...extra }), id });

describe('hòa âm ở điểm cắt (2.4 D)', () => {
  it('xfadeSeconds: mặc định 16 ms, kẹp 0..40', () => {
    expect(xfadeSeconds(undefined)).toBeCloseTo(DEFAULT_XFADE_MS / 1000);
    expect(xfadeSeconds(100)).toBeCloseTo(0.04);
    expect(xfadeSeconds(-3)).toBe(0);
  });

  it('cắt thật: A kéo dài thêm 16 ms từ nguồn, cùng một cửa sổ cân công suất sau điểm cắt; vị trí trên timeline không đổi', () => {
    const p = mainAudioPieces([clip('a', 2, 5, 0), clip('b', 10, 12, 3)], 60, 16);
    expect(p).toHaveLength(2);
    expect(p[0].start).toBe(0);
    expect(p[0].sourceStart).toBe(2);
    expect(p[0].sourceEnd).toBeCloseTo(5.016);
    expect(p[0].xOut).toEqual({ a: 3, b: expect.closeTo(3.016, 6), shape: 'pow' });
    expect(p[1].start).toBe(3); // B không dời: khẩu hình giữ nguyên
    expect(p[1].sourceStart).toBe(10);
    expect(p[1].xIn).toEqual(p[0].xOut);
  });

  it('cân công suất: gA² + gB² = 1 trong suốt cửa sổ', () => {
    const [a, b] = mainAudioPieces([clip('a', 2, 5, 0), clip('b', 10, 12, 3)], 60, 16);
    for (let i = 0; i <= 20; i++) {
      const t = 3 + (0.016 * i) / 20;
      const ga = pieceGain(a, 0, 3.016, t);
      const gb = pieceGain(b, 3, 5, t);
      expect(ga * ga + gb * gb).toBeCloseTo(1, 6);
    }
    expect(pieceGain(a, 0, 3.016, 2.99)).toBe(1);
    expect(pieceGain(b, 3, 5, 3.02)).toBe(1);
  });

  it('tốc độ khác 1: tay cầm tính theo thời gian timeline', () => {
    const p = mainAudioPieces([clip('a', 0, 4, 0, { speed: 2 }), clip('b', 10, 12, 2)], 60, 20);
    expect(p[0].sourceEnd).toBeCloseTo(4.04); // 20 ms timeline = 40 ms nguồn
    expect(p[0].xOut!.b).toBeCloseTo(2.02);
  });

  it('không có tay cầm (A hết nguồn) hoặc tắt (0 ms): quay về fade tuyến tính 5 ms', () => {
    const p = mainAudioPieces([clip('a', 2, 60, 0), clip('b', 10, 12, 58)], 60, 16);
    expect(p[0].xOut).toBeUndefined();
    expect(p[1].xIn).toBeUndefined();
    expect(pieceGain(p[1], 58, 60, 58 + EDGE_FADE / 2)).toBeCloseTo(0.5);
    const off = mainAudioPieces([clip('a', 2, 5, 0), clip('b', 10, 12, 3)], 60, 0);
    expect(off[0].sourceEnd).toBe(5);
    expect(off[0].xOut).toBeUndefined();
  });

  it('tay cầm bị giới hạn bởi phần nguồn còn lại và độ dài B', () => {
    const p = mainAudioPieces([clip('a', 2, 59.99, 0), clip('b', 10, 12, 57.99)], 60, 16);
    expect(p[0].sourceEnd).toBeCloseTo(60);
    expect(p[0].xOut!.b - p[0].xOut!.a).toBeCloseTo(0.01);
    const q = mainAudioPieces([clip('a', 2, 5, 0), clip('b', 10, 10.008, 3)], 60, 16);
    expect(q[0].xOut!.b - q[0].xOut!.a).toBeCloseTo(0.008);
  });

  it('tách clip (nguồn liền nhau): cùng âm lượng thì gộp thành một đoạn, không fade ở giữa', () => {
    const p = mainAudioPieces([clip('a', 2, 5, 0), clip('b', 5, 9, 3), clip('c', 9, 10, 7)], 60, 16);
    expect(p).toHaveLength(1);
    expect(p[0].ids).toEqual(['a', 'b', 'c']);
    expect(p[0].sourceEnd).toBe(10);
    expect(p[0].xOut).toBeUndefined();
  });

  it('tách clip khác âm lượng: dốc tuyến tính (cùng tín hiệu hai bên)', () => {
    const p = mainAudioPieces([clip('a', 2, 5, 0, { volume: 1 }), clip('b', 5, 9, 3, { volume: 0.5 })], 60, 16);
    expect(p).toHaveLength(2);
    expect(p[0].xOut!.shape).toBe('lin');
    // tổng biên độ = 1·(1−u) + 0,5·u: tuyến tính
    const t = 3.008;
    expect(1 * pieceGain(p[0], 0, 3.016, t) + 0.5 * pieceGain(p[1], 3, 7, t)).toBeCloseTo(0.75);
  });

  it('khoảng trống, ảnh, clip tắt tiếng, kéo lệch âm thanh: không hòa âm', () => {
    const gap = mainAudioPieces([clip('a', 2, 5, 0), clip('b', 10, 12, 3.5)], 60, 16);
    expect(gap[0].xOut).toBeUndefined();
    const img = mainAudioPieces([clip('a', 2, 5, 0), clip('i', 0, 2, 3, { kind: 'image' }), clip('b', 10, 12, 5)], 60, 16);
    expect(img.map((x) => x.ids[0])).toEqual(['a', 'b']);
    expect(img[0].xOut).toBeUndefined();
    const mute = mainAudioPieces([clip('a', 2, 5, 0), clip('b', 10, 12, 3, { volume: 0 })], 60, 16);
    expect(mute).toHaveLength(1);
    expect(mute[0].xOut).toBeUndefined();
    const shifted = mainAudioPieces([clip('a', 2, 5, 0), clip('b', 10, 12, 3, { audioOffset: 0.5 })], 60, 16);
    expect(shifted[1].start).toBe(3.5);
    expect(shifted[0].xOut).toBeUndefined();
  });

  it('windowCurve khớp pieceGain (đường cong cho GainNode ở xem trước)', () => {
    const [a, b] = mainAudioPieces([clip('a', 2, 5, 0), clip('b', 10, 12, 3)], 60, 16);
    const out = windowCurve(a.xOut!, 'out', 0.8, 5);
    const inn = windowCurve(b.xIn!, 'in', 0.8, 5);
    expect(out[0]).toBeCloseTo(0.8);
    expect(out[4]).toBeCloseTo(0);
    expect(inn[0]).toBeCloseTo(0);
    expect(inn[4]).toBeCloseTo(0.8);
    expect(out[2]).toBeCloseTo(0.8 * pieceGain(a, 0, 3.016, 3.008));
  });
});
