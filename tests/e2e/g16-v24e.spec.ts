// 2.4 E — kế hoạch đồ họa (.graphics.json), AI đạo diễn đồ họa (provider giả
// ?mockAI=1), AI học phong cách v3 → bộ phong cách.
import { expect, test, type Page } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { loadFixture, mockSavePicker, OUT_DIR } from './helpers';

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
});
