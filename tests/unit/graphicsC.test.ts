// 2.4 C — theme and style kits, shared parameter groups, the new runtime
// directives in the validator, CSS variables of the parameters, the library
// (groups, search without marks, thumbnails), applying a kit (one doc change),
// the canvas layouts (state at time t) and schema v7.
import { describe, expect, it } from 'vitest';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { COMMON_GROUPS, expandSchema } from '../../src/graphics/common';
import { FONT_CATALOG } from '../../src/fonts/catalog.generated';
import { DEFAULT_THEME, STYLE_KITS, contrast, cssFamily, hexA, kitById, mixHex, normalizeTheme, onBackgroundVars, themeVars } from '../../src/graphics/theme';
import { applyBackgroundContrast, makeGraphicClip, paramVars, resolveParams, TEMPLATE_PROBLEMS, templateById, TEMPLATES, validateTemplate, buildScene } from '../../src/graphics/model';
import { fold, libraryCount, libraryGroups, matches, GROUP_ORDER } from '../../src/graphics/library';
import { applyKit, kitReportText, themedOverrides } from '../../src/graphics/kitApply';
import { graphicLayoutSegs, layoutSegments } from '../../src/graphics/layout';
import { layoutAt, NO_LAYOUT, ramp } from '../../src/graphics/layoutState';
import { addGraphicClip, items, setCues, subtitleStyle } from '../../src/core/tracks';
import { makeClip, mainClips, withMainClips } from '../../src/core/timeline';
import { newProject, parseProject } from '../../src/core/project';
import { PROJECT_SCHEMA_VERSION, type GraphicClip, type ProjectDoc } from '../../src/core/types';

const tpl = (id: string) => {
  const t = templateById(id);
  if (!t) throw new Error(id);
  return t;
};

/** A project with two adjacent clips (one cut) and two graphics. */
function project(): ProjectDoc {
  let d = newProject('c');
  d = withMainClips(d, [makeClip(0, 4, { id: 'v1' }), makeClip(10, 14, { id: 'v2', start: 4 })]);
  const a: GraphicClip = { ...makeGraphicClip(tpl('the-tinh-nang'), 0.5), id: 'ga', params: { thAccent: '#ff0000', thCard: '', bgBlur: 12 } };
  const b: GraphicClip = { ...makeGraphicClip(tpl('chu'), 5, 'hop-vang'), id: 'gb' };
  d = addGraphicClip(d, a);
  d = addGraphicClip(d, b);
  return d;
}

describe('theme', () => {
  it('normalizes saved themes: wrong fields fall back, weights round to 100', () => {
    const t = normalizeTheme({ accent: '#abcdef', card: 'red', titleFont: '  Lora  ', titleWeight: 650, radius: 999, shadow: 0.5, titleItalic: 'yes' });
    expect(t.accent).toBe('#abcdef');
    expect(t.card).toBe(DEFAULT_THEME.card);
    expect(t.titleFont).toBe('Lora');
    expect(t.titleWeight).toBe(700);
    expect(t.radius).toBe(DEFAULT_THEME.radius);
    expect(t.shadow).toBe(0.5);
    expect(t.titleItalic).toBe(false);
    expect(normalizeTheme(null)).toEqual(DEFAULT_THEME);
  });
  it('CSS variables of a theme; colours with alpha; safe font lists', () => {
    const v = themeVars(kitById('kem-cam-serif')!.theme);
    expect(v['--th-accent']).toBe('#FF8A3D');
    expect(v['--th-title-style']).toBe('italic');
    expect(v['--th-title-font']).toBe('"Playfair Display", "Be Vietnam Pro", sans-serif');
    expect(v['--th-radius']).toBe('34px');
    expect(hexA('#ff0000', 0.5)).toBe('rgba(255,0,0,0.5)');
    expect(cssFamily('x";}body{color:red')).toBe('"xbodycolor:red", "Be Vietnam Pro", sans-serif');
  });
  it('built-in kits; their preferred templates and presets exist; colours read', () => {
    expect(STYLE_KITS.map((k) => k.id)).toEqual(['den-vang', 'kem-cam-serif', 'trang-xanh-y-te', 'hong-pastel', 'neon-tim', 'xanh-la-tuoi', 'do-tin-tuc']);
    for (const k of STYLE_KITS) {
      expect(['blur', 'dissolve', 'zoom', 'whip', 'fade', 'flash', 'morph']).toContain(k.transition.kind);
      // templates put dark text (#141414) on the accent, the card text on the card
      expect(contrast(k.theme.accent, '#141414'), `${k.id} accent`).toBeGreaterThanOrEqual(4.5);
      expect(contrast(k.theme.cardText, k.theme.card), `${k.id} card`).toBeGreaterThanOrEqual(7);
      expect(k.preferred.length).toBeGreaterThanOrEqual(6);
      const fams = new Set(FONT_CATALOG.map((f) => f.family));
      for (const f of [k.theme.titleFont, k.theme.bodyFont, k.subtitle.font, k.subtitle.emphFont]) if (f) expect(fams.has(f), `${k.id}: ${f}`).toBe(true);
      for (const ref of k.preferred) {
        const [id, preset] = ref.split(':');
        const t = templateById(id);
        expect(t, ref).toBeTruthy();
        if (preset) expect(t!.meta.presets?.some((p) => p.id === preset), ref).toBe(true);
      }
    }
  });
});

