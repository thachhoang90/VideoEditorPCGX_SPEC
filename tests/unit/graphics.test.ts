// 2.4 B — graphics: rich text markup, animation presets, template validator,
// parameters, scene building, the "Đồ họa" lane (rows, split, schema v6).
import { describe, expect, it } from 'vitest';
import { findNumbers, formatLike, graphemes, markupFamilies, parseRich, plainText, toWords } from '../../src/graphics/runtime/richtext';
import { evenWordTimes, inKeyframes, itemAnimations, outKeyframes, unitStarts } from '../../src/graphics/runtime/anims';
import {
  buildScene,
  coerceParam,
  cueWords,
  cueWordTimes,
  exitFillProblems,
  graphicLabel,
  graphicsRanges,
  makeGraphicClip,
  paramVisible,
  resolveParams,
  sceneFamilies,
  splitGraphicClip,
  stageHeight,
  TEMPLATE_PROBLEMS,
  templateById,
  TEMPLATES,
  toggleEmph,
  validateTemplate,
} from '../../src/graphics/model';
import { addGraphicClip, duplicateItems, items, moveRowItems, rowTrimBounds, setSubtitleStyle, setCues } from '../../src/core/tracks';
import { newProject, parseProject } from '../../src/core/project';
import { PROJECT_SCHEMA_VERSION, type GraphicClip } from '../../src/core/types';
import { groupSelection, moveSelectionInTime, deleteSelection } from '../../src/core/groups';

describe('rich text markup', () => {
  it('parses nested tags into styled runs', () => {
    const r = parseRich('tạo [b]giao [i]diện[/i][/b] [c=#ffcc00]editor[/c]');
    expect(r.map((x) => x.text)).toEqual(['tạo ', 'giao ', 'diện', ' ', 'editor']);
    expect(r[1].style).toEqual({ b: true });
    expect(r[2].style).toEqual({ b: true, i: true });
    expect(r[4].style).toEqual({ c: '#ffcc00' });
  });
  it('keeps invalid or stray tags as text', () => {
    expect(plainText('[c=url(x)]a[/c] [/b] [zz]b')).toBe('[c=url(x)]a[/c] [/b] [zz]b');
    expect(plainText('[s=9]x[/s]')).toBe('[s=9]x[/s]');
    expect(plainText('[hl]quá đẳng cấp[/hl]')).toBe('quá đẳng cấp');
  });
  it('reads font, size, weight, highlight and strike values', () => {
    const r = parseRich('[f=Playfair Display][s=1,75][w=700]không[/w][/s][/f] [hl=#F2E36B]x[/hl] [del]y[/del]');
    expect(r[0].style).toEqual({ f: 'Playfair Display', s: 1.75, w: 700 });
    expect(r.find((x) => x.text === 'x')!.style).toEqual({ hl: '#F2E36B' });
    expect(r.find((x) => x.text === 'y')!.style).toEqual({ del: true });
    expect(markupFamilies('[f=Lora]a[/f] [f=Anton]b[/f]')).toEqual(['Lora', 'Anton']);
  });
  it('splits words, keeps line breaks and pieces of mixed style', () => {
    const w = toWords(parseRich('tạo giao\n[b]khô[/b]ng tốn'));
    expect(w.map((x) => x.pieces.map((p) => p.text).join(''))).toEqual(['tạo', 'giao', 'không', 'tốn']);
    expect(w.map((x) => x.br)).toEqual([false, false, true, false]);
    expect(w[2].pieces).toHaveLength(2);
  });
  it('keeps Vietnamese letters whole when split in characters (NFD input too)', () => {
    expect(graphemes('Đẳng')).toHaveLength(4);
    expect(plainText('ẳ'.normalize('NFD'))).toBe('ẳ');
  });
  it('finds numbers for the count-up and formats them back', () => {
    const [a] = findNumbers('giá 1.250.000 đ');
    expect(a.value).toBe(1250000);
    expect(formatLike(a, 625000)).toBe('625.000');
    const [b] = findNumbers('tăng 2,5 lần');
    expect(b.value).toBe(2.5);
    expect(formatLike(b, 1)).toBe('1,0');
    expect(findNumbers('20 đô')[0].value).toBe(20);
    expect(findNumbers('100%')[0].raw).toBe('100');
  });
});

