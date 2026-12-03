import { describe, expect, it } from 'vitest';
import { brollStats, estimateMotion, motionStats, musicStats, pacingStats, subtitleStyleFrom, summaryRows, type MotionSample, type StyleFormula } from '../../src/core/styleMath';
import { DEFAULT_SUBTITLE_STYLE } from '../../src/core/tracks';
import type { ReframeResult, SceneInfo } from '../../src/core/types';

/** Smooth test picture (blobs), optionally zoomed about the centre and shifted (px). */
function frame(w: number, h: number, zoom = 1, sx = 0, sy = 0): Uint8Array {
  const out = new Uint8Array(w * h);
  const cx = (w - 1) / 2;
  const cy = (h - 1) / 2;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const u = cx + (x - cx) / zoom - sx;
      const v = cy + (y - cy) / zoom - sy;
      out[y * w + x] = Math.round(127 + 60 * Math.sin(u / 5) + 60 * Math.cos(v / 4) * Math.sin((u + v) / 9));
    }
  return out;
}

const sc = (s: number, e: number): SceneInfo => ({ start: s, end: e, motion: 0, energy: 0 });

describe('AI học phong cách — measurements', () => {
  it('estimates zoom and shift between two frames', () => {
    const a = frame(128, 72);
    const z = estimateMotion(a, frame(128, 72, 1.04), 128, 72);
    expect(z.scale).toBeCloseTo(1.04, 2);
    const s = estimateMotion(a, frame(128, 72, 1, 2, 0), 128, 72);
    expect(s.scale).toBe(1);
    expect(s.dx).toBeCloseTo((2 / 128) * 100, 1);
    expect(estimateMotion(a, a, 128, 72)).toMatchObject({ scale: 1, dx: 0, dy: 0, err: 0 });
  });

  it('does not take a subject moving over a still background for a zoom', () => {
    const block = (x0: number) => {
      const f = new Uint8Array(128 * 72).fill(40);
      for (let y = 20; y < 52; y++) for (let x = x0; x < x0 + 20; x++) f[y * 128 + x] = 220;
      return f;
    };
    for (const x of [30, 50, 70]) expect(estimateMotion(block(x), block(x + 6), 128, 72).scale).toBe(1);
    // a flat frame says nothing
    expect(estimateMotion(new Uint8Array(128 * 72).fill(10), new Uint8Array(128 * 72).fill(12), 128, 72).scale).toBe(1);
  });

  it('classifies punch-in zooms, slow zooms and shake', () => {
    const s: MotionSample[] = [];
    let t = 0;
    const add = (scale: number, dx = 0) => s.push({ t: (t += 0.25), scale, dx, dy: 0, err: 3 });
    add(1.08); // punch-in
    for (let k = 0; k < 6; k++) add(1.01); // slow zoom
    for (let k = 0; k < 8; k++) add(1, k % 2 ? 1.5 : -1.5); // shake
    s.push({ t: (t += 0.25), scale: 1.1, dx: 0, dy: 0, err: 60 }); // a cut, not a zoom
    const m = motionStats(s, 60);
    expect(m.punchIns).toBe(1);
    expect(m.smoothZooms).toBe(1);
    expect(m.shakes).toBe(1);
    expect(m.zoomsPerMinute).toBe(2);
  });

  it('measures pacing', () => {
    const p = pacingStats([sc(0, 1), sc(1, 2.5), sc(2.5, 4), sc(4, 5), sc(5, 6.5), sc(6.5, 8)], 8);
    expect(p).toMatchObject({ shots: 6, avgShot: 1.3, minShot: 1, maxShot: 1.5, rhythm: 'đều', shortShare: 1 });
    expect(p.cutsPerMinute).toBeCloseTo(37.5, 1);
  });

  it('hears a music bed under the voice', () => {
    const rate = 50;
    const db = new Float32Array(60 * rate);
    for (let i = 0; i < db.length; i++) db[i] = Math.floor(i / 25) % 2 ? -32 : -14; // voice bursts over a -32 dB bed
    const m = musicStats(db, true, 60, rate);
    expect(m.present).toBe(true);
    expect(m.belowVoiceDb).toBeCloseTo(18, 0);
    const quiet = new Float32Array(60 * rate).map((_, i) => (Math.floor(i / 25) % 2 ? -80 : -14));
    expect(musicStats(quiet, true, 60, rate).present).toBe(false);
  });

  it('finds B-roll in a talking-head video', () => {
    const scenes = [sc(0, 10), sc(10, 12), sc(12, 22), sc(22, 25), sc(25, 30)];
    const samples = [];
    for (let t = 0; t < 30; t += 0.5) {
      const broll = (t >= 10 && t < 12) || (t >= 22 && t < 25);
      samples.push({ t, x: 0.5, y: 0.5, kind: broll ? ('m' as const) : ('f' as const), span: 0, motion: 0 });
    }
    const b = brollStats(scenes, { keyframes: [], wideIntervals: [], samples } as ReframeResult, 30);
    expect(b).toMatchObject({ applicable: true, count: 2, avgLength: 2.5, interval: 12 });
  });

  it('turns a learnt subtitle look into the project style and a Vietnamese table', () => {
    const st = subtitleStyleFrom({ found: true, position: 'giữa', sizePct: 0.06, color: '#FFE000', outline: true, box: false, wordsPerLine: 4 }, DEFAULT_SUBTITLE_STYLE);
    // without frame sizes the measured size is kept; 4 words per line → line length + wordsPerLine
    expect(st).toMatchObject({ posY: 0.5, size: 0.06, color: '#FFE000', wordsPerLine: 4, maxCharsPerLine: 22, outline: true });
    const f = {
      pacing: pacingStats([sc(0, 2), sc(2, 4)], 4),
      hook: { seconds: 3, cuts: 1, motion: 'vừa', louderDb: 0, speechAtStart: true, faceAtStart: true, zoomInHook: false },
      subtitles: { found: false },
      motion: motionStats([], 4),
      broll: { applicable: false, count: 0, share: 0, avgLength: 0, interval: null },
      music: { present: false, belowVoiceDb: null, relative: null, loudness: -20, description: 'Gần như không có nhạc nền.' },
      aiReader: null,
    } as unknown as StyleFormula;
    const rows = summaryRows(f);
    expect(rows.map((r) => r[0])).toEqual(['Độ dài mỗi cảnh', 'Nhịp cắt', 'Hook 3 giây đầu', 'Kiểu phụ đề', 'Zoom / rung', 'B-roll (cảnh xen)', 'Nhạc nền']);
    expect(rows[3][1]).toContain('cần key Gemini');
  });
});