describe('shared parameter groups', () => {
  it('a template gets position, motion, theme, backdrop; its own keys win', () => {
    const s = expandSchema({ version: 1, use: ['position', 'backdrop'], params: [{ key: 'bgBlur', label: 'Mờ', type: 'number', default: 18 }] });
    expect(s.params.filter((p) => p.key === 'bgBlur')).toHaveLength(1);
    expect(s.params.find((p) => p.key === 'bgBlur')!.default).toBe(18);
    expect(s.params.map((p) => p.key)).toEqual(['bgBlur', ...COMMON_GROUPS.position.map((p) => p.key), 'bgDim']);
    expect(COMMON_GROUPS.theme.every((p) => p.theme && p.default === '')).toBe(true);
  });
});

describe('templates of 2.4 C', () => {
  it('34 templates, 55 library entries, all valid, with licence, group, tags and presets that only set known keys', () => {
    expect(TEMPLATE_PROBLEMS).toEqual([]);
    expect(TEMPLATES.length).toBeGreaterThanOrEqual(34);
    expect(libraryCount()).toBeGreaterThanOrEqual(55);
    for (const t of TEMPLATES) {
      expect(t.meta.license, t.id).toBeTruthy();
      expect(GROUP_ORDER, t.id).toContain(t.meta.group);
      if (t.id !== 'chu') expect(t.meta.tags?.length, t.id).toBeGreaterThan(0);
      for (const p of t.meta.presets ?? []) for (const k of Object.keys(p.params)) expect(t.schema.params.some((s) => s.key === k), `${t.id}:${p.id}.${k}`).toBe(true);
    }
  });
  it('every template and preset resolves its parameters and builds a scene item', () => {
    for (const t of TEMPLATES)
      for (const preset of [undefined, ...(t.meta.presets ?? [])]) {
        const c = makeGraphicClip(t, 0, preset?.id);
        const p = resolveParams(t, c.params, DEFAULT_THEME);
        for (const spec of t.schema.params) {
          expect(p[spec.key], `${t.id}.${spec.key}`).not.toBeUndefined();
          if (spec.theme) expect(p[spec.key], `${t.id}.${spec.key}`).not.toBe('');
        }
      }
  });
  it('the validator checks the new directives and theme links', () => {
    const base = tpl('chip');
    const bad = {
      ...base,
      html: '<div data-list="nope"><template>{{$1}}</template></div><i data-icon="@"></i><b data-count="items"></b><u data-color="$12"></u><p style="color: {{items}}"></p>',
      schema: { version: 1 as const, params: [...base.schema.params.filter((p) => p.key !== 'size'), { key: 'size', label: 'Cỡ', type: 'number' as const, default: 1, theme: 'accent' as const }] },
    };
    const e = validateTemplate(bad).join('\n');
    expect(e).toMatch(/data-list="nope"/);
    expect(e).toMatch(/"size": chỉ tham số màu \/ font mới theo bộ phong cách/);
    expect(e).toMatch(/data-count="items"/);
    expect(e).toMatch(/data-color="\$12"/);
    expect(e).toMatch(/\{\{items\}\}/);
    expect(validateTemplate(base)).toEqual([]);
  });
  it('parameters become CSS variables and attributes; theme-linked ones set the theme variable', () => {
    const t = tpl('the-tinh-nang');
    const p = resolveParams(t, { thAccent: '#123456', cols: '3' }, DEFAULT_THEME);
    const { vars, attrs } = paramVars(t, p);
    expect(vars['--p-thAccent']).toBe('#123456');
    expect(vars['--th-accent']).toBe('#123456');
    expect(attrs['data-p-cols']).toBe('3');
    expect(vars['--p-x']).toBe('50');
    // kit value when the parameter is empty
    const k = resolveParams(t, { thAccent: '' }, kitById('kem-cam-serif')!.theme);
    expect(k.thAccent).toBe('#FF8A3D');
  });
  it('a theme-linked value overrides the theme variable only when the user set it', () => {
    const t = tpl('the-tinh-nang');
    const theme = kitById('den-vang')!.theme;
    const follow = paramVars(t, resolveParams(t, {}, theme), {});
    expect(follow.vars['--th-accent']).toBeUndefined();
    const own = paramVars(t, resolveParams(t, { thAccent: '#00ff00' }, theme), { thAccent: '#00ff00' });
    expect(own.vars['--th-accent']).toBe('#00ff00');
  });
  it('text over a light full-screen background turns dark; pale accents darken; dark backgrounds change nothing', () => {
    const kem = kitById('kem-cam-serif')!.theme;
    const v = onBackgroundVars(kem, mixHex(kem.bg, kem.bg2, 0.5));
    expect(v['--th-text']).toBe(kem.cardText);
    expect(contrast(v['--th-accent2'], kem.bg)).toBeGreaterThanOrEqual(2.6);
    expect(onBackgroundVars(kitById('den-vang')!.theme, '#111114')).toEqual({});
    // scene items: a title over the cream background gets them, one after it does not, the user's colour wins
    const mk = (id: string, templateId: string, start: number, params: Record<string, string> = {}) => {
      const def = tpl(templateId);
      const p = resolveParams(def, params, kem);
      return { kind: 'tpl' as const, id, start, duration: 3, z: 100, templateId, params: p, ...paramVars(def, p, params) };
    };
    const list = [mk('bg', 'nen-toan-man-hinh', 0), mk('a', 'tieu-de-nhieu-kieu', 0.2), mk('b', 'tieu-de-lon', 5), mk('c', 'vong-phan-tram', 1, { thText: '#ffffff' })];
    applyBackgroundContrast(list, kem);
    expect(list[1].vars!['--th-text']).toBe(kem.cardText);
    expect(list[2].vars!['--th-text']).toBeUndefined();
    expect(list[3].vars!['--th-text']).toBe('#ffffff');
    expect(list[0].vars!['--th-text']).toBeUndefined();
  });
  it('the scene carries the project theme', () => {
    const d = { ...project(), theme: kitById('den-vang')!.theme };
    const s = buildScene(d, { outW: 1080, outH: 1920, timelineWords: null, subtitles: false });
    expect(s.theme?.card).toBe('#17171A');
    const ga = s.items.find((i) => i.id === 'ga');
    expect(ga && ga.kind === 'tpl' && ga.params.thAccent).toBe('#ff0000');
  });
});

