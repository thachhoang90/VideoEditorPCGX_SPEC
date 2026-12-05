// 2.4 E — graphics plan (".graphics.json"): reading, checking / clamping,
// applying (one document change), export → import round trip, faces.
import { describe, expect, it } from 'vitest';
import { newProject, parseProject, serializeProject } from '../../src/core/project';
import { addGraphicClip, items, setCues, withTrack } from '../../src/core/tracks';
import { makeClip } from '../../src/core/timeline';
import { addSfxClips, genSound, makeSfxClip } from '../../src/core/sfx';
import { SFX_SETS } from '../../src/audio/sfxSets';
import type { Clip, GraphicClip, ProjectDoc, SubjectSample, TranscriptWord } from '../../src/core/types';
import {
  applyPlan,
  DENSITY_RULES,
  emphasize,
  faceSafeY,
  facesOnTimeline,
  parseGraphicsPlan,
  planFileName,
  planFromDoc,
  shortText,
  validatePlan,
  type GraphicsPlan,
  type PlanContext,
} from '../../src/graphics/plan';

/** One word every 0.5 s: "w0" at 0..0.4, "w1" at 0.5..0.9, … */
const WORDS: TranscriptWord[] = Array.from({ length: 120 }, (_, i) => ({ text: `w${i}`, start: i * 0.5, end: i * 0.5 + 0.4 }));
const ctx = (over: Partial<PlanContext> = {}): PlanContext => ({ duration: 60, words: WORDS, density: 'high', ...over });
const plan = (items: GraphicsPlan['items'], extra: Partial<GraphicsPlan> = {}): GraphicsPlan => ({ items, ...extra });

describe('đọc kế hoạch đồ họa', () => {
  it('nhận câu trả lời của AI (không có "kind") và file .graphics.json', () => {
    const r = parseGraphicsPlan('{"items":[{"template":"chu","word":3,"params":{"text":"Xin chào","bad key":1,"size":"120"},"sfx":"pop","position":"top"}]}');
    expect(r.error).toBeUndefined();
    expect(r.plan!.items[0]).toEqual({ template: 'chu', word: 3, params: { text: 'Xin chào', size: '120' }, sfx: 'pop', position: 'top' });
    const f = parseGraphicsPlan({ app: 'video-editor-pcgx', kind: 'graphics-plan', version: 1, density: 'mid', timeline: { duration: 30 }, items: [], zooms: [{ word: 2, zoom: 1.3 }], emphasis: [{ word: 4 }, { foo: 1 }] });
    expect(f.plan).toMatchObject({ density: 'mid', timeline: { duration: 30 }, zooms: [{ word: 2, zoom: 1.3 }], emphasis: [{ word: 4 }] });
  });

  it('báo lỗi rõ ràng: không phải JSON, file phong cách, file dự án, bản mới hơn, thiếu items', () => {
    expect(parseGraphicsPlan('{oops').error).toMatch(/JSON/);
    expect(parseGraphicsPlan({ kind: 'style-formula' }).error).toMatch(/style\.json/);
    expect(parseGraphicsPlan({ app: 'video-editor-pcgx', tracks: [] }).error).toMatch(/timeline\.json/);
    expect(parseGraphicsPlan({ kind: 'graphics-plan', version: 9, items: [] }).error).toMatch(/mới hơn/);
    expect(parseGraphicsPlan({ kind: 'graphics-plan' }).error).toMatch(/items/);
    expect(parseGraphicsPlan([1, 2]).error).toBeTruthy();
  });

  it('tên file theo tên video', () => {
    expect(planFileName('Phỏng vấn: bác sĩ.mp4')).toBe('Phỏng vấn_ bác sĩ.graphics.json');
    expect(planFileName(undefined)).toBe('video.graphics.json');
  });
});

