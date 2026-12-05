// 2.4 E.3 — "AI học phong cách" v3 → bộ phong cách: colour clusters, roles,
// fonts, subtitle preset, density, sound effects, the kit, .style.json v1/v2/v3.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { LearnedKit, StyleFormula } from '../../src/core/styleMath';
import { parseStyleFormula } from '../../src/core/styleFormula';
import { parseLearnedStyle } from '../../src/core/styleApply';
import { newProject } from '../../src/core/project';
import {
  buildLearnedKit,
  clusterColors,
  colorDistance,
  densityFrom,
  FONT_TRAITS,
  kitFromFormula,
  kitOf,
  kitSchema,
  kitsFor,
  kitSummaryRows,
  LEARNED_KIT_ID,
  mockKitReading,
  nearestBuiltInKit,
  nearestFont,
  paletteFrames,
  parseKitReading,
  rolesFromClusters,
  sfxStats,
  subtitlePresetFrom,
  tallyFrames,
  type Swatch,
} from '../../src/graphics/styleKit';
import { kitById, STYLE_KITS } from '../../src/graphics/theme';
import { applyKit } from '../../src/graphics/kitApply';
import { libraryGroups } from '../../src/graphics/library';

/** A 64×36 picture made of colour areas (share of the pixels each), with a little noise. */
function swatch(areas: Array<[string, number]>, seed = 1): Swatch {
  const w = 64;
  const h = 36;
  const rgba = new Uint8Array(w * h * 4);
  let s = seed;
  const rnd = () => ((s = (s * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff - 0.5) * 6;
  let p = 0;
  for (const [hex, share] of areas) {
    const v = parseInt(hex.slice(1), 16);
    const n = Math.round(share * w * h);
    for (let i = 0; i < n && p < w * h; i++, p++) {
      rgba[p * 4] = Math.max(0, Math.min(255, ((v >> 16) & 255) + rnd()));
      rgba[p * 4 + 1] = Math.max(0, Math.min(255, ((v >> 8) & 255) + rnd()));
      rgba[p * 4 + 2] = Math.max(0, Math.min(255, (v & 255) + rnd()));
      rgba[p * 4 + 3] = 255;
    }
  }
  return { rgba, w, h };
}

// a talking-head reference in "Kem – Cam Serif" colours: room + person, then graphics
const ROOM = '#3A4048';
const PERSON = '#7A5A48';
const CREAM = '#F7EFE2';
const WHITE = '#FFFFFF';
const ORANGE = '#FF8A3D';
const MINT = '#7ED6B5';
const INK = '#2B2420';
const plain = (seed: number) => swatch([[ROOM, 0.7], [PERSON, 0.3]], seed);
const cardFrame = (seed: number) => swatch([[ROOM, 0.45], [PERSON, 0.2], [WHITE, 0.2], [ORANGE, 0.08], [MINT, 0.04], [INK, 0.03]], seed);
const fullFrame = (seed: number) => swatch([[CREAM, 0.7], [ORANGE, 0.1], [INK, 0.08], [WHITE, 0.12]], seed);
const kemFrames = (): Swatch[] => [plain(1), cardFrame(2), fullFrame(3), plain(4), cardFrame(5), cardFrame(6), plain(7), fullFrame(8), cardFrame(9), plain(10), cardFrame(11), fullFrame(12), plain(13), cardFrame(14), cardFrame(15), plain(16)];

function formula(over: Partial<StyleFormula> = {}): StyleFormula {
  return {
    app: 'video-editor-pcgx',
    kind: 'style-formula',
    version: 3,
    name: 'Mẫu kem',
    createdAt: '2026-12-05T00:00:00.000Z',
    source: { type: 'file', label: 'a.mp4', duration: 60, analysedSeconds: 60, width: 1080, height: 1920, fps: 30 },
    pacing: { shots: 12, avgShot: 5, medianShot: 4.4, minShot: 0.9, maxShot: 16, cutsPerMinute: 11.8, shortShare: 0.12, rhythm: 'thất thường' },
    hook: { seconds: 3, cuts: 0, motion: 'vừa', louderDb: 0, speechAtStart: true, faceAtStart: true, zoomInHook: false },
    subtitles: { found: true, position: 'dưới', posY: 0.72, sizePct: 0.05, color: '#FFFFFF', outline: false, fontStyle: 'chữ có chân', wordsPerLine: 4, linesPerCue: 2 },
    motion: { punchIns: 2, zoomIns: 2, zoomOuts: 0, smoothZooms: 0, shakes: 0, zoomsPerMinute: 2, shakesPerMinute: 0, zoomInterval: 25 },
    broll: { applicable: true, count: 0, share: 0, avgLength: 0, interval: null as unknown as number },
    music: { present: false, belowVoiceDb: null, relative: null, loudness: -80, description: '' },
    transitions: { checked: 10, counts: { cut: 6, dissolve: 0, fade: 0, flash: 0, blur: 4, zoom: 0, whip: 0 }, main: 'blur', share: 0.4, avgDur: 0.35 },
    tips: [],
    aiReader: 'provider giả lập',
    ...over,
  };
}

function kemKit(): LearnedKit {
  const frames = kemFrames();
  const reading = mockKitReading(frames);
  return buildLearnedKit({ clusters: clusterColors(paletteFrames(frames, reading.frames)), reading, reader: 'provider giả lập', look: formula().subtitles, frames: frames.length, sfx: { present: true, perMinute: 9 } });
}

describe('gom cụm màu', () => {
  it('tìm đúng các màu chính với tỉ lệ gần đúng, lần nào cũng như nhau', () => {
    const frames = [swatch([[CREAM, 0.5], [WHITE, 0.2], [ORANGE, 0.1], [MINT, 0.05], [INK, 0.15]])];
    const cl = clusterColors(frames);
    for (const [hex, share] of [[CREAM, 0.5], [WHITE, 0.2], [ORANGE, 0.1], [MINT, 0.05], [INK, 0.15]] as const) {
      const c = cl.find((x) => colorDistance(x.hex, hex) < 0.02);
      expect(c, hex).toBeDefined();
      expect(c!.share).toBeCloseTo(share, 1);
      expect(c!.presence).toBe(1);
    }
    expect(cl[0].share).toBeGreaterThanOrEqual(cl[1].share);
    expect(clusterColors(frames)).toEqual(cl);
    expect(clusterColors([])).toEqual([]);
  });

  it('màu chỉ có ở vài khung: độ phủ theo khung thấp', () => {
    const cl = clusterColors([plain(1), plain(2), plain(3), cardFrame(4)]);
    const orange = cl.find((c) => colorDistance(c.hex, ORANGE) < 0.03)!;
    expect(orange.presence).toBe(0.25);
    expect(cl.find((c) => colorDistance(c.hex, ROOM) < 0.03)!.presence).toBe(1);
  });

  it('khung có đồ họa (AI đánh dấu ≥ 2) mới dùng để gom màu', () => {
    const frames = [1, 2, 3, 4];
    expect(paletteFrames(frames, [{ i: 1, graphics: true }, { i: 3, graphics: true }, { i: 0, graphics: false }])).toEqual([2, 4]);
    expect(paletteFrames(frames, [{ i: 1, graphics: true }])).toEqual(frames);
    expect(paletteFrames(frames, undefined)).toEqual(frames);
  });
});

describe('vai trò màu', () => {
  it('bộ sáng: thẻ trắng, nền kem, nhấn cam + bạc hà, chữ trên thẻ nâu đậm (không cần AI)', () => {
    const { colors, scheme, snapped } = rolesFromClusters(clusterColors([fullFrame(1), cardFrame(2), fullFrame(3)]));
    expect(scheme).toBe('light');
    expect(colorDistance(colors.card, WHITE)).toBeLessThan(0.03);
    expect(colorDistance(colors.bg, CREAM)).toBeLessThan(0.03);
    expect(colorDistance(colors.accent, ORANGE)).toBeLessThan(0.03);
    expect(colorDistance(colors.accent2, MINT)).toBeLessThan(0.03);
    expect(colorDistance(colors.cardText, INK)).toBeLessThan(0.04);
    expect(colors.primary).toBe(colors.accent);
    expect(snapped).toEqual([]);
  });

  it('bộ tối: nền đen, thẻ xám đen, nhấn vàng, chữ trắng', () => {
    const cl = clusterColors([swatch([['#0C0C0E', 0.55], ['#26262C', 0.2], ['#F2E36B', 0.1], ['#FFFFFF', 0.15]])]);
    const { colors, scheme } = rolesFromClusters(cl);
    expect(scheme).toBe('dark');
    expect(colorDistance(colors.bg, '#0C0C0E')).toBeLessThan(0.03);
    expect(colorDistance(colors.card, '#26262C')).toBeLessThan(0.04);
    expect(colorDistance(colors.accent, '#F2E36B')).toBeLessThan(0.03);
    expect(colorDistance(colors.cardText, '#FFFFFF')).toBeLessThan(0.03);
    expect(colors.primary).toBe(colors.text);
    expect(nearestBuiltInKit(colors).id).toBe('den-vang');
  });

  it('màu AI gọi tên: gần cụm đo được thì lấy đúng mã đo, xa thì giữ màu AI', () => {
    const cl = clusterColors([fullFrame(1), cardFrame(2)]);
    const measuredOrange = cl.find((c) => colorDistance(c.hex, ORANGE) < 0.03)!.hex;
    const r = rolesFromClusters(cl, { accent: '#F59040', accent2: '#2040FF', bg: 'kem' });
    expect(r.colors.accent).toBe(measuredOrange);
    expect(r.colors.accent2).toBe('#2040FF');
    expect(r.snapped).toEqual(['accent']);
    expect(colorDistance(r.colors.bg, CREAM)).toBeLessThan(0.03); // invalid hint ignored
  });
});

describe('font, preset phụ đề, mật độ, tiếng hiệu ứng', () => {
  it('font gần nhất trong 25 font của app', () => {
    expect(nearestFont({ kind: 'serif', weight: 'bold', italic: true })).toEqual({ family: 'Playfair Display', weight: 700, italic: true });
    expect(nearestFont({ kind: 'sans', weight: 'black' })).toEqual({ family: 'Be Vietnam Pro', weight: 900, italic: false });
    expect(nearestFont({ kind: 'display', weight: 'black', condensed: true }).family).toBe('Anton');
    expect(nearestFont({ kind: 'sans', weight: 'bold', rounded: true }).family).toBe('Nunito');
    expect(nearestFont({ kind: 'hand', rounded: true }).family).toBe('Itim');
    expect(nearestFont({ kind: 'script' }).family).toBe('Dancing Script');
    expect(nearestFont({ kind: 'sans', weight: 'regular', italic: true }).italic).toBe(true);
    expect(nearestFont({ kind: 'display', italic: true }).family).toBe('Chakra Petch');
    // every font of the catalogue is known (and nothing else)
    const families = [...readFileSync('src/fonts/catalog.generated.ts', 'utf8').matchAll(/family: "([^"]+)"/g)].map((m) => m[1]).sort();
    expect(families).toHaveLength(25);
    expect(Object.keys(FONT_TRAITS).sort()).toEqual(families);
  });

  it('preset phụ đề: AI chọn trước, không thì suy từ kiểu phụ đề', () => {
    expect(subtitlePresetFrom({ found: true }, 'karaoke')).toBe('karaoke');
    expect(subtitlePresetFrom({ found: true }, 'la')).toBe('classic');
    expect(subtitlePresetFrom({ found: false })).toBe('classic');
    expect(subtitlePresetFrom({ found: true, fontStyle: 'chữ có chân, mảnh' })).toBe('serif');
    expect(subtitlePresetFrom({ found: true, fontStyle: 'chữ đậm không chân', emphasis: 'đổi màu vàng', emphasisColor: '#FFD400' })).toBe('highlight');
    expect(subtitlePresetFrom({ found: true, emphasis: 'ô màu chạy theo từng từ' })).toBe('follow');
    expect(subtitlePresetFrom({ found: true, animation: 'karaoke tô dần' })).toBe('karaoke');
  });

  it('mật độ từ tỉ lệ khung có đồ họa', () => {
    expect(densityFrom(10, 16)).toEqual({ perMinute: 13.4, level: 'high', withGraphics: 10, sampled: 16 });
    expect(densityFrom(2, 16).level).toBe('low');
    expect(densityFrom(4, 16)).toMatchObject({ perMinute: 5.4, level: 'mid' });
    expect(densityFrom(0, 0).perMinute).toBe(0);
  });

  it('tiếng hiệu ứng ngắn: bắt tiếng "pop", bỏ qua lời nói', () => {
    const rate = 50;
    const seconds = 60;
    const speech = new Float32Array(seconds * rate);
    for (let i = 0; i < speech.length; i++) speech[i] = -30 + 10 * Math.sin((2 * Math.PI * 4 * i) / rate) - (i % (rate * 3) > rate * 2.6 ? 25 : 0);
    expect(sfxStats(speech, rate, seconds)).toMatchObject({ present: false, count: 0 });
    const withPops = Float32Array.from(speech);
    for (let t = 2; t < seconds; t += 5) {
      const i = Math.round(t * rate);
      for (let j = 0; j < 12; j++) withPops[i + j] = Math.max(withPops[i + j], -6 - j * 4);
      for (let j = 1; j <= 3; j++) withPops[i - j] = Math.min(withPops[i - j], -45);
    }
    const r = sfxStats(withPops, rate, seconds);
    expect(r.count).toBe(12);
    expect(r.present).toBe(true);
    expect(r.perMinute).toBe(12);
    expect(sfxStats(new Float32Array(10), rate, 0.2).present).toBe(false);
  });

  it('đếm mẫu và bố cục trên các khung có đồ họa', () => {
    const t = tallyFrames(
      [
        { i: 0, graphics: false },
        { i: 1, graphics: true, templates: ['chip', 'chip', 'khong-co'], layout: 'blur' },
        { i: 2, graphics: true, templates: ['chip', 'so-lieu'], layout: 'split' },
        { i: 2, graphics: true, templates: ['the-tinh-nang'] },
        { i: 9, graphics: true, templates: ['chip'] },
        { i: 3, graphics: true },
      ],
      4,
    );
    expect(t.graphicFrames).toBe(3);
    expect(t.templates).toEqual([
      { id: 'chip', count: 2, share: 0.67 },
      { id: 'so-lieu', count: 1, share: 0.33 },
    ]);
    expect(t.layouts).toEqual({ none: 0.33, blur: 0.33, split: 0.33, fullscreen: 0, punch: 0 });
  });
});

describe('bộ phong cách học được', () => {
  it('video mẫu màu kem / cam → bộ gần "Kem – Cam Serif", đủ màu, font, mẫu, mật độ, tiếng', () => {
    const k = kemKit();
    expect(k.basedOn?.id).toBe('kem-cam-serif');
    expect(k.basedOn!.similarity).toBeGreaterThanOrEqual(0.8);
    const ref = kitById('kem-cam-serif')!.theme;
    for (const r of ['bg', 'card', 'accent', 'accent2', 'cardText'] as const) expect(colorDistance(k.colors[r], ref[r]), r).toBeLessThan(0.05);
    expect(k.fonts).toMatchObject({ title: 'Playfair Display', titleItalic: true, body: 'Be Vietnam Pro' });
    expect(k.subtitlePreset).toBe('serif');
    expect(k.templates[0].id).toBe('tieu-de-nhieu-kieu');
    expect(k.layouts.blur).toBeGreaterThan(0.5);
    expect(k.layouts.fullscreen).toBeGreaterThan(0.2);
    expect(k.density).toMatchObject({ withGraphics: 10, sampled: 16, level: 'high' });
    expect(k.radius).toBe(34);
    // the dark reference is not mistaken for the cream kit
    const dark = [0, 1, 2].map((i) => swatch([['#0C0C0E', 0.5], ['#17171A', 0.2], ['#F2E36B', 0.1], ['#FFFFFF', 0.2]], i));
    const dk = buildLearnedKit({ clusters: clusterColors(dark), reading: null, reader: null, look: { found: false }, frames: 3, sfx: { present: false, perMinute: 0 } });
    expect(dk.basedOn?.id).toBe('den-vang');
    expect(dk.density.withGraphics).toBe(0);
    expect(dk.fonts.title).toBe('Be Vietnam Pro');
  });

  it('thành StyleKit: theme, phụ đề, chuyển cảnh, mẫu ưu tiên, bộ tiếng; cùng công thức → cùng đối tượng', () => {
    const f = formula({ kit: kemKit() });
    const kit = kitFromFormula(f)!;
    expect(kit.id).toBe(LEARNED_KIT_ID);
    expect(kit.name).toBe('Học: Mẫu kem');
    expect(kit.theme).toMatchObject({ titleFont: 'Playfair Display', titleItalic: true, radius: 34, card: f.kit!.colors.card });
    expect(kit.subtitle).toMatchObject({ preset: 'serif', emphFont: 'Playfair Display', font: 'Be Vietnam Pro', color: '#FFFFFF' });
    expect(kit.transition).toEqual({ kind: 'blur', dur: 0.35 });
    expect(kit.preferred.slice(0, 4)).toEqual(['tieu-de-nhieu-kieu', 'the-trich-dan', 'nen-toan-man-hinh', 'nhan-dan']);
    expect(kit.preferred.length).toBe(8);
    expect(kit.sfxSet).toBeDefined();
    expect(kit.description).toMatch(/Thẻ sáng, màu nhấn .*tiêu đề Playfair Display nghiêng; hay dùng Tiêu đề/);
    expect(kitFromFormula(f)).toBe(kit);
    // straight cuts: no transition added; no sounds heard: no sound set
    const cuts = kitFromFormula(formula({ kit: { ...kemKit(), sfx: { present: false, perMinute: 0 } }, transitions: { checked: 8, counts: { cut: 8, dissolve: 0, fade: 0, flash: 0, blur: 0, zoom: 0, whip: 0 }, main: null, share: 0, avgDur: 0 } }))!;
    expect(cuts.transition.dur).toBe(0);
    expect(cuts.sfxSet).toBeUndefined();
    expect(cuts.autoSfx).toBeUndefined();
    expect(kit.autoSfx).toBe(true);
    expect(kitFromFormula(formula({ version: 2 }))).toBeNull();
    expect(kitSummaryRows(f.kit!).map((r) => r[0])).toEqual(['Bảng màu đồ họa', 'Font', 'Kiểu phụ đề (preset)', 'Đồ họa hay dùng', 'Mật độ đồ họa', 'Tiếng hiệu ứng']);
  });

  it('dự án dùng bộ học được: kitOf, danh sách bộ, áp bộ, thư viện gợi ý mẫu của bộ', () => {
    const f = formula({ kit: kemKit() });
    const doc = { ...newProject(), learnedStyle: { formula: f, auto: { zoom: false, transitions: false, shake: false, subtitles: false, broll: false, music: false } } };
    expect(kitsFor(doc)[0].id).toBe(LEARNED_KIT_ID);
    expect(kitsFor(newProject())).toBe(STYLE_KITS);
    const kit = kitOf(doc, LEARNED_KIT_ID)!;
    const applied = applyKit(doc, kit).doc;
    expect(applied.styleKit).toBe(LEARNED_KIT_ID);
    expect(applied.theme).toEqual(kit.theme);
    // the reference has sound effects: applying the kit turns the automatic sounds on
    expect(applied.audio?.autoSfx).toBe(true);
    expect(applyKit(doc, kitById('kem-cam-serif')!).doc.audio?.autoSfx).toBeUndefined();
    expect(kitOf(applied)).toBe(kit);
    expect(kitOf({ styleKit: LEARNED_KIT_ID })).toBeUndefined();
    expect(kitOf({ styleKit: 'den-vang' })?.id).toBe('den-vang');
    const g = libraryGroups('', kit);
    expect(g[0]).toMatchObject({ id: 'kit', name: 'Gợi ý cho bộ "Học: Mẫu kem"' });
    expect(g[0].entries[0].templateId).toBe('tieu-de-nhieu-kieu');
  });

  it('provider giả lập gán nhãn khung theo màu: kem phủ kín = toàn màn hình, thẻ trắng = nền mờ, cảnh thường = không', () => {
    const r = mockKitReading([fullFrame(1), cardFrame(2), plain(3)]);
    expect(r.frames).toEqual([
      { i: 0, graphics: true, templates: ['nen-toan-man-hinh', 'tieu-de-nhieu-kieu'], layout: 'fullscreen' },
      { i: 1, graphics: true, templates: ['nhan-dan', 'tieu-de-nhieu-kieu'], layout: 'blur' },
      { i: 2, graphics: false },
    ]);
  });

  it('câu trả lời AI phần "kit": kiểm tra từng trường', () => {
    const r = parseKitReading(
      {
        frames: [{ i: 0, graphics: true, templates: ['chip', 5], layout: 'blur' }, { i: 7, graphics: true }, { i: 1, graphics: 'x', layout: 'lạ' }],
        colors: { bg: '#f7efe2', accent: 'cam', text: '#FFF' },
        titleFont: { kind: 'serif', weight: 'bold', italic: true, note: '  serif  ' },
        bodyFont: { kind: 'comic' },
        subtitlePreset: 'serif',
        radius: 999,
      },
      4,
    )!;
    expect(r.frames).toEqual([{ i: 0, graphics: true, templates: ['chip'], layout: 'blur' }, { i: 1, graphics: false }]);
    expect(r.colors).toEqual({ bg: '#F7EFE2' });
    expect(r.titleFont).toEqual({ kind: 'serif', weight: 'bold', italic: true, note: 'serif' });
    expect(r.bodyFont).toBeUndefined();
    expect(r.radius).toBe(60);
    expect(parseKitReading(null, 3)).toBeNull();
    const s = kitSchema() as any;
    expect(s.properties.frames.items.properties.templates.items.enum).toHaveLength(33);
    expect(s.properties.frames.items.properties.layout.enum).toEqual(['none', 'blur', 'split', 'fullscreen', 'punch']);
  });
});

describe('.style.json v1 / v2 / v3', () => {
  it('đọc được cả ba phiên bản; v3 giữ bộ phong cách', () => {
    const v1 = { ...formula(), version: undefined, transitions: undefined, kit: undefined } as any;
    delete v1.version;
    const r1 = parseStyleFormula(JSON.parse(JSON.stringify(v1)));
    expect(r1.formula?.version).toBe(1);
    expect(r1.formula?.kit).toBeUndefined();
    const r2 = parseStyleFormula(JSON.parse(JSON.stringify(formula({ version: 2 }))));
    expect(r2.formula?.version).toBe(2);
    const v3 = formula({ kit: kemKit() });
    const r3 = parseStyleFormula(JSON.parse(JSON.stringify(v3)));
    expect(r3.formula?.version).toBe(3);
    expect(r3.formula?.kit).toEqual(v3.kit);
    expect(r3.note).toBeUndefined();
    // only numbers and labels: nothing that looks like a picture
    expect(JSON.stringify(v3)).not.toMatch(/base64|data:image|"frames"/);
    // a v2 file carrying a "kit" does not get one
    expect(parseStyleFormula({ ...formula({ version: 2 }), kit: v3.kit }).formula?.kit).toBeUndefined();
  });

  it('bộ phong cách hỏng thì bỏ qua (kèm ghi chú), giá trị lạ bị kẹp; file sai loại / bản mới hơn báo rõ', () => {
    const bad = parseStyleFormula({ ...formula(), kit: { ...kemKit(), colors: { ...kemKit().colors, bg: 'kem' } } });
    expect(bad.formula?.kit).toBeUndefined();
    expect(bad.note).toMatch(/bộ phong cách trong file bị hỏng/);
    const odd = parseStyleFormula({ ...formula(), kit: { ...kemKit(), radius: 500, subtitlePreset: 'lạ', density: { perMinute: 999, level: 'x' }, templates: [{ id: 'chip', count: 2, share: 7 }, { id: '<script>' }] } });
    expect(odd.formula?.kit).toMatchObject({ radius: 60, subtitlePreset: 'classic', density: { perMinute: 60, level: 'mid' }, templates: [{ id: 'chip', count: 2, share: 1 }] });
    expect(parseStyleFormula({ ...formula(), version: 4 }).error).toMatch(/bản app mới hơn/);
    expect(parseStyleFormula({ kind: 'graphics-plan', items: [] }).error).toMatch(/kế hoạch đồ họa/);
    expect(parseStyleFormula({ tracks: [] }).error).toMatch(/file dự án/);
    expect(parseStyleFormula({ kind: 'style-formula' }).error).toMatch(/không phải công thức/);
    expect(parseStyleFormula(null).error).toBeDefined();
  });

  it('phong cách lưu trong dự án giữ bộ phong cách khi mở lại', () => {
    const f = formula({ kit: kemKit() });
    const ls = parseLearnedStyle(JSON.parse(JSON.stringify({ formula: f, auto: { zoom: true } })));
    expect(ls?.formula.kit).toEqual(f.kit);
    expect(ls?.auto.zoom).toBe(true);
    expect(parseLearnedStyle({ formula: { kind: 'x' } })).toBeNull();
  });
});