describe('library', () => {
  it('folds Vietnamese marks and đ', () => {
    expect(fold('  Đồ HỌA   động ')).toBe('do hoa dong');
    expect(fold('Biểu đồ cột')).toBe('bieu do cot');
  });
  it('search with or without marks, every word must match', () => {
    const all = libraryGroups('').flatMap((g) => g.entries);
    expect(all).toHaveLength(libraryCount());
    const keys = (q: string) => libraryGroups(q).flatMap((g) => g.entries.map((e) => e.key));
    expect(keys('biểu đồ')).toContain('bieu-do-cot');
    expect(keys('bieu do')).toEqual(keys('biểu đồ'));
    expect(keys('phone')).toContain('dien-thoai');
    expect(keys('giá đếm')).toContain('gia-dem');
    expect(keys('zzz không có')).toEqual([]);
    const e = all.find((x) => x.key === 'chip')!;
    expect(matches(e, 'CHIP pill')).toBe(true);
  });
  it('groups in a fixed order; a kit puts its preferred entries first', () => {
    const g = libraryGroups('');
    expect(g.map((x) => x.name)).toEqual(GROUP_ORDER);
    const k = libraryGroups('', 'den-vang');
    expect(k[0].id).toBe('kit');
    expect(k[0].entries.map((e) => (e.presetId ? `${e.templateId}:${e.presetId}` : e.templateId))).toEqual(kitById('den-vang')!.preferred);
    const found = libraryGroups('biểu đồ', 'kem-cam-serif');
    expect(found[0].id).toBe('kit');
    expect(found[0].entries.map((e) => e.key)).toContain('bieu-do-cot');
    expect(found.flatMap((g) => g.entries).every((e) => matches(e, 'bieu do'))).toBe(true);
  });
  it('every entry has a thumbnail (scripts/gen-thumbs.mjs)', () => {
    for (const e of libraryGroups('').flatMap((g) => g.entries)) expect(existsSync(resolve('src/graphics/thumbs', `${e.key}.webp`)), e.key).toBe(true);
  });
});

