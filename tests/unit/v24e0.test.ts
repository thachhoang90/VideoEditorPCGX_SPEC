// 2.4 E, việc 0: "Gốc" aspect (default), 4:3 / 16:9 presets, schema v9.
import { describe, expect, it } from 'vitest';
import { ASPECT_PRESETS, DEFAULT_ASPECT, frameRatio, SOURCE_ASPECT_ID } from '../../src/config/aspects';
import { newProject, parseProject, serializeProject, withShortAspect, withSourceAspect } from '../../src/core/project';
import { outputSize } from '../../src/core/exportSettings';
import { PROJECT_SCHEMA_VERSION, type ProjectDoc, type SourceInfo } from '../../src/core/types';

function src(width: number, height: number): SourceInfo {
  return { name: 'a.mp4', size: 1, duration: 10, hash1mb: 'x', width, height, fps: 30, videoCodec: 'avc1', audioCodec: 'mp4a', hasAudio: true };
}

describe('tỉ lệ Gốc', () => {
  it('thanh tỉ lệ: Gốc, 4:3, 3:4, 16:9, 9:16 (Tự do ở cuối giao diện)', () => {
    expect(ASPECT_PRESETS.map((p) => p.id)).toEqual(['4:3', '3:4', '16:9', '9:16']);
    expect(DEFAULT_ASPECT.preset).toBe(SOURCE_ASPECT_ID);
    expect(newProject().aspect.preset).toBe('source');
  });

  it('rút gọn tỉ lệ khung hình', () => {
    expect(frameRatio(1920, 1080)).toEqual({ w: 16, h: 9 });
    expect(frameRatio(1080, 1920)).toEqual({ w: 9, h: 16 });
    expect(frameRatio(1440, 1080)).toEqual({ w: 4, h: 3 });
    expect(frameRatio(1278, 720)).toEqual({ w: 71, h: 40 });
    expect(frameRatio(1279, 720)).toEqual({ w: 1279, h: 720 });
    expect(frameRatio(0, 0)).toEqual({ w: 1, h: 1 });
  });

  it('khung theo video đã nạp; tỉ lệ khác không đổi', () => {
    const d: ProjectDoc = { ...newProject(), source: src(1080, 1920) };
    expect(withSourceAspect(d).aspect).toEqual({ preset: 'source', w: 9, h: 16 });
    const fixed: ProjectDoc = { ...d, aspect: { preset: '4:3', w: 4, h: 3 } };
    expect(withSourceAspect(fixed)).toBe(fixed);
    // no video yet: placeholder 16:9
    expect(withSourceAspect(newProject()).aspect).toEqual({ preset: 'source', w: 16, h: 9 });
  });

  it('xuất ở tỉ lệ Gốc giữ nguyên cỡ video (không phóng to)', () => {
    const d = withSourceAspect({ ...newProject(), source: src(1920, 1080) });
    expect(outputSize(d.aspect, 'source', 1920, 1080)).toEqual({ width: 1920, height: 1080 });
    expect(outputSize(d.aspect, '1080', 1920, 1080)).toEqual({ width: 1920, height: 1080 });
    const v = withSourceAspect({ ...newProject(), source: src(1080, 1920) });
    expect(outputSize(v.aspect, '720', 1080, 1920)).toEqual({ width: 720, height: 1280 });
  });

  it('Chuyển Short trên video ngang ở tỉ lệ Gốc thì đổi sang 9:16; video dọc hoặc tỉ lệ đã chọn thì giữ', () => {
    const land = withSourceAspect({ ...newProject(), source: src(1920, 1080) });
    expect(withShortAspect(land).aspect).toEqual({ preset: '9:16', w: 9, h: 16 });
    const port = withSourceAspect({ ...newProject(), source: src(1080, 1920) });
    expect(withShortAspect(port)).toBe(port);
    const chosen: ProjectDoc = { ...land, aspect: { preset: '4:3', w: 4, h: 3 } };
    expect(withShortAspect(chosen)).toBe(chosen);
  });
});

