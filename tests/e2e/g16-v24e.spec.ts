// 2.4 E — kế hoạch đồ họa (.graphics.json), AI đạo diễn đồ họa (provider giả
// ?mockAI=1), AI học phong cách v3 → bộ phong cách.
import { expect, test, type Page } from '@playwright/test';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { loadFixture, mockSavePicker, openStyleLearn, OUT_DIR, pullSavedFile } from './helpers';

interface G {
  templateId: string;
  start: number;
  duration: number;
  row: number;
  params: Record<string, unknown>;
  auto?: string;
}

const graphics = (page: Page) => page.evaluate(() => (window as any).__pcgx.editor.getState().doc.tracks.find((t: any) => t.kind === 'graphic').clips as G[]);
const sounds = (page: Page) => page.evaluate(() => (window as any).__pcgx.editor.getState().doc.tracks.find((t: any) => t.kind === 'sfx').clips as Array<{ graphicId?: string; at?: string; sound: { gen?: string } }>);
const strip = (g: G) => ({ templateId: g.templateId, start: g.start, duration: g.duration, row: g.row, params: g.params });

function writeOut(name: string, data: unknown): string {
  mkdirSync(OUT_DIR, { recursive: true });
  const f = join(OUT_DIR, name);
  writeFileSync(f, typeof data === 'string' ? data : JSON.stringify(data, null, 2));
  return f;
}