describe('style kits applied to a project', () => {
  it('theme, subtitle style, kit transitions at cuts, theme-linked params back to the kit', () => {
    const d0 = setCues(project(), [{ start: 0, end: 2, text: 'xin chào' }]);
    expect(themedOverrides(items(d0, 'graphic').find((c) => c.id === 'ga')!)).toEqual(['thAccent']);
    const { doc, report } = applyKit(d0, kitById('den-vang')!);
    expect(doc.styleKit).toBe('den-vang');
    expect(doc.theme).toEqual(kitById('den-vang')!.theme);
    expect(subtitleStyle(doc)).toMatchObject({ preset: 'highlight', accent: '#F2E36B' });
    expect(mainClips(doc)[1].transitionIn).toEqual({ kind: 'blur', dur: 0.35, auto: 'kit' });
    expect(mainClips(doc)[0].transitionIn).toBeUndefined();
    const ga = items(doc, 'graphic').find((c) => c.id === 'ga')!;
    expect(ga.params.thAccent).toBeUndefined();
    expect(ga.params.bgBlur).toBe(12);
    expect(report).toEqual({ graphics: 1, params: 1, transitions: 1, subtitles: true });
    expect(kitReportText(kitById('den-vang')!, report)).toMatch(/Ctrl\+Z/);
    // the input is not changed
    expect(items(d0, 'graphic').find((c) => c.id === 'ga')!.params.thAccent).toBe('#ff0000');
  });
  it('switching kits replaces the kit transitions; manual and other automatic ones stay', () => {
    let d = project();
    const clips = mainClips(d);
    d = withMainClips(d, [clips[0], { ...clips[1], transitionIn: { kind: 'morph', dur: 0.2, auto: 'cut' } }]);
    expect(mainClips(applyKit(d, kitById('den-vang')!).doc)[1].transitionIn).toEqual({ kind: 'morph', dur: 0.2, auto: 'cut' });
    const a = applyKit(project(), kitById('den-vang')!).doc;
    const b = applyKit(a, kitById('kem-cam-serif')!).doc;
    expect(mainClips(b)[1].transitionIn).toEqual({ kind: 'blur', dur: 0.4, auto: 'kit' });
    // applying the same kit again changes nothing
    expect(applyKit(b, kitById('kem-cam-serif')!).doc).toEqual(b);
    // no kit: theme and kit transitions go away
    const n = applyKit(b, null).doc;
    expect(n.theme).toBeUndefined();
    expect(n.styleKit).toBeUndefined();
    expect(mainClips(n)[1].transitionIn).toBeUndefined();
  });
});