describe('schema v9', () => {
  it('ghi version 9, đọc lại tỉ lệ Gốc theo video và trạng thái khóa làn', () => {
    let d: ProjectDoc = withSourceAspect({ ...newProject(), source: src(1440, 1080) });
    d = { ...d, tracks: d.tracks.map((t) => (t.kind === 'video' || t.kind === 'subtitle' ? { ...t, locked: true } : t)) };
    const f = parseProject(serializeProject(d));
    expect(PROJECT_SCHEMA_VERSION).toBe(9);
    expect(f.version).toBe(9);
    expect(f.aspect).toEqual({ preset: 'source', w: 4, h: 3 });
    expect(f.tracks.filter((t) => t.locked).map((t) => t.kind).sort()).toEqual(['subtitle', 'video']);
    expect(f.tracks.find((t) => t.kind === 'audio')!.locked).toBeUndefined();
  });

  it('file cũ (≤ v8) không có "aspect" vẫn mở ở 9:16 như trước; v9 không có thì theo video', () => {
    const old = JSON.stringify({ app: 'video-editor-pcgx', version: 8, name: 'cũ', source: null, tracks: [] });
    expect(parseProject(old).aspect).toEqual({ preset: '9:16', w: 9, h: 16 });
    const v9 = JSON.stringify({ app: 'video-editor-pcgx', version: 9, name: 'mới', source: src(1920, 1080), tracks: [] });
    expect(parseProject(v9).aspect).toEqual({ preset: 'source', w: 16, h: 9 });
    const kept = JSON.stringify({ app: 'video-editor-pcgx', version: 7, name: 'cũ', source: null, tracks: [], aspect: { preset: '3:4', w: 3, h: 4 } });
    expect(parseProject(kept).aspect).toEqual({ preset: '3:4', w: 3, h: 4 });
  });

  it('khóa chỉ nhận true', () => {
    const raw = JSON.stringify({ app: 'video-editor-pcgx', version: 9, name: 'x', source: null, tracks: [{ id: 'v1', kind: 'video', clips: [], locked: 'yes' }] });
    expect(parseProject(raw).tracks.find((t) => t.kind === 'video')!.locked).toBeUndefined();
  });
});

// ---- việc 0.4: learnt style in the AI tabs, no pacing ----
import { applyLearnedStyle, autoApplyOptions, makeLearnedStyle, parseLearnedStyle, STYLE_AUTO_KEYS } from '../../src/core/styleApply';
import type { StyleFormula } from '../../src/core/styleMath';
import { mainClips, makeClip, withMainClips } from '../../src/core/timeline';

function formula(): StyleFormula {
  return {
    app: 'video-editor-pcgx',
    kind: 'style-formula',
    version: 2,
    name: 'Mẫu',
    createdAt: 'x',
    source: { type: 'file', label: 'a.mp4', duration: 60, analysedSeconds: 60, width: 1280, height: 720, fps: 30 },
    pacing: { shots: 30, avgShot: 2, medianShot: 1.8, minShot: 0.6, maxShot: 5, cutsPerMinute: 30, shortShare: 0.5, rhythm: 'nhanh' },
    hook: { seconds: 3, cuts: 2, motion: 'mạnh', louderDb: 0, speechAtStart: true, faceAtStart: true, zoomInHook: true },
    subtitles: { found: true, position: 'dưới', posY: 0.8, sizePct: 0.08, color: '#000000', outline: false, box: true, boxColor: '#FFD400', wordsPerLine: 3, linesPerCue: 1 },
    motion: { punchIns: 20, zoomIns: 18, zoomOuts: 2, smoothZooms: 0, shakes: 4, zoomsPerMinute: 6, shakesPerMinute: 2, zoomInterval: 10 },
    broll: { applicable: true, count: 5, share: 0.02, avgLength: 2, interval: 15 },
    music: { present: true, belowVoiceDb: 14, relative: 0.2, loudness: -20, description: '' },
    transitions: { checked: 10, counts: { cut: 6, dissolve: 0, fade: 0, flash: 0, blur: 4, zoom: 0, whip: 0 }, main: 'blur', share: 0.4, avgDur: 0.3 },
    tips: [],
    aiReader: 'Gemini',
  } as StyleFormula;
}