describe('kiểm tra và kẹp', () => {
  it('mẫu không có bị bỏ; kiểu (preset) không có thì dùng mặc định', () => {
    const v = validatePlan(plan([{ template: 'khong-co', start: 1 }, { template: 'chu', preset: 'xyz', start: 5, params: { text: 'A' } }]), ctx());
    expect(v.graphics.map((g) => g.clip.templateId)).toEqual(['chu']);
    expect(v.dropped).toBe(1);
    expect(v.problems.join('\n')).toMatch(/không có mẫu/);
    expect(v.problems.join('\n')).toMatch(/không có kiểu "xyz"/);
  });

  it('tham số: bỏ khóa lạ, kẹp số, chọn sai về mặc định, màu sai về mặc định', () => {
    const v = validatePlan(plan([{ template: 'chu', start: 2, params: { text: 'Hi', size: 9999, align: 'diagonal', color: 'red', nope: 1, weight: 900 } }]), ctx());
    const p = v.graphics[0].clip.params;
    expect(p.size).toBe(400);
    expect(p.align).toBe('center');
    expect(p.color).toBe('#ffffff');
    expect(p.weight).toBe(900); // a select option written as a number stays as written (presets do it)
    expect('nope' in p).toBe(false);
    expect(v.problems.join('\n')).toMatch(/bỏ 1 tham số/);
  });

  it('chữ ngắn: chữ ≤ 48 ký tự, chữ định dạng ≤ 90, danh sách ≤ 6 dòng', () => {
    expect(shortText('một hai ba bốn năm sáu bảy tám chín mười', 20)).toBe('một hai ba bốn năm…');
    const long = 'Đây là một câu rất dài mà đồ họa không thể đọc kịp trong một cái liếc mắt khi xem video ngắn trên điện thoại';
    const lines = Array.from({ length: 9 }, (_, i) => `Dòng ${i + 1}`).join('\n');
    const v = validatePlan(
      plan([
        { template: 'nhan-dan', start: 1, params: { text: long } },
        { template: 'chu', start: 10, params: { text: long } },
        { template: 'checklist', start: 20, params: { items: lines } },
      ]),
      ctx(),
    );
    const [a, b, c] = v.graphics.map((g) => g.clip.params);
    expect((a.text as string).length).toBeLessThanOrEqual(48);
    expect((a.text as string).endsWith('…')).toBe(true);
    expect((b.text as string).length).toBeLessThanOrEqual(90);
    expect((c.items as string).split('\n')).toHaveLength(6);
  });

  it('từ nhấn tô màu nhấn của bộ phong cách (một lần, đúng từ)', () => {
    expect(emphasize('Giữ ấm cho trẻ', ['ấm', 'TRẺ'])).toBe('Giữ [c=accent]ấm[/c] cho [c=accent]trẻ[/c]');
    expect(emphasize('Giữ [c=accent]ấm[/c]', ['ấm'])).toBe('Giữ [c=accent]ấm[/c]');
    expect(emphasize('ấmáp ấm', ['ấm'])).toBe('ấmáp [c=accent]ấm[/c]');
    const v = validatePlan(plan([{ template: 'chu', start: 1, params: { text: 'Ba điều cần nhớ' }, emphasis: ['điều'] }]), ctx());
    expect(v.graphics[0].clip.params.text).toBe('Ba [c=accent]điều[/c] cần nhớ');
  });

  it('thời điểm theo từ: vào ngay trước từ, ở tới hết từ cuối; từ ngoài danh sách bị bỏ', () => {
    const v = validatePlan(plan([{ template: 'chu', word: 10, wordEnd: 15, params: { text: 'A' } }, { template: 'chu', word: 500, params: { text: 'B' } }]), ctx());
    expect(v.graphics).toHaveLength(1);
    const c = v.graphics[0].clip;
    expect(c.start).toBeCloseTo(5 - 0.12, 3);
    expect(c.start + c.duration).toBeCloseTo(7.9 + 0.3, 3);
    expect(v.problems.join('\n')).toMatch(/từ số 500/);
  });

  it('thời lượng kẹp 0,8–8 s (bố cục ≤ 12 s); cắt cho vừa cuối timeline; quá cuối thì bỏ', () => {
    const v = validatePlan(
      plan([
        { template: 'chu', start: 1, duration: 30, params: { text: 'A' } },
        { template: 'chu', start: 10, duration: 0.1, params: { text: 'B' } },
        { template: 'chia-doi', start: 20, duration: 40 },
        { template: 'chu', start: 58, duration: 5, params: { text: 'C' } },
        { template: 'chu', start: 59.5, params: { text: 'D' } },
      ]),
      ctx(),
    );
    const d = Object.fromEntries(v.graphics.map((g) => [g.clip.start, g.clip.duration]));
    expect(d[1]).toBe(8);
    expect(d[10]).toBe(0.8);
    expect(d[20]).toBe(12);
    expect(d[58]).toBe(2);
    expect(d[59.5]).toBeUndefined();
  });

  it('mật độ "Ít": tối đa 3 đồ họa/phút, cách nhau ≥ 6 s, 1 lớp; ưu tiên cao giữ trước', () => {
    const its = Array.from({ length: 10 }, (_, i) => ({ template: 'chu', start: i * 4, duration: 3, params: { text: `T${i}` }, priority: i === 1 ? 3 : 2 }));
    const v = validatePlan(plan(its), ctx({ density: 'low' }));
    expect(v.graphics.length).toBeLessThanOrEqual(DENSITY_RULES.low.perMin);
    expect(v.graphics.some((g) => g.clip.params.text === 'T1')).toBe(true);
    const st = v.graphics.map((g) => g.clip.start).sort((a, b) => a - b);
    for (let i = 1; i < st.length; i++) expect(st[i] - st[i - 1]).toBeGreaterThanOrEqual(6);
    // any minute holds at most perMin graphics (a window around every graphic, not only the new one)
    const many = Array.from({ length: 40 }, (_, i) => ({ template: 'chu', start: i * 1.6, duration: 1, params: { text: `M${i}` }, priority: 1 + (i % 3) }));
    const h = validatePlan(plan(many), ctx({ density: 'high', duration: 65 })).graphics.map((g) => g.clip.start);
    for (const t of h) expect(h.filter((x) => Math.abs(x - t) < 30).length).toBeLessThanOrEqual(DENSITY_RULES.high.perMin);
    // "Dày" keeps more of the same plan
    expect(validatePlan(plan(its), ctx({ density: 'high' })).graphics.length).toBeGreaterThan(v.graphics.length);
  });

  it('giới hạn lớp: không quá 2 đồ họa cùng lúc (tính cả đồ họa giữ lại); bố cục không chồng nhau', () => {
    const keep: GraphicClip[] = [{ id: 'k', templateId: 'chu', start: 0, duration: 10, row: 0, params: {} }];
    const v = validatePlan(
      plan([
        { template: 'chip', start: 2, duration: 6 },
        { template: 'nhan-dan', start: 4, duration: 4 },
        { template: 'nen-toan-man-hinh', start: 20, duration: 6 },
        { template: 'chia-doi', start: 24, duration: 6 },
      ]),
      ctx({ keep }),
    );
    const ids = v.graphics.map((g) => g.clip.templateId);
    expect(ids).toContain('chip');
    expect(ids).not.toContain('nhan-dan');
    expect(ids).toContain('nen-toan-man-hinh');
    expect(ids).not.toContain('chia-doi');
  });

  it('phóng to theo từ: thành mẫu "Phóng to theo từ nhấn", không chồng nhau; từ nhấn → khoảng thời gian', () => {
    const v = validatePlan(plan([], { zooms: [{ word: 4, wordEnd: 8, zoom: 5 }, { word: 6 }, { start: 30, end: 33, mode: 'emph' }], emphasis: [{ word: 4 }, { word: 999 }, { start: 31 }] }), ctx());
    const z = v.graphics.filter((g) => g.clip.templateId === 'phong-to');
    expect(z).toHaveLength(2);
    expect(z[0].clip.params.zoom).toBe(2);
    expect(z[1].clip.params.mode).toBe('emph');
    expect(z.every((g) => g.sfx === 'none')).toBe(true);
    expect(v.emphasis).toEqual([
      [2, 2.4],
      [31, 31.3],
    ]);
  });

  it('kế hoạch file (không áp mật độ) giữ nguyên các đồ họa dày', () => {
    const its = Array.from({ length: 8 }, (_, i) => ({ template: 'chu', start: i, duration: 0.9, params: { text: `T${i}` } }));
    expect(validatePlan(plan(its), ctx({ density: null })).graphics).toHaveLength(8);
  });
});