describe('animation presets', () => {
  it('exits fill forwards only, entrances both (spike lesson 4)', () => {
    const a = itemAnimations({ duration: 3, offset: 0, in: 'fade', inDur: 0.3, out: 'blur', outDur: 0.4, emph: 'pulse', emphAt: 1, emphDur: 0.5 });
    expect(a.in!.fill).toBe('both');
    expect(a.out!.fill).toBe('forwards');
    expect(a.out!.delay).toBeCloseTo(2.6);
    expect(a.emph!.delay).toBe(1);
  });
  it('a split second half keeps the timing of the whole (offset)', () => {
    const a = itemAnimations({ duration: 1.5, offset: 1.5, in: 'none', inDur: 0.3, out: 'fade', outDur: 0.3, emph: 'none', emphAt: 1, emphDur: 0.5 });
    expect(a.in).toBeNull();
    expect(a.out!.delay).toBeCloseTo(2.7);
  });
  it('every exit ends hidden or away', () => {
    for (const k of ['fade', 'blur', 'slideUp', 'slideDown', 'slideLeft', 'slideRight', 'pop', 'zoom'] as const) {
      const kf = outKeyframes(k)!;
      expect(kf[kf.length - 1].opacity).toBe(0);
      expect(inKeyframes(k)![0].opacity).toBe(0);
    }
  });
  it('unit starts are staggered and never later than the latest start', () => {
    expect(unitStarts(4, 0.2, 0.1, 10)).toEqual([0.2, 0.30000000000000004, 0.4, 0.5]);
    const s = unitStarts(50, 0, 0.1, 1);
    expect(s[49]).toBeCloseTo(1);
  });
  it('even word times cover the span by length', () => {
    const t = evenWordTimes([1, 3], 2);
    expect(t[0]).toEqual({ start: 0, end: 0.5 });
    expect(t[1].end).toBeCloseTo(2);
  });
});

describe('templates', () => {
  it('the bundled templates pass the validator', () => {
    expect(TEMPLATE_PROBLEMS).toEqual([]);
    const chu = templateById('chu')!;
    expect(chu.meta.name).toBe('Chữ');
    expect(chu.schema.params.length).toBeGreaterThan(30);
    for (const p of chu.meta.presets ?? []) for (const k of Object.keys(p.params)) expect(chu.schema.params.some((s) => s.key === k), `${p.id}.${k}`).toBe(true);
  });
  it('the validator rejects scripts, remote files, unknown keys and bad defaults', () => {
    const chu = templateById('chu')!;
    const bad = { ...chu, html: '<script>x()</script><img src="https://example.com/a.png"><div data-text="nope">{{missing}}</div>', schema: { version: 1 as const, params: [...chu.schema.params, { key: 'size', label: 'dup', type: 'number' as const, default: 9999, max: 400 }] } };
    const e = validateTemplate(bad).join('\n');
    expect(e).toMatch(/<script>/);
    expect(e).toMatch(/tải gì từ ngoài/);
    expect(e).toMatch(/\{\{missing\}\}/);
    expect(e).toMatch(/data-text="nope"/);
    expect(e).toMatch(/trùng/);
    expect(e).toMatch(/ngoài giới hạn/);
    expect(validateTemplate({ ...chu, meta: { ...chu.meta, id: 'khac' } }).join()).toMatch(/tên thư mục/);
  });
  it('catches an exit animation that fills both', () => {
    const css = '@keyframes ra { from { opacity: 1 } to { opacity: 0 } } .a { animation: ra 1s 2s both; } @keyframes vao { from { opacity: 0 } to { opacity: 1 } } .b { animation: vao 1s both; }';
    expect(exitFillProblems(css)).toHaveLength(1);
    expect(exitFillProblems(css.replace('2s both', '2s forwards'))).toHaveLength(0);
  });
  it('coerces parameters to their spec', () => {
    const chu = templateById('chu')!;
    const size = chu.schema.params.find((p) => p.key === 'size')!;
    expect(coerceParam(size, 9999)).toBe(400);
    expect(coerceParam(size, 'abc')).toBe(96);
    const weight = chu.schema.params.find((p) => p.key === 'weight')!;
    expect(coerceParam(weight, 900)).toBe('900');
    expect(coerceParam(weight, 950)).toBe('800');
    const p = resolveParams(chu, { size: 50, _offset: 1.2, junk: 1 });
    expect(p.size).toBe(50);
    expect(p._offset).toBe(1.2);
    expect('junk' in p).toBe(false);
    expect(p.text).toBe('Nhập chữ ở đây');
    const outlineColor = chu.schema.params.find((x) => x.key === 'outlineColor')!;
    expect(paramVisible(outlineColor, { outline: 0 })).toBe(false);
    expect(paramVisible(outlineColor, { outline: 2 })).toBe(true);
  });
});

