// 2.4 D — tiếng tự gắn cho đồ họa (gợi ý của mẫu, bộ tiếng, thời điểm theo
// hiệu ứng vào) và mẫu âm của một đoạn tiếng (dùng chung xem trước / xuất).
import { describe, expect, it } from 'vitest';
import { attachSounds, hitTime, projectSfxSet, SFX_SETS, sfxSetById, soundsForGraphic, templateSfx } from '../../src/audio/sfxSets';
import { resampleLinear, sfxClipSamples, SFX_TRIM_FADE } from '../../src/audio/sfxRender';
import { synthSfx } from '../../src/audio/sfxSynth';
import { genSound, makeSfxClip, trimSfx, isSfxKind } from '../../src/core/sfx';
import { addGraphicClip, items } from '../../src/core/tracks';
import { newProject } from '../../src/core/project';
import { TEMPLATES, templateById, validateTemplate } from '../../src/graphics/model';
import { STYLE_KITS } from '../../src/graphics/theme';
import type { GraphicClip, ProjectDoc } from '../../src/core/types';

const g = (id: string, templateId: string, start: number, duration = 3, params: GraphicClip['params'] = {}): GraphicClip => ({ id, templateId, start, duration, row: 0, params });

describe('gợi ý tiếng của mẫu đồ họa', () => {
  it('cả 34 mẫu đều gợi ý một tiếng vào hợp lệ; meta.json qua bộ kiểm tra', () => {
    const all = TEMPLATES;
    expect(all.length).toBe(34);
    for (const def of all) {
      const s = templateSfx(def.meta.sfx);
      expect(isSfxKind(s.in), def.id).toBe(true);
      if (s.out) expect(isSfxKind(s.out)).toBe(true);
      expect(validateTemplate(def)).toEqual([]);
    }
  });

  it('đọc được cả dạng chuỗi (giai đoạn C) và dạng { in, out }; giá trị lạ bị bỏ', () => {
    expect(templateSfx('pop')).toEqual({ in: 'pop' });
    expect(templateSfx({ in: 'whoosh', out: 'swoosh-down' })).toEqual({ in: 'whoosh', out: 'swoosh-down' });
    expect(templateSfx({ in: 'boom' })).toEqual({ in: undefined, out: undefined });
    expect(templateSfx(42)).toEqual({});
    const bad = { ...templateById('chip')!, meta: { ...templateById('chip')!.meta, sfx: 'boom' as never } };
    expect(validateTemplate(bad).join(' ')).toMatch(/"sfx"/);
  });

  it('mọi bộ phong cách có bộ tiếng thì bộ tiếng đó tồn tại; Đen–Vàng = pop + whoosh, Đỏ tin tức = whoosh mạnh + ding', () => {
    for (const k of STYLE_KITS) if (k.sfxSet) expect(sfxSetById(k.sfxSet), k.id).toBeTruthy();
    expect(STYLE_KITS.find((k) => k.id === 'den-vang')!.sfxSet).toBe('pop-whoosh');
    expect(STYLE_KITS.find((k) => k.id === 'do-tin-tuc')!.sfxSet).toBe('tin-tuc');
    const news = sfxSetById('tin-tuc')!;
    expect(news.map.whoosh!.bright!).toBeGreaterThan(0.7);
    expect(news.map.pop!.gen).toBe('ding');
  });
});