describe('phong cách đã học trong tab AI (việc 0.4)', () => {
  const lib = { images: [], audios: [] };
  it('không có mục Nhịp cắt; mặc định tích những gì video mẫu dùng và dự án làm được', () => {
    const ls = makeLearnedStyle(formula(), lib);
    expect(Object.keys(ls.auto).sort()).toEqual([...STYLE_AUTO_KEYS].sort());
    expect(ls.auto).toEqual({ zoom: true, transitions: true, shake: true, subtitles: true, broll: false, music: false });
    const o = autoApplyOptions({ ...ls, auto: { ...ls.auto, broll: true } }, lib);
    expect(o.pacing).toBe(false);
    expect(o.broll).toBe(false); // ticked but no picture in the library
  });

  it('áp dụng không cắt thêm đoạn nào; không có phong cách hoặc không tích gì thì giữ nguyên', () => {
    const base = withMainClips({ ...newProject(), source: src(1920, 1080) }, [makeClip(0, 10), { ...makeClip(10, 30), start: 10 }]);
    expect(applyLearnedStyle(base, null)).toEqual({ doc: base, report: [], applied: false });
    const none = { ...base, learnedStyle: { formula: formula(), auto: { zoom: false, transitions: false, shake: false, subtitles: false, broll: false, music: false } } };
    expect(applyLearnedStyle(none, null).applied).toBe(false);
    const on = { ...base, learnedStyle: makeLearnedStyle(formula(), lib) };
    const r = applyLearnedStyle(on, null);
    expect(r.applied).toBe(true);
    expect(mainClips(r.doc).length).toBe(2);
    expect(mainClips(r.doc).some((c) => c.fx?.auto === 'style')).toBe(true);
    expect(r.report.join(' ')).not.toContain('Nhịp cắt');
  });

  it('đọc lại từ file dự án; dữ liệu hỏng thì bỏ qua', () => {
    const d: ProjectDoc = { ...newProject(), learnedStyle: { formula: formula(), auto: { zoom: true, transitions: false, shake: false, subtitles: true, broll: false, music: false } } };
    const f = parseProject(serializeProject(d));
    expect(f.learnedStyle?.formula.name).toBe('Mẫu');
    expect(f.learnedStyle?.auto).toEqual({ zoom: true, transitions: false, shake: false, subtitles: true, broll: false, music: false });
    expect(parseLearnedStyle({ formula: { kind: 'khac' }, auto: {} })).toBeNull();
    expect(parseLearnedStyle(null)).toBeNull();
    expect(parseLearnedStyle({ formula: formula(), auto: { zoom: 'yes' } })!.auto.zoom).toBe(false);
  });
});

// ---- việc 0.5: subtitles dragged / resized on the preview ----
import { subtitleLayout, subtitleMaxWidth, subtitlePosX, SUB_POS_MAX } from '../../src/core/overlays';
import { DEFAULT_SUBTITLE_STYLE } from '../../src/core/tracks';

describe('phụ đề kéo vị trí, đổi cỡ trên khung xem trước (việc 0.5)', () => {
  const fake = () => {
    let size = 40;
    const ctx = {
      measureText: (t: string) => ({ width: Array.from(t).length * size * 0.5 }),
      set font(v: string) {
        size = Number(/(\d+(?:\.\d+)?)px/.exec(v)?.[1] ?? 40);
      },
    };
    return ctx as unknown as CanvasRenderingContext2D;
  };
  it('mặc định ở giữa; kéo sang trái thì khối chữ đi theo và không tràn khung', () => {
    const st = { ...DEFAULT_SUBTITLE_STYLE };
    expect(subtitlePosX(st)).toBe(0.5);
    expect(subtitleMaxWidth(st, 1000)).toBeCloseTo(880, 5);
    const mid = subtitleLayout(fake(), 'xin chào các bạn', st, 1000, 1000);
    expect(mid.cx).toBe(500);
    const left = subtitleLayout(fake(), 'trẻ bị sốt cao kéo dài nên đưa đi khám ngay', { ...st, posX: 0.2, posY: 0.3 }, 1000, 1000);
    expect(left.cx).toBe(200);
    expect(left.cy).toBe(300);
    expect(left.box.x).toBeGreaterThanOrEqual(0);
    expect(left.box.x + left.box.w).toBeLessThanOrEqual(400 + 1);
    expect(subtitleMaxWidth({ ...st, posX: 0.2 }, 1000)).toBe(360);
    expect(subtitleMaxWidth({ ...st, posX: 0.02 }, 1000)).toBe(300); // clamped to 0,05 then ≥ 30 % of the width
  });
  it('cỡ chữ lớn hơn thì hộp lớn hơn', () => {
    const st = { ...DEFAULT_SUBTITLE_STYLE };
    const a = subtitleLayout(fake(), 'xin chào', st, 1000, 1000);
    const b = subtitleLayout(fake(), 'xin chào', { ...st, size: st.size * 1.5 }, 1000, 1000);
    expect(b.box.w).toBeGreaterThan(a.box.w * 1.4);
    expect(b.box.h).toBeGreaterThan(a.box.h * 1.4);
  });
  it('lưu và đọc lại vị trí ngang; giá trị lạ bị kẹp hoặc bỏ', () => {
    const withX = (x: unknown) =>
      JSON.stringify({ app: 'video-editor-pcgx', version: 9, name: 'x', source: null, tracks: [{ id: 'v1', kind: 'video', clips: [] }, { id: 's', kind: 'subtitle', clips: [], style: { ...DEFAULT_SUBTITLE_STYLE, posX: x } }] });
    const sub = (raw: string) => (parseProject(raw).tracks.find((t) => t.kind === 'subtitle') as any).style;
    expect(sub(withX(0.3)).posX).toBe(0.3);
    expect(sub(withX(4)).posX).toBe(SUB_POS_MAX);
    expect(sub(withX('trái')).posX).toBeUndefined();
  });
});