function docWithGraphics(): ReturnType<typeof newProject> {
  let d = newProject('t');
  const chu = templateById('chu')!;
  const a: GraphicClip = { ...makeGraphicClip(chu, 1, 'hop-vang'), id: 'ga' };
  const b: GraphicClip = { ...makeGraphicClip(chu, 2), id: 'gb' };
  d = addGraphicClip(d, a);
  d = addGraphicClip(d, b);
  return d;
}

describe('"Đồ họa" lane', () => {
  it('overlapping graphics go to free rows; moves and trims respect rows', () => {
    let d = docWithGraphics();
    const g = items(d, 'graphic');
    expect(g.find((c) => c.id === 'ga')!.row).toBe(0);
    expect(g.find((c) => c.id === 'gb')!.row).toBe(1);
    d = moveRowItems(d, 'graphic', ['gb'], 3, -1);
    expect(items(d, 'graphic').find((c) => c.id === 'gb')).toMatchObject({ row: 0, start: 5 });
    expect(rowTrimBounds(d, 'graphic', 'ga')).toEqual({ min: 0, max: 5 });
    const dup = duplicateItems(d, 'graphic', ['ga']);
    expect(dup.newIds).toHaveLength(1);
    expect(items(dup.doc, 'graphic')).toHaveLength(3);
  });
  it('split: first half does not exit, second continues (offset) and does not enter again', () => {
    const c = { ...makeGraphicClip(templateById('chu')!, 1), id: 'x' };
    const [a, b] = splitGraphicClip(c, 2.5);
    expect(a).toMatchObject({ start: 1, duration: 1.5, params: { out: 'none' } });
    expect(b).toMatchObject({ start: 2.5, duration: 1.5, params: { in: 'none', _offset: 1.5 } });
    expect(splitGraphicClip(c, 1.01)).toEqual([c]);
  });
  it('groups and the selection move graphics with other lanes', () => {
    const d = docWithGraphics();
    const g = groupSelection(d, { graphic: ['ga', 'gb'] });
    expect(g.groupId).toBeTruthy();
    const moved = moveSelectionInTime(g.doc, { graphic: ['ga', 'gb'] }, 2);
    expect(items(moved, 'graphic').map((c) => c.start).sort()).toEqual([3, 4]);
    expect(items(deleteSelection(moved, { graphic: ['ga'] }), 'graphic')).toHaveLength(1);
  });
  it('label shows the text without markup', () => {
    const c = makeGraphicClip(templateById('chu')!, 0, 'hop-vang');
    expect(graphicLabel(c)).toBe('quá đẳng cấp');
    expect(graphicLabel({ ...c, templateId: 'khong-co' })).toMatch(/Mẫu thiếu/);
  });
});

describe('schema v6', () => {
  it('saves and reads graphics, emphasis, presets and fonts', () => {
    let d = docWithGraphics();
    d = setCues(d, [{ start: 0, end: 2, text: 'không tốn token', emph: [1, 2] }]);
    d = setSubtitleStyle(d, { preset: 'serif', accent: '#ffcc00', emphFont: 'Playfair Display' });
    d = { ...d, fonts: [{ family: 'Font Riêng', hash: 'a'.repeat(64), name: 'rieng.ttf' }] };
    const f = parseProject(JSON.stringify({ ...d, app: 'video-editor-pcgx', savedAt: 'x' }));
    expect(f.version).toBe(PROJECT_SCHEMA_VERSION);
    expect(PROJECT_SCHEMA_VERSION).toBe(8); // 2.4 D: sound (sfx lane, ducking)
    expect(items(f, 'graphic').map((c) => c.id).sort()).toEqual(['ga', 'gb']);
    expect(items(f, 'graphic').find((c) => c.id === 'ga')!.params.text).toBe('[hl]quá đẳng cấp[/hl]');
    expect(items(f, 'subtitle')[0].emph).toEqual([1, 2]);
    const st = f.tracks.find((t) => t.kind === 'subtitle')!;
    expect(st.kind === 'subtitle' && st.style.preset).toBe('serif');
    expect(f.fonts).toEqual([{ family: 'Font Riêng', hash: 'a'.repeat(64), name: 'rieng.ttf' }]);
  });
  it('v5 files open with an empty graphics lane and the classic preset; bad values are dropped', () => {
    const v5 = { version: 5, name: 'cũ', tracks: [{ id: 'v1', kind: 'video', clips: [] }, { id: 's1', kind: 'subtitle', clips: [{ id: 'c', start: 0, end: 1, text: 'a', emph: ['x', -1, 2] }], style: { preset: 'bogus', accent: 'red;x' } }, { id: 'g', kind: 'graphic', clips: [{ templateId: '../x', start: 0 }, { templateId: 'chu', start: 0, duration: 2, params: { text: 'ok', 'bad key': 1, n: Infinity } }] }] };
    const f = parseProject(JSON.stringify(v5));
    expect(f.tracks.map((t) => t.kind)).toEqual(['video', 'audio', 'music', 'sfx', 'overlay', 'image', 'graphic', 'subtitle']);
    const g = items(f, 'graphic');
    expect(g).toHaveLength(1);
    expect(g[0].params).toEqual({ text: 'ok' });
    expect(items(f, 'subtitle')[0].emph).toEqual([2]);
    const st = f.tracks.find((t) => t.kind === 'subtitle')!;
    expect(st.kind === 'subtitle' && st.style.preset).toBeUndefined();
    expect(st.kind === 'subtitle' && st.style.accent).toBeUndefined();
  });
});