// ---------------- 2.3.8 ----------------
import { classifyTransition, contrast, transitionStats } from '../../src/core/styleMath';

describe('AI học phong cách 2.3.8 — subtitle look fixes', () => {
  it('carries the text size over relative to the short side (landscape 720p → portrait 1080×1920)', () => {
    const st = subtitleStyleFrom({ found: true, position: 'dưới', posY: 0.8, sizePct: 0.08, color: '#000000', outline: false, box: true, wordsPerLine: 3, linesPerCue: 1 }, DEFAULT_SUBTITLE_STYLE, { w: 1280, h: 720 }, { w: 1080, h: 1920 });
    // 8 % of 720 px = 57.6 px on a 720 px short side → 8 % of 1080 px = 86 px = 4,5 % of 1920 px
    expect(st.size).toBeCloseTo(0.045, 3);
    expect(st.posY).toBeCloseTo(0.8);
    expect(st.wordsPerLine).toBe(3);
    expect(st.maxLines).toBe(1);
  });

  it('keeps a coloured box and never leaves dark text on a dark box', () => {
    const yellow = subtitleStyleFrom({ found: true, color: '#000000', box: true, boxColor: '#FFD400' }, DEFAULT_SUBTITLE_STYLE);
    expect(yellow.boxColor).toBe('#FFD400');
    expect(yellow.color).toBe('#000000');
    expect(yellow.boxOpacity).toBeGreaterThan(0.8);
    // 2.3.6 drew black text on the default dark box: now the text turns readable
    const noBoxColour = subtitleStyleFrom({ found: true, color: '#000000', box: true }, DEFAULT_SUBTITLE_STYLE);
    expect(contrast(noBoxColour.color, noBoxColour.boxColor!)).toBeGreaterThanOrEqual(3);
    // dark text straight on the video gets an outline
    const bare = subtitleStyleFrom({ found: true, color: '#101010', box: false, outline: false }, DEFAULT_SUBTITLE_STYLE);
    expect(bare.outline).toBe(true);
    expect(bare.outlineColor).toBe('#FFFFFF');
  });
});

describe('AI học phong cách 2.3.8 — transitions at the cuts', () => {
  const w = 64;
  const h = 36;
  const flat = (v: number) => new Uint8Array(w * h).fill(v);
  const pattern = (seed: number) => {
    const g = new Uint8Array(w * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) g[y * w + x] = 128 + Math.round(60 * Math.sin(x * (0.25 + seed * 0.12) + seed) * Math.cos(y * (0.6 - seed * 0.08)));
    return g;
  };
  const A = pattern(1);
  const B = pattern(4);
  const mix = (a: Uint8Array, b: Uint8Array, t: number) => a.map((v, i) => Math.round(v * (1 - t) + b[i] * t));
  const seq = (mid: Uint8Array[]) => [A, A, A, ...mid, B, B, B].map((g, i) => ({ t: i / 15, g }));

  it('tells a hard cut, a dissolve, a fade and a flash apart', () => {
    expect(classifyTransition(seq([]), w, h, 15)?.kind).toBe('cut');
    expect(classifyTransition(seq([0.2, 0.4, 0.6, 0.8].map((t) => mix(A, B, t))), w, h, 15)?.kind).toBe('dissolve');
    expect(classifyTransition(seq([mix(A, flat(0), 0.6), flat(5), mix(B, flat(0), 0.6)]), w, h, 15)?.kind).toBe('fade');
    expect(classifyTransition(seq([flat(250), flat(245)]), w, h, 15)?.kind).toBe('flash');
  });

  it('a blurred stretch is a blur transition', () => {
    const blur = (g: Uint8Array) => {
      const o = new Uint8Array(g.length);
      for (let y = 0; y < h; y++)
        for (let x = 0; x < w; x++) {
          let s = 0;
          let n = 0;
          for (let dy = -3; dy <= 3; dy++)
            for (let dx = -3; dx <= 3; dx++) {
              const yy = Math.min(h - 1, Math.max(0, y + dy));
              const xx = Math.min(w - 1, Math.max(0, x + dx));
              s += g[yy * w + xx];
              n++;
            }
          o[y * w + x] = Math.round(s / n);
        }
      return o;
    };
    expect(classifyTransition(seq([blur(A), blur(blur(A)), blur(blur(B)), blur(B)]), w, h, 15)?.kind).toBe('blur');
  });

  it('summarises the kinds', () => {
    const st = transitionStats([
      { t: 1, kind: 'cut', dur: 0 },
      { t: 2, kind: 'blur', dur: 0.3 },
      { t: 3, kind: 'blur', dur: 0.2 },
      { t: 4, kind: 'cut', dur: 0 },
    ]);
    expect(st.main).toBe('blur');
    expect(st.share).toBe(0.5);
    expect(st.avgDur).toBe(0.25);
  });
});