describe('canvas layouts', () => {
  it('ramps in and out, never past the segment', () => {
    expect(ramp(0.9, 1, 3, 0.3)).toBe(0);
    expect(ramp(1, 1, 3, 0.3)).toBe(0);
    expect(ramp(2, 1, 3, 0.3)).toBe(1);
    expect(ramp(3, 1, 3, 0.3)).toBe(0);
    expect(ramp(1.15, 1, 3, 0.3)).toBeCloseTo(0.5, 5);
    expect(ramp(1.1, 1, 1.2, 1)).toBeGreaterThan(0.99);
  });
  it('blur + darken while a card with bgBlur shows; nothing outside', () => {
    const segs = layoutSegments(project());
    expect(segs.map((s) => s.kind)).toEqual(['blur']);
    expect(layoutAt(segs, 0.2)).toBe(NO_LAYOUT);
    const mid = layoutAt(segs, 2);
    expect(mid.blur).toBe(12);
    expect(mid.dim).toBeCloseTo(0.45, 5);
    expect(layoutAt(segs, 10)).toBe(NO_LAYOUT);
  });
  it('split, full-screen background (theme colours) and punch-in on emphasised words', () => {
    const theme = kitById('kem-cam-serif')!.theme;
    const segs = graphicLayoutSegs(
      [
        { templateId: 'chia-doi', params: {}, start: 0, duration: 4, row: 0 },
        { templateId: 'nen-toan-man-hinh', params: { kind: 'grid' }, start: 5, duration: 3, row: 0 },
        { templateId: 'phong-to', params: {}, start: 9, duration: 4, row: 0 },
      ],
      theme,
      () => [[10, 10.4]],
    );
    expect(segs.map((s) => s.kind)).toEqual(['split', 'fullscreen', 'punch']);
    const sp = layoutAt(segs, 2).split!;
    expect(sp).toMatchObject({ p: 1, pos: 'bottom', from: theme.bg, to: theme.bg2 });
    expect(layoutAt(segs, 0.05).split!.p).toBeLessThan(1);
    const fu = layoutAt(segs, 6.5).full!;
    expect(fu).toMatchObject({ kind: 'grid', p: 1 });
    expect(fu.t).toBeCloseTo(1.5, 5);
    expect(layoutAt(segs, 9.5).zoom).toBe(1);
    expect(layoutAt(segs, 10.3).zoom).toBeGreaterThan(1.1);
    expect(layoutAt(segs, 12).zoom).toBe(1);
  });
  it('a hidden "Đồ họa" lane has no layouts', () => {
    const d = project();
    const hidden = { ...d, tracks: d.tracks.map((t) => (t.kind === 'graphic' ? { ...t, hidden: true } : t)) };
    expect(layoutSegments(hidden)).toEqual([]);
  });
});

describe('schema v7', () => {
  it('saves and reads the theme, the kit and kit transitions; bad values are dropped', () => {
    const d = applyKit(project(), kitById('kem-cam-serif')!).doc;
    expect(PROJECT_SCHEMA_VERSION).toBe(8);
    const f = parseProject(JSON.stringify({ ...d, app: 'video-editor-pcgx', savedAt: 'x' }));
    expect(f.theme).toEqual(kitById('kem-cam-serif')!.theme);
    expect(f.styleKit).toBe('kem-cam-serif');
    expect(f.tracks[0].kind === 'video' && f.tracks[0].clips[1].transitionIn).toEqual({ kind: 'blur', dur: 0.4, auto: 'kit' });
    const bad = parseProject(JSON.stringify({ ...d, theme: { accent: 'url(x)', card: 7 }, styleKit: '../x' }));
    expect(bad.theme).toEqual(DEFAULT_THEME);
    expect(bad.styleKit).toBeUndefined();
  });
  it('v6 files open with the stage B look (no theme, no kit)', () => {
    const v6 = { version: 6, name: 'cũ', tracks: [{ id: 'v1', kind: 'video', clips: [] }, { id: 'g', kind: 'graphic', clips: [{ id: 'a', templateId: 'chu', start: 0, duration: 2, params: { text: 'ok', hlColor: '#F2E36B' } }] }] };
    const f = parseProject(JSON.stringify(v6));
    expect(f.version).toBe(8);
    expect(f.theme).toBeUndefined();
    expect(f.styleKit).toBeUndefined();
    expect(items(f, 'graphic')[0].params.hlColor).toBe('#F2E36B');
    // the highlight colour of "Chữ" now follows the theme when empty: same yellow as stage B by default
    expect(resolveParams(tpl('chu'), { text: 'x' }).hlColor).toBe('#F2E36B');
  });
});
