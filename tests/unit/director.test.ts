// 2.4 E — "AI đạo diễn đồ họa" (pure part): what goes to the AI, the answer
// format, the mock answer checked by the plan validator.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { TEMPLATES } from '../../src/graphics/model';
import { kitById } from '../../src/graphics/theme';
import { buildDirectorPrompt, directorAnswerToPlan, directorSchema, DIRECTOR_SYSTEM, mockDirectorAnswer, templateCatalog, wordLines, wordsFromCues, type DirectorInput } from '../../src/graphics/director';
import { DENSITY_RULES, validatePlan } from '../../src/graphics/plan';
import type { TranscriptWord } from '../../src/core/types';
import { geminiDirector } from '../../src/ai/director';

/** 60 s of speech: sentences of 6 words, a word every 0.4 s, a pause between sentences. */
function speech(): TranscriptWord[] {
  const out: TranscriptWord[] = [];
  let t = 0.3;
  const vocab = ['hôm', 'nay', 'chúng', 'ta', 'nói', 'về', 'giữ', 'ấm', 'cho', 'trẻ', 'mùa', 'đông', 'ba', 'điều', 'cần', 'nhớ'];
  for (let s = 0; t < 58; s++) {
    for (let i = 0; i < 6; i++) {
      const w = vocab[(s * 6 + i) % vocab.length];
      out.push({ text: i === 5 ? `${w}.` : w, start: Math.round(t * 1000) / 1000, end: Math.round((t + 0.32) * 1000) / 1000 });
      t += 0.4;
    }
    t += 0.7;
  }
  return out;
}

const input = (over: Partial<DirectorInput> = {}): DirectorInput => ({ words: speech(), duration: 60, kit: kitById('kem-cam-serif') ?? null, density: 'high', aspect: { w: 9, h: 16 }, ...over });

describe('gửi cho AI', () => {
  it('danh mục đủ 34 mẫu, có tham số chữ và kiểu; bố cục / phóng to được đánh dấu', () => {
    const cat = templateCatalog();
    expect(TEMPLATES).toHaveLength(34);
    expect(cat.split('\n')).toHaveLength(34);
    expect(cat).toMatch(/- tieu-de-lon — Tiêu đề lớn \(Chữ & tiêu đề, 3 s\).*Tham số chữ: kicker \(chữ\), title \(chữ định dạng\), sub \(chữ\)/);
    expect(cat).toMatch(/- chu — Chữ .*Kiểu: hop-vang = /);
    expect(cat).toMatch(/- checklist .*items \(danh sách, mỗi dòng một mục: chữ \| x = gạch bỏ\)/);
    expect(cat).toMatch(/- phong-to — .*\[phóng to — dùng "zooms"\]/);
    expect(cat).toMatch(/- chia-doi — .*\[bố cục, đổi cả khung video\]/);
  });

  it('lời nói: số thứ tự, chữ, giây; bộ phong cách, mật độ, tỉ lệ khung trong yêu cầu', () => {
    expect(wordLines([{ text: 'Xin  chào', start: 1.234, end: 1.5 }])).toBe('0 Xin chào@1.23');
    const p = buildDirectorPrompt(input({ media: [{ name: 'logo.png', kind: 'ảnh' }] }));
    expect(p).toContain('Video dọc 9:16, dài 60.0 giây');
    expect(p).toContain(`khoảng ${DENSITY_RULES.high.perMin} đồ họa mỗi phút`);
    expect(p).toContain('Bộ phong cách: "Kem – Cam Serif"');
    expect(p).toContain('logo.png (ảnh)');
    expect(p).toContain('DANH SÁCH MẪU ĐỒ HỌA:');
    expect(p).toMatch(/\n0 hôm@0\.30\n1 nay@0\.70\n/);
    expect(buildDirectorPrompt(input({ kit: null }))).toContain('Chưa chọn bộ phong cách');
    expect(DIRECTOR_SYSTEM).toMatch(/Không bịa số liệu/);
  });

  it('schema câu trả lời: mẫu là danh sách đóng (không có phóng to), tham số dạng key / value', () => {
    const s = directorSchema() as any;
    const tpl = s.properties.items.items.properties.template.enum as string[];
    expect(tpl).toHaveLength(33);
    expect(tpl).not.toContain('phong-to');
    expect(s.properties.items.items.properties.params.items.required).toEqual(['key', 'value']);
    expect(s.properties.items.items.properties.sfx.enum).toContain('whoosh');
    expect(s.required).toEqual(['items']);
  });
});