describe('tránh mặt', () => {
  it('đồ họa giữa mặt dời lên hoặc xuống, không vào dải phụ đề; không che thì giữ', () => {
    expect(faceSafeY(20, 0.16, [0.6])).toBeNull();
    const up = faceSafeY(45, 0.16, [0.45]);
    expect(up).not.toBeNull();
    expect(Math.abs(up! / 100 - 0.45)).toBeGreaterThan(0.13 + 0.08);
    // the subtitles sit at the bottom: moving down would land on them → up
    const y = faceSafeY(55, 0.16, [0.5], [0.72, 0.86])!;
    expect(y / 100 + 0.08).toBeLessThanOrEqual(0.5 - 0.13 + 0.001);
  });

  it('kiểm tra kế hoạch dời "y" của thẻ khi có mặt, không đụng bố cục', () => {
    const faces = [{ t: 3, y: 0.5 }];
    const v = validatePlan(plan([{ template: 'nhan-dan', start: 2, duration: 3, position: 'middle' }, { template: 'chia-doi', start: 2, duration: 3 }]), ctx({ faces, density: null }));
    const label = v.graphics.find((g) => g.clip.templateId === 'nhan-dan')!;
    expect(label.clip.params.y).not.toBe(50);
    expect(v.graphics.find((g) => g.clip.templateId === 'chia-doi')!.clip.params.y).toBeUndefined();
  });

  it('mặt trong phân tích (giờ nguồn, khung nguồn) → giờ timeline, khung xuất', () => {
    const samples: SubjectSample[] = [
      { t: 5, x: 0.5, y: 0.3, kind: 'f', span: 0, motion: 0 },
      { t: 12, x: 0.5, y: 0.3, kind: 'p', span: 0, motion: 0 },
      { t: 20, x: 0.5, y: 0.4, kind: 'f', span: 0, motion: 0 },
    ];
    const clips: Clip[] = [makeClip(4, 8, { start: 0 }), makeClip(18, 22, { start: 4, speed: 2 })];
    const f = facesOnTimeline(samples, clips, { width: 1920, height: 1080 }, { w: 16, h: 9 });
    expect(f).toEqual([
      { t: 1, y: 0.3 },
      { t: 5, y: 0.4 },
    ]);
  });
});