test.describe('2.4 E — kế hoạch đồ họa, AI đạo diễn đồ họa', () => {
  test('kế hoạch đồ họa: xuất .graphics.json, nhập lại đúng như cũ, kiểm tra / kẹp, một lần Hoàn tác bỏ toàn bộ', async ({ page }) => {
    await mockSavePicker(page);
    await page.goto('/');
    await loadFixture(page);
    await page.evaluate(() => {
      const p = (window as any).__pcgx;
      p.graphics.addGraphicAt('chu', 'hop-vang', 1);
      p.graphics.addGraphicAt('so-lieu', undefined, 5);
      p.sound.attachAllSounds();
    });
    const before = await graphics(page);
    expect(before).toHaveLength(2);
    const soundsBefore = await sounds(page);
    expect(soundsBefore.length).toBeGreaterThan(0);

    // export
    await page.getByTestId('tab-graphic').click();
    await page.getByTestId('plan-export').click();
    await expect(page.getByTestId('toast-success').filter({ hasText: 'Đã xuất 2 đồ họa' })).toBeVisible();
    const json: string = await page.evaluate(async () => (await ((window as any).__lastSaveHandle as FileSystemFileHandle).getFile()).text());
    const plan = JSON.parse(json);
    expect(plan).toMatchObject({ app: 'video-editor-pcgx', kind: 'graphics-plan', version: 1 });
    expect(plan.items.map((i: { template: string }) => i.template).sort()).toEqual(['chu', 'so-lieu']);
    const file = writeOut('plan.graphics.json', json);

    // take everything away, import: same graphics, same entrance sounds
    await page.evaluate(() =>
      (window as any).__pcgx.editor.getState().commit('xóa đồ họa', (d: any) => ({ ...d, tracks: d.tracks.map((t: any) => (t.kind === 'graphic' || t.kind === 'sfx' ? { ...t, clips: [] } : t)) })),
    );
    await page.setInputFiles('[data-testid=plan-file]', file);
    await expect(page.getByTestId('toast-success').filter({ hasText: 'Đã thêm 2 đồ họa' })).toBeVisible();
    const after = await graphics(page);
    expect(after.map(strip).sort((a, b) => a.start - b.start)).toEqual(before.map(strip).sort((a, b) => a.start - b.start));
    const ins = (s: Awaited<ReturnType<typeof sounds>>) => s.filter((x) => x.at === 'in').map((x) => x.sound.gen).sort();
    expect(ins(await sounds(page))).toEqual(ins(soundsBefore));

    // one undo takes the whole import away (graphics + their sounds), redo puts it back
    await page.evaluate(() => (window as any).__pcgx.editor.getState().undo());
    expect(await graphics(page)).toHaveLength(0);
    expect(await sounds(page)).toHaveLength(0);
    await page.evaluate(() => (window as any).__pcgx.editor.getState().redo());
    expect(await graphics(page)).toHaveLength(2);

    // a plan with problems: unknown template dropped, long text cut, numbers clamped; asked replace / add
    const bad = writeOut('bad.graphics.json', {
      kind: 'graphics-plan',
      version: 1,
      items: [
        { template: 'khong-co-mau-nay', start: 2 },
        { template: 'nhan-dan', start: 20, duration: 99, params: { text: 'Một nhãn rất là dài dài dài dài dài dài dài dài dài dài dài dài', size: 9999, wrong: 1 } },
      ],
    });
    await page.setInputFiles('[data-testid=plan-file]', bad);
    await expect(page.getByTestId('plan-import-choice')).toBeVisible();
    await page.getByTestId('choice-add').click();
    const warn = page.getByTestId('toast-warning').filter({ hasText: 'Đã thêm 1 đồ họa' });
    await expect(warn).toBeVisible();
    await expect(warn).toContainText('không có mẫu đồ họa này');
    const all = await graphics(page);
    expect(all).toHaveLength(3);
    const label = all.find((g) => g.templateId === 'nhan-dan')!;
    expect(label.duration).toBe(8);
    expect(label.params.size).toBe(160);
    expect(String(label.params.text).length).toBeLessThanOrEqual(48);
    expect('wrong' in label.params).toBe(false);
    await page.screenshot({ path: 'test-results/v24e-plan-import.png' });

    // the wrong kind of file
    const style = writeOut('x.style.json', { kind: 'style-formula', pacing: {} });
    await page.setInputFiles('[data-testid=plan-file]', style);
    await expect(page.getByTestId('toast-error').filter({ hasText: 'file phong cách' })).toBeVisible();
    expect(await graphics(page)).toHaveLength(3);
  });

  test('AI đạo diễn đồ họa (giả lập): bản nháp dày theo bộ Kem – Cam Serif dưới 2 phút, một lần Hoàn tác bỏ đồ họa + tiếng, chạy lại thay bản nháp cũ', async ({ page }) => {
    await mockSavePicker(page);
    await page.goto('/?mockAI=1');
    await loadFixture(page);
    // a graphic added by hand: the AI draft keeps clear of it and never replaces it
    await page.evaluate(() => (window as any).__pcgx.graphics.addGraphicAt('chip', undefined, 100));
    await page.getByTestId('tab-edit').click();
    await expect(page.getByTestId('director')).toBeVisible();
    await page.getByTestId('dir-density-high').click();
    await page.getByTestId('dir-kit').selectOption('kem-cam-serif');
    const t0 = Date.now();
    await page.getByTestId('dir-run').click();
    // no words yet: the app offers to make the subtitles first
    await expect(page.getByTestId('director-need-words')).toBeVisible();
    await page.getByTestId('choice-subs').click();
    for (let i = 0; i < 2; i++) {
      const c = page.getByTestId('consent-accept');
      await c.waitFor({ timeout: 20_000 });
      await c.click();
    }
    await expect(page.getByTestId('dir-report')).toBeVisible({ timeout: 120_000 });
    const elapsed = (Date.now() - t0) / 1000;
    expect(elapsed).toBeLessThan(120);
    const doc = () => page.evaluate(() => (window as any).__pcgx.editor.getState().doc);
    const d1 = await doc();
    expect(d1.styleKit).toBe('kem-cam-serif');
    const g1 = d1.tracks.find((t: any) => t.kind === 'graphic').clips as G[];
    const ai = g1.filter((g) => g.auto === 'ai');
    const cards = ai.filter((g) => g.templateId !== 'phong-to').sort((a, b) => a.start - b.start);
    // dense: 3 minutes at "Dày" (10 per minute)
    expect(cards.length).toBeGreaterThanOrEqual(15);
    expect(cards[0].templateId).toBe('tieu-de-lon');
    expect(cards[0].start).toBeLessThan(3);
    for (let i = 1; i < cards.length; i++) expect(cards[i].start - cards[i - 1].start).toBeGreaterThanOrEqual(1.5 - 1e-6);
    for (const c of cards) expect(cards.filter((o) => Math.abs(o.start - c.start) < 30).length).toBeLessThanOrEqual(10);
    expect(ai.some((g) => g.templateId === 'phong-to')).toBe(true);
    const mine = g1.find((g) => g.templateId === 'chip' && !g.auto)!;
    expect(mine.start).toBe(100);
    for (const c of cards) expect(Math.abs(c.start - mine.start)).toBeGreaterThanOrEqual(1.5 - 1e-6);
    const aiIds = new Set(ai.map((g: any) => g.id));
    const sfx1 = d1.tracks.find((t: any) => t.kind === 'sfx').clips.filter((s: any) => aiIds.has(s.graphicId));
    expect(sfx1.length).toBeGreaterThan(5);
    const subs = d1.tracks.find((t: any) => t.kind === 'subtitle').clips;
    expect(subs.length).toBeGreaterThan(10);
    expect(subs.filter((c: any) => c.emph?.length).length).toBeGreaterThan(3);
    // the report lists what the checker dropped (the mock makes deliberate mistakes)
    await expect(page.getByTestId('dir-report')).toContainText('bỏ');
    // the draft shows on the preview
    await page.evaluate((t) => (window as any).__pcgx.engine.seek(t), cards[1].start + 1.2);
    await page.waitForTimeout(800);
    await page.screenshot({ path: 'test-results/v24e-director.png' });

    // one undo: graphics, their sounds and the kit change go; the hand-made graphic and the subtitles stay
    await page.evaluate(() => (window as any).__pcgx.editor.getState().undo());
    const d2 = await doc();
    expect(d2.styleKit).toBeUndefined();
    const g2 = d2.tracks.find((t: any) => t.kind === 'graphic').clips as G[];
    expect(g2.filter((g) => g.auto === 'ai')).toHaveLength(0);
    expect(g2.some((g) => g.templateId === 'chip')).toBe(true);
    expect(d2.tracks.find((t: any) => t.kind === 'sfx').clips.filter((s: any) => aiIds.has(s.graphicId))).toHaveLength(0);
    expect(d2.tracks.find((t: any) => t.kind === 'subtitle').clips.length).toBe(subs.length);
    await page.evaluate(() => (window as any).__pcgx.editor.getState().redo());

    // run again (kit kept): the previous AI draft is replaced, not doubled
    await page.getByTestId('dir-kit').selectOption('keep');
    await page.getByTestId('dir-run').click();
    await expect(page.getByTestId('toast-warning').filter({ hasText: /thay \d+ đồ họa AI cũ/ }).first()).toBeVisible({ timeout: 60_000 });
    const g3 = ((await doc()).tracks.find((t: any) => t.kind === 'graphic').clips as G[]).filter((g) => g.auto === 'ai');
    expect(g3.length).toBe(ai.length);
    // "Bỏ bản nháp AI"
    await page.getByTestId('dir-clear').click();
    const g4 = (await doc()).tracks.find((t: any) => t.kind === 'graphic').clips as G[];
    expect(g4.filter((g) => g.auto === 'ai')).toHaveLength(0);
    expect(g4).toHaveLength(1);
    await page.getByTestId('tab-edit').scrollIntoViewIfNeeded();
    await page.locator('[data-testid=director]').screenshot({ path: 'test-results/v24e-director-panel.png' });
  });
});