describe('đặt tiếng theo hiệu ứng vào / ra', () => {
  const chuan = SFX_SETS[0];

  it('tiếng vào: điểm "chạm" rơi vào 60 % thời gian vào; whoosh bắt đầu trước đồ họa', () => {
    const def = templateById('chu')!; // whoosh
    const clip = g('g1', 'chu', 5, 3, { inDur: 0.3 });
    const [s] = soundsForGraphic(clip, def, chuan);
    expect(s.graphicId).toBe('g1');
    expect(s.at).toBe('in');
    expect('gen' in s.sound && s.sound.gen).toBe('whoosh');
    const hit = s.start + hitTime('whoosh', s.duration);
    expect(hit).toBeCloseTo(5 + 0.6 * 0.3, 6);
    expect(s.start).toBeLessThan(5);
    // pop: hits at once → starts with the entrance
    const [p] = soundsForGraphic(g('g2', 'chip', 2, 3, { in: 'pop', inDur: 0.3 }), templateById('chip')!, chuan);
    expect(p.start).toBeCloseTo(2 + 0.18, 6);
    // no entrance animation of the whole graphic (chip: each chip pops by itself, from the start) → hit at the start
    const [n] = soundsForGraphic(g('g3', 'chip', 2, 3), templateById('chip')!, chuan);
    expect(n.start).toBeCloseTo(2, 6);
  });

  it('tiếng ra theo mẫu có gợi ý "out" (bộ Chuẩn), không có ở bộ Nhẹ nhàng', () => {
    const clip = g('g1', 'tieu-de-lon', 1, 4);
    const both = soundsForGraphic(clip, templateById('tieu-de-lon')!, chuan);
    expect(both.map((s) => s.at)).toEqual(['in', 'out']);
    const out = both[1];
    expect('gen' in out.sound && out.sound.gen).toBe('swoosh-down');
    expect(out.start + hitTime('swoosh-down', out.duration)).toBeCloseTo(5 - 0.15, 6);
    expect(soundsForGraphic(clip, templateById('tieu-de-lon')!, sfxSetById('nhe')!).map((s) => s.at)).toEqual(['in']);
  });

  it('đồ họa ở giây 0: phần dẫn của whoosh bị cắt, điểm chạm giữ đúng chỗ', () => {
    const [s] = soundsForGraphic(g('g1', 'chu', 0, 3, { inDur: 0.3 }), templateById('chu')!, chuan);
    expect(s.start).toBe(0);
    expect(s.offset).toBeGreaterThan(0);
    expect(s.offset + s.duration).toBeCloseTo('gen' in s.sound ? s.sound.len : 0, 6);
    const len = 'gen' in s.sound ? s.sound.len : 0;
    expect(-s.offset + hitTime('whoosh', len)).toBeCloseTo(0.18, 6);
  });

  it('bộ tiếng đổi tiếng: Đỏ tin tức biến pop thành ding, to hơn', () => {
    const [s] = soundsForGraphic(g('g1', 'chip', 1), templateById('chip')!, sfxSetById('tin-tuc')!);
    expect('gen' in s.sound && s.sound.gen).toBe('ding');
    const [w] = soundsForGraphic(g('g2', 'chu', 1), templateById('chu')!, sfxSetById('tin-tuc')!);
    expect(w.volume).toBeCloseTo(1, 6);
  });

  it('bộ tiếng của dự án: chọn riêng > theo bộ phong cách > Chuẩn', () => {
    const d = newProject();
    const kitSet = (id?: string) => STYLE_KITS.find((k) => k.id === id)?.sfxSet;
    expect(projectSfxSet(d, kitSet).id).toBe('chuan');
    expect(projectSfxSet({ ...d, styleKit: 'den-vang' }, kitSet).id).toBe('pop-whoosh');
    expect(projectSfxSet({ ...d, styleKit: 'den-vang', audio: { sfxSet: 'nhe' } }, kitSet).id).toBe('nhe');
  });

  it('"Gắn tiếng cho mọi đồ họa": một lần đổi tài liệu, bỏ qua đồ họa đã có tiếng, chạy lại không thêm', () => {
    let d: ProjectDoc = newProject();
    d = addGraphicClip(d, g('g1', 'chip', 1));
    d = addGraphicClip(d, g('g2', 'tieu-de-lon', 4));
    const r = attachSounds(d, templateById, SFX_SETS[0]);
    expect(r.graphics).toBe(2);
    expect(r.sounds).toBe(3);
    expect(items(r.doc, 'sfx').map((s) => s.graphicId).sort()).toEqual(['g1', 'g2', 'g2']);
    expect(attachSounds(r.doc, templateById, SFX_SETS[0]).sounds).toBe(0);
    // only some graphics
    expect(attachSounds(d, templateById, SFX_SETS[0], ['g1']).sounds).toBe(1);
  });
});

describe('mẫu âm của một đoạn tiếng (xem trước = xuất)', () => {
  it('đoạn nguyên vẹn = tiếng gốc × âm lượng', () => {
    const c = makeSfxClip(genSound('pop', { seed: 3 }), 1, { volume: 0.5 });
    const x = sfxClipSamples(c, 48000)!;
    const ref = synthSfx(genSound('pop', { seed: 3 }), 48000);
    expect(x.length).toBe(ref.length);
    for (let i = 0; i < x.length; i += 97) expect(x[i]).toBeCloseTo(ref[i] * 0.5, 6);
  });

  it('đoạn bị cắt mép: đúng phần, có fade ở mép cắt (không bật tiếng)', () => {
    const c0 = makeSfxClip(genSound('whoosh', { seed: 2, len: 1 }), 0, { volume: 1 });
    const c = trimSfx(trimSfx(c0, 'l', 0.3, { min: 0, max: Infinity }), 'r', -0.2, { min: 0, max: Infinity });
    const x = sfxClipSamples(c, 48000)!;
    const ref = synthSfx(genSound('whoosh', { seed: 2, len: 1 }), 48000);
    expect(x.length).toBe(Math.round(0.5 * 48000));
    expect(Math.abs(x[0])).toBeLessThan(1e-6);
    expect(Math.abs(x[x.length - 1])).toBeLessThan(Math.abs(ref[0.8 * 48000 - 1]) + 1e-6);
    const f = Math.round(SFX_TRIM_FADE * 48000);
    for (let i = f + 5; i < x.length - f - 5; i += 101) expect(x[i]).toBeCloseTo(ref[i + 0.3 * 48000], 6);
  });

  it('tiếng của người dùng: đổi tỉ lệ mẫu tuyến tính; thiếu file → null', () => {
    const user = { rate: 24000, data: new Float32Array(2400).map((_, i) => Math.sin(i / 10)) };
    const c = makeSfxClip({ user: 'a'.repeat(64), name: 'x', duration: 0.1 }, 0, { volume: 1 });
    const x = sfxClipSamples(c, 48000, (h) => (h === 'a'.repeat(64) ? user : null))!;
    expect(x.length).toBe(4800);
    expect(x[200]).toBeCloseTo(user.data[100], 6);
    expect(sfxClipSamples({ ...c, sound: { user: 'b'.repeat(64), name: 'y', duration: 0.1 } }, 48000, () => null)).toBeNull();
    expect(resampleLinear(new Float32Array([0, 1]), 1, 2)).toEqual(new Float32Array([0, 0.5, 1, 1]));
  });
});