function docWithSubs(): ProjectDoc {
  let d = newProject();
  d = setCues(d, [
    { start: 0, end: 2, text: 'w0 w1 w2 w3' },
    { start: 2, end: 4, text: 'w4 w5 w6 w7' },
  ]);
  return d;
}

describe('áp kế hoạch (một lần đổi tài liệu)', () => {
  it('thay đồ họa AI cũ và tiếng của chúng, giữ đồ họa tự thêm; thêm tiếng theo lựa chọn; nhấn từ trong phụ đề', () => {
    let d = docWithSubs();
    d = addGraphicClip(d, { id: 'mine', templateId: 'chip', start: 0, duration: 3, row: 0, params: {} });
    d = addGraphicClip(d, { id: 'old', templateId: 'chu', start: 10, duration: 3, row: 0, params: {}, auto: 'ai' });
    d = addSfxClips(d, [makeSfxClip(genSound('pop'), 10, { graphicId: 'old', at: 'in' }), makeSfxClip(genSound('ding'), 20)]);
    const v = validatePlan(
      plan(
        [
          { template: 'chu', start: 5, params: { text: 'A' }, sfx: 'none' },
          { template: 'tieu-de-lon', start: 12, sfx: 'whoosh' },
          { template: 'chip', start: 20 },
        ],
        { emphasis: [{ word: 5 }] },
      ),
      ctx({ markAi: true, keep: items(d, 'graphic').filter((c) => c.auto !== 'ai') }),
    );
    const r = applyPlan(d, v, { sfxSet: SFX_SETS[0], words: WORDS });
    const g = items(r.doc, 'graphic');
    expect(g.map((c) => c.id)).toContain('mine');
    expect(g.map((c) => c.id)).not.toContain('old');
    expect(g.filter((c) => c.auto === 'ai')).toHaveLength(3);
    expect(r.report).toMatchObject({ added: 3, removed: 1 });
    const sfx = items(r.doc, 'sfx');
    expect(sfx.some((s) => s.graphicId === 'old')).toBe(false);
    expect(sfx.some((s) => !s.graphicId)).toBe(true); // a sound added by hand stays
    const byG = (tpl: string) => sfx.filter((s) => s.graphicId === g.find((c) => c.templateId === tpl && c.auto === 'ai')?.id);
    expect(byG('chu')).toHaveLength(0);
    expect(byG('tieu-de-lon').some((s) => s.at === 'in' && 'gen' in s.sound && s.sound.gen === 'whoosh')).toBe(true);
    expect(byG('chip').length).toBeGreaterThan(0);
    expect(r.report.sounds).toBe(sfx.length - 1);
    // word 5 (2.5..2.9 s) is the 2nd word of the 2nd cue
    expect(items(r.doc, 'subtitle')[1].emph).toEqual([1]);
    expect(r.report.emphasized).toBe(1);
    // rows: two graphics at the same time never share a row
    const a = g.find((c) => c.id === 'mine')!;
    const b = g.find((c) => c.templateId === 'chu')!;
    if (b.start < a.start + a.duration) expect(b.row).not.toBe(a.row);
  });

  it('xuất → nhập: cùng đồ họa (mẫu, thời gian, hàng, tham số), cùng tiếng vào, cùng từ nhấn; lưu dự án giữ dấu "AI"', () => {
    let d = docWithSubs();
    d = withTrack(d, 'subtitle', (t) => ({ ...t, clips: t.clips.map((c, i) => (i === 0 ? { ...c, emph: [2] } : c)) }));
    d = addGraphicClip(d, { id: 'a', templateId: 'chu', start: 1, duration: 2.5, row: 0, params: { text: 'Xin [c=accent]chào[/c]', size: 120, y: 30 } });
    d = addGraphicClip(d, { id: 'b', templateId: 'so-lieu', start: 2, duration: 3.5, row: 1, params: { value: '90%' }, auto: 'ai' });
    d = addGraphicClip(d, { id: 'c', templateId: 'phong-to', start: 0, duration: 4, row: 2, params: { mode: 'emph' } });
    d = addSfxClips(d, [makeSfxClip(genSound('pop'), 1, { graphicId: 'a', at: 'in' }), makeSfxClip(genSound('ding'), 2, { graphicId: 'b', at: 'in' })]);
    const file = JSON.parse(JSON.stringify(planFromDoc(d, { duration: 60, name: 'x.mp4' })));
    expect(file).toMatchObject({ app: 'video-editor-pcgx', kind: 'graphics-plan', version: 1, timeline: { duration: 60, name: 'x.mp4' } });
    const read = parseGraphicsPlan(file);
    expect(read.error).toBeUndefined();
    const v = validatePlan(read.plan!, ctx({ density: null }));
    expect(v.dropped).toBe(0);
    const target = docWithSubs();
    const r = applyPlan(target, v, { sfxSet: SFX_SETS[0], words: null, replace: 'all' });
    const strip = (c: GraphicClip) => ({ templateId: c.templateId, start: c.start, duration: c.duration, row: c.row, params: c.params, auto: c.auto });
    expect(items(r.doc, 'graphic').map(strip)).toEqual(items(d, 'graphic').map(strip));
    const kinds = (doc: ProjectDoc) =>
      items(doc, 'sfx')
        .filter((s) => s.at === 'in')
        .map((s) => ('gen' in s.sound ? s.sound.gen : 'user'))
        .sort();
    expect(kinds(r.doc)).toEqual(['ding', 'pop']);
    expect(items(r.doc, 'subtitle')[0].emph).toEqual([2]);
    // the project file keeps the AI mark
    const back = parseProject(serializeProject({ ...r.doc, source: null } as never));
    expect(items(back, 'graphic').find((c) => c.templateId === 'so-lieu')!.auto).toBe('ai');
    expect(items(back, 'graphic').find((c) => c.templateId === 'chu')!.auto).toBeUndefined();
  });
});