const KIT_REF = resolve('tests/fixtures/kit_ref.mp4');

test.describe('2.4 E — AI học phong cách v3 → bộ phong cách', () => {
  test('video mẫu kem / cam (giả lập): bộ gần "Kem – Cam Serif"; lưu và mở lại .style.json v3; Áp dụng + AI đạo diễn đồ họa, một lần Hoàn tác', async ({ page }) => {
    await mockSavePicker(page);
    await page.goto('/?norestore&mockAI=1');
    await page.evaluate(() => (window as any).__pcgx.settings.getState().update({ consent: { elevenlabs: true, google: true } }));
    await loadFixture(page);
    await openStyleLearn(page);
    await page.getByTestId('style-name').fill('Kem mẫu');
    await page.setInputFiles('[data-testid=style-file-input]', KIT_REF);
    await expect(page.getByTestId('style-result')).toBeVisible({ timeout: 120_000 });

    // what was learnt
    const f = await page.evaluate(() => (window as any).__pcgx.editor.getState().doc.learnedStyle.formula);
    expect(f.version).toBe(3);
    const k = f.kit;
    expect(k.basedOn).toMatchObject({ id: 'kem-cam-serif' });
    expect(k.basedOn.similarity).toBeGreaterThanOrEqual(0.8);
    const dist = await page.evaluate((colors) => {
      const sk = (window as any).__pcgx.styleKit;
      const ref = sk.kitById('kem-cam-serif').theme;
      return Object.fromEntries(['bg', 'card', 'accent', 'accent2', 'cardText'].map((r) => [r, sk.colorDistance(colors[r], ref[r])]));
    }, k.colors);
    for (const [r, d] of Object.entries(dist)) expect(d as number, r).toBeLessThan(0.06);
    expect(k.fonts).toMatchObject({ title: 'Playfair Display', titleItalic: true });
    expect(k.subtitlePreset).toBe('serif');
    expect(k.templates[0].id).toBe('tieu-de-nhieu-kieu');
    expect(k.density.sampled).toBe(16);
    expect(k.density.withGraphics).toBeGreaterThanOrEqual(9);
    expect(k.density.withGraphics).toBeLessThanOrEqual(11);
    expect(k.density.level).toBe('high');
    expect(k.sfx.present).toBe(true);
    const rows = await page.locator('[data-testid=style-table] tbody tr').allInnerTexts();
    expect(rows.find((r) => r.startsWith('Bảng màu đồ họa'))).toContain('Kem – Cam Serif');
    expect(rows.find((r) => r.startsWith('Font'))).toContain('Playfair Display');
    expect(rows.find((r) => r.startsWith('Mật độ đồ họa'))).toMatch(/khung có đồ họa/);
    expect(rows.find((r) => r.startsWith('Tiếng hiệu ứng'))).toMatch(/Có/);
    await expect(page.getByTestId('style-opt-kit')).toBeVisible();
    await expect(page.getByTestId('style-opt-kit-near')).toContainText('Kem – Cam Serif');
    await page.getByTestId('style-opt-kit').scrollIntoViewIfNeeded();
    await page.screenshot({ path: 'test-results/v24e-style-kit.png' });

    // saved as .style.json v3: numbers and labels only
    await page.getByTestId('style-save').click();
    await expect(page.getByTestId('toast-success').filter({ hasText: 'Kem mẫu.style.json' })).toBeVisible();
    const saved = await pullSavedFile(page, 'kem.style.json');
    const j = JSON.parse(readFileSync(saved, 'utf8'));
    expect(j).toMatchObject({ kind: 'style-formula', version: 3, kit: { basedOn: { id: 'kem-cam-serif' } } });
    expect(JSON.stringify(j)).not.toMatch(/base64|data:image|"frames"/);

    // apply = kit + AI director (the learnt density), one undo step
    const subsBefore = await page.evaluate(() => (window as any).__pcgx.editor.getState().doc.tracks.find((t: any) => t.kind === 'subtitle')?.clips.length ?? 0);
    expect(subsBefore).toBe(0);
    await page.getByTestId('style-opt-kit-director').click();
    await expect(page.getByTestId('style-result')).toHaveCount(0); // the window closes
    await expect(page.getByTestId('director-need-words')).toBeVisible({ timeout: 20_000 });
    await page.getByTestId('choice-subs').click();
    await expect.poll(async () => (await graphics(page)).filter((g) => g.auto === 'ai').length, { timeout: 120_000 }).toBeGreaterThan(0);
    const d1 = await page.evaluate(() => (window as any).__pcgx.editor.getState().doc);
    expect(d1.styleKit).toBe('hoc');
    expect(d1.theme).toMatchObject({ titleFont: 'Playfair Display', titleItalic: true, bg: k.colors.bg, card: k.colors.card, accent: k.colors.accent });
    expect(d1.tracks.find((t: any) => t.kind === 'subtitle').style.preset).toBe('serif');
    expect(d1.audio?.autoSfx).toBe(true); // the reference has sound effects
    const cards = (d1.tracks.find((t: any) => t.kind === 'graphic').clips as G[]).filter((g) => g.auto === 'ai' && g.templateId !== 'phong-to');
    expect(cards.length).toBeGreaterThanOrEqual(15); // "Dày" learnt from the reference, 3 minutes
    const aiIds = new Set(cards.map((g: any) => g.id));
    expect(d1.tracks.find((t: any) => t.kind === 'sfx').clips.filter((s: any) => aiIds.has(s.graphicId)).length).toBeGreaterThan(5);
    await expect(page.getByTestId('dir-report')).toContainText('Học: Kem mẫu');
    // the library shows the learnt kit (selected) and suggests its templates first
    await page.getByTestId('tab-graphic').click();
    await expect(page.getByTestId('kit-hoc')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByTestId('graphics-library')).toContainText('Gợi ý cho bộ "Học: Kem mẫu"');
    await page.evaluate((t) => (window as any).__pcgx.engine.seek(t), cards[0].start + 1.2);
    await page.waitForTimeout(800);
    await page.screenshot({ path: 'test-results/v24e-style-kit-applied.png' });

    await page.evaluate(() => (window as any).__pcgx.editor.getState().undo());
    const d2 = await page.evaluate(() => (window as any).__pcgx.editor.getState().doc);
    expect(d2.styleKit).toBeUndefined();
    expect(d2.audio?.autoSfx).toBeFalsy();
    expect((d2.tracks.find((t: any) => t.kind === 'graphic').clips as G[]).filter((g) => g.auto === 'ai')).toHaveLength(0);
    expect(d2.tracks.find((t: any) => t.kind === 'subtitle').clips.length).toBeGreaterThan(10); // made in its own step

    // open the saved file again (fresh project style) → same kit; "Áp dụng bộ phong cách" changes the look only
    await page.evaluate(() => (window as any).__pcgx.editor.getState().commit('bỏ', (d: any) => { const { learnedStyle: _x, ...rest } = d; return rest; }));
    await openStyleLearn(page);
    await page.setInputFiles('[data-testid=style-open-input]', saved);
    await expect(page.getByTestId('style-opt-kit')).toBeVisible();
    const k2 = await page.evaluate(() => (window as any).__pcgx.editor.getState().doc.learnedStyle.formula.kit);
    expect(k2).toEqual(k);
    await page.getByTestId('style-opt-kit-theme').click();
    const d3 = await page.evaluate(() => (window as any).__pcgx.editor.getState().doc);
    expect(d3.styleKit).toBe('hoc');
    expect(d3.theme.bg).toBe(k.colors.bg);
    expect((d3.tracks.find((t: any) => t.kind === 'graphic').clips as G[]).filter((g) => g.auto === 'ai')).toHaveLength(0);
  });
});