describe('scene for the runtime', () => {
  it('graphics in draw order with resolved params; fonts named in markup', () => {
    let d = docWithGraphics();
    d = { ...d, tracks: d.tracks.map((t) => (t.kind === 'graphic' ? { ...t, clips: t.clips.map((c) => (c.id === 'gb' ? { ...c, params: { text: '[f=Lora]a[/f]', font: 'Anton' } } : c)) } : t)) };
    const s = buildScene(d, { outW: 1080, outH: 1920 });
    expect(s.width).toBe(1080);
    expect(s.height).toBe(1920);
    expect(s.templates.map((t) => t.id)).toEqual(['chu']);
    expect(s.items.map((i) => i.id)).toEqual(['ga', 'gb']);
    const gb = s.items[1];
    expect(gb.kind === 'tpl' && gb.params.size).toBe(96);
    expect(gb.z).toBeGreaterThan(s.items[0].z);
    expect(sceneFamilies(s).sort()).toEqual(['Anton', 'Be Vietnam Pro', 'Lora']);
    expect(graphicsRanges(s)).toEqual([[1, 5]]);
    expect(stageHeight(1920, 1080)).toBe(608);
  });
  it('hidden lane: no graphics; classic subtitles: no runtime items', () => {
    let d = docWithGraphics();
    d = setCues(d, [{ start: 0, end: 2, text: 'xin chào' }]);
    expect(buildScene(d, { outW: 1080, outH: 1920 }).items.filter((i) => i.kind === 'sub')).toHaveLength(0);
    d = { ...d, tracks: d.tracks.map((t) => (t.kind === 'graphic' ? { ...t, hidden: true } : t)) };
    expect(buildScene(d, { outW: 1080, outH: 1920 }).items).toHaveLength(0);
  });
  it('subtitle presets: words, emphasis and timings from the transcript', () => {
    let d = newProject('s');
    d = setCues(d, [{ start: 10, end: 12, text: 'tạo giao diện editor\nkhông tốn token', emph: [4, 5, 6] }]);
    d = setSubtitleStyle(d, { preset: 'serif' });
    const words = ['tạo', 'giao', 'diện', 'editor', 'không', 'tốn', 'token'].map((t, i) => ({ text: t, start: 10 + i * 0.25, end: 10 + i * 0.25 + 0.2 }));
    const s = buildScene(d, { outW: 1080, outH: 1920, timelineWords: words });
    const sub = s.items[0];
    expect(sub.kind).toBe('sub');
    if (sub.kind !== 'sub') return;
    expect(sub.preset).toBe('serif');
    expect(sub.words.map((w) => w.emph)).toEqual([false, false, false, false, true, true, true]);
    expect(sub.words[4].br).toBe(true);
    expect(sub.words[1].start).toBeCloseTo(0.25);
    expect(sub.style.emphFont).toBe('Playfair Display');
    expect(sub.style.size).toBeCloseTo(0.05 * 1920);
    expect(sceneFamilies(s)).toContain('Playfair Display');
  });
  it('word times are spread over the cue when the transcript does not match', () => {
    const t = cueWordTimes({ start: 0, end: 2, text: 'một hai ba' }, [{ text: 'khác', start: 0, end: 1 }]);
    expect(t).toHaveLength(3);
    expect(t[0].start).toBe(0);
    expect(t[2].end).toBeCloseTo(1.7);
    expect(cueWords('a  b\nc')).toEqual([{ text: 'a', br: false }, { text: 'b', br: false }, { text: 'c', br: true }]);
  });
  it('toggling a word emphasis', () => {
    const c = { id: 'c', start: 0, end: 1, text: 'a b c' };
    const a = toggleEmph(c, 1);
    expect(a.emph).toEqual([1]);
    expect(toggleEmph(a, 1).emph).toBeUndefined();
  });
  it('every bundled template is listed once', () => {
    expect(new Set(TEMPLATES.map((t) => t.id)).size).toBe(TEMPLATES.length);
  });
});