describe('câu trả lời của AI', () => {
  it('đổi key / value thành tham số, bỏ layout "none" và preset rỗng, đánh dấu "ai"', () => {
    const r = directorAnswerToPlan(
      JSON.stringify({ items: [{ template: 'chu', preset: '', word: 2, params: [{ key: 'text', value: 'A' }, { key: 'size', value: '120' }, { bad: 1 }], layout: 'none', sfx: 'pop' }], zooms: [{ word: 3, zoom: 1.2 }], emphasis: [{ word: 5 }] }),
    );
    expect(r.plan!.items[0]).toEqual({ template: 'chu', word: 2, params: { text: 'A', size: '120' }, sfx: 'pop', auto: 'ai' });
    expect(r.plan!.zooms).toEqual([{ word: 3, zoom: 1.2 }]);
    expect(r.plan!.emphasis).toEqual([{ word: 5 }]);
    expect(directorAnswerToPlan('```json\n{"items":[]}\n```').plan).toEqual({ items: [] });
    expect(directorAnswerToPlan('{oops').error).toMatch(/JSON/);
    expect(directorAnswerToPlan('{"foo":1}').error).toMatch(/thiếu danh sách/);
  });

  it('provider giả lập: bản nháp dày đúng mật độ, ưu tiên mẫu của bộ, lỗi cố ý bị bắt', () => {
    const inp = input();
    const { plan } = directorAnswerToPlan(mockDirectorAnswer(inp));
    expect(plan).not.toBeNull();
    const v = validatePlan(plan!, { duration: 60, words: inp.words, density: 'high', markAi: true });
    const cards = v.graphics.filter((g) => g.clip.templateId !== 'phong-to');
    expect(cards.length).toBeGreaterThanOrEqual(7);
    expect(cards.length).toBeLessThanOrEqual(DENSITY_RULES.high.perMin);
    expect(v.graphics.some((g) => g.clip.templateId === 'phong-to')).toBe(true);
    expect(cards[0].clip.templateId).toBe('tieu-de-lon');
    expect(cards[0].clip.start).toBeLessThan(3);
    // the kit's own templates are used
    const kitIds = kitById('kem-cam-serif')!.preferred.map((p) => p.split(':')[0]);
    expect(cards.filter((g) => kitIds.includes(g.clip.templateId)).length).toBeGreaterThanOrEqual(3);
    expect(v.graphics.every((g) => g.clip.auto === 'ai')).toBe(true);
    const probs = v.problems.join('\n');
    expect(probs).toMatch(/mau-khong-co/);
    expect(probs).toMatch(/từ số \d+ không có/);
    expect(v.emphasis.length).toBeGreaterThan(3);
    // same input → same answer
    expect(mockDirectorAnswer(inp)).toBe(mockDirectorAnswer(inp));
    // "Ít" keeps far fewer
    const low = validatePlan(directorAnswerToPlan(mockDirectorAnswer(input({ density: 'low' }))).plan!, { duration: 60, words: inp.words, density: 'low' });
    expect(low.graphics.filter((g) => g.clip.templateId !== 'phong-to').length).toBeLessThanOrEqual(DENSITY_RULES.low.perMin);
  });
});

describe('lời nói lấy từ phụ đề', () => {
  it('chia đều theo độ dài từ trong dòng, giờ timeline', () => {
    const w = wordsFromCues([
      { start: 2, end: 4, text: 'một hai' },
      { start: 0, end: 1, text: 'không' },
    ]);
    expect(w.map((x) => x.text)).toEqual(['không', 'một', 'hai']);
    expect(w[0].start).toBeCloseTo(0, 3);
    expect(w[1].start).toBeGreaterThanOrEqual(2);
    expect(w[2].end).toBeLessThanOrEqual(4.001);
  });
});

describe('provider Gemini', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('gửi lời dặn hệ thống, danh mục mẫu, lời nói và schema; trả về chữ JSON + tên model', async () => {
    const bodies: any[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: string, init: RequestInit) => {
        bodies.push(JSON.parse(String(init.body)));
        const answer = JSON.stringify({ items: [{ template: 'chu', word: 0, params: [{ key: 'text', value: 'Xin chào' }] }] });
        return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: answer }] }, finishReason: 'STOP' }] }), { status: 200, headers: { 'content-type': 'application/json' } });
      }),
    );
    const inp = input();
    const r = await geminiDirector('k', 'main', ['backup']).plan(inp);
    expect(r.model).toBe('main');
    expect(directorAnswerToPlan(r.text).plan!.items[0]).toMatchObject({ template: 'chu', params: { text: 'Xin chào' } });
    const b = bodies[0];
    expect(b.systemInstruction.parts[0].text).toBe(DIRECTOR_SYSTEM);
    const text = b.contents[0].parts.map((x: { text?: string }) => x.text ?? '').join('\n');
    expect(text).toContain(templateCatalog().split('\n')[0]);
    expect(text).toContain('0 hôm@0.30');
    expect(b.generationConfig.temperature).toBe(0.6);
    const schema = b.generationConfig.responseJsonSchema ?? b.generationConfig.responseFormat?.text?.schema;
    expect(schema).toEqual(directorSchema());
  });
});
