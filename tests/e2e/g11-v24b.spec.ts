// 2.4 (giai đoạn B): the "Đồ họa" lane (HTML graphics, preview in a sandboxed
// iframe), the properties form generated from schema.json, the font picker
// (25 bundled fonts with Vietnamese), the new subtitle presets with words
// clicked to be emphasised, and the web export that says it cannot draw the
// graphics. The desktop export of the graphics is tested by
// tests/electron-smoke-gfx.cjs.
import { expect, test, type Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { loadFixture, mockSavePicker, state } from './helpers';

const SHOTS = 'docs/screenshots';
const graphics = (page: Page) => state<any[]>(page, "s => s.doc.tracks.find(t => t.kind === 'graphic').clips");
const frame = (page: Page) => page.frameLocator('[data-testid=graphics-layer]');

async function keepFirstSeconds(page: Page, t: number) {
  await page.evaluate((x) => (window as any).__pcgx.engine.seek(x), t);
  await page.locator('body').click({ position: { x: 5, y: 5 } });
  await page.keyboard.press('s');
  await page.evaluate(() => {
    const ed = (window as any).__pcgx.editor;
    ed.setState({ selection: { kind: 'video', ids: [ed.getState().doc.tracks[0].clips[1].id] } });
  });
  await page.keyboard.press('Delete');
}

/** Seek the playhead and wait until the graphics iframe has shown that time. */
async function seekPreview(page: Page, t: number) {
  await page.evaluate((x) => (window as any).__pcgx.engine.seek(x), t);
  await page.waitForFunction((x) => Math.abs((window as any).__pcgx.graphicsPreview.t - x) < 1e-6, t, { timeout: 15_000 });
  await page.waitForTimeout(120);
}

const undo = (page: Page) => page.keyboard.press('Control+z');

test.describe('2.4 — Đồ họa', () => {
  test.setTimeout(6 * 60 * 1000);
  test.beforeEach(async ({ page }) => {
    await mockSavePicker(page);
  });

  test('làn Đồ họa: thêm mẫu, form thuộc tính tự sinh, xem trước trong iframe, tách, hoàn tác', async ({ page }) => {
    await page.goto('/?norestore');
    await loadFixture(page);
    await keepFirstSeconds(page, 10);

    // library: the "Chữ" template, blank + 8 presets (2.4 C: among 55 entries)
    await page.getByTestId('tab-graphic').click();
    await expect(page.getByTestId('graphics-library')).toBeVisible();
    await expect(page.locator('.tpl-card')).toHaveCount(55);
    await expect(page.getByTestId('tpl-chu')).toHaveCount(1);
    for (const p of ['hop-vang', 'serif-nhan', 'tieu-de-pop', 'go-chu', 'gach-ngang', 'dem-so', 'karaoke', 'gradient-sang']) await expect(page.getByTestId(`tpl-chu-${p}`)).toHaveCount(1);
    await expect(page.getByTestId('tpl-problems')).toHaveCount(0);
    await page.evaluate(() => (window as any).__pcgx.engine.seek(1));
    await page.getByTestId('tpl-chu-hop-vang').click();
    let g = await graphics(page);
    expect(g).toHaveLength(1);
    expect(g[0]).toMatchObject({ templateId: 'chu', start: 1, row: 0 });
    expect(g[0].params.text).toBe('[hl]quá đẳng cấp[/hl]');
    await expect(page.locator('.free-item.graphic')).toHaveCount(1);
    await expect(page.getByTestId('graphic-editor')).toBeVisible();
    for (const sec of ['Nội dung', 'Font', 'Hiệu ứng', 'Vị trí', 'Hoạt ảnh chữ', 'Vào / nhấn / ra']) await expect(page.getByTestId(`gsec-${sec}`)).toHaveCount(1);

    // preview: sandboxed iframe, the text with its yellow box
    const layer = page.getByTestId('graphics-layer');
    expect(await layer.getAttribute('sandbox')).toBe('allow-scripts');
    await seekPreview(page, 2.5);
    expect(await page.evaluate(() => (window as any).__pcgx.graphicsPreview.active)).toBe(1);
    await expect(frame(page).locator('.rt-hl')).toHaveText('quá đẳng cấp');
    await seekPreview(page, 4.5);
    expect(await page.evaluate(() => (window as any).__pcgx.graphicsPreview.active)).toBe(0);
    await seekPreview(page, 2.5);
    await page.screenshot({ path: 'test-results/v24b-web-hop-vang.png' });

    // form: rich text toolbar wraps the selection; one undo step per change
    const text = page.getByTestId('gp-text');
    await text.fill('giá chỉ 20 đô');
    await text.evaluate((ta: HTMLTextAreaElement) => ta.setSelectionRange(8, 13));
    await page.getByTestId('rt-hl').click();
    g = await graphics(page);
    expect(g[0].params.text).toBe('giá chỉ [hl]20 đô[/hl]');
    await expect(frame(page).locator('.rt-hl')).toHaveText('20 đô');
    await page.getByTestId('gp-italic').check();
    expect((await graphics(page))[0].params.italic).toBe(true);
    await page.locator('body').click({ position: { x: 5, y: 5 } });
    await undo(page);
    expect((await graphics(page))[0].params.italic).not.toBe(true);
    await undo(page);
    expect((await graphics(page))[0].params.text).toBe('[hl]quá đẳng cấp[/hl]');

    // a preset keeps the position
    await page.locator('.free-item.graphic').first().click();
    await page.getByTestId('gpreset-serif-nhan').click();
    g = await graphics(page);
    expect(g[0].params.text).toContain('không tốn token');
    expect(g[0].params.y ?? 50).toBe(50);
    await seekPreview(page, 3.5);
    await expect(frame(page).locator('.g-pos')).toContainText('tạo giao diện editor');
    await expect(frame(page).locator('.g-pos')).toContainText('không tốn token');
    // text the user typed survives a preset change; a sample text does not
    await page.evaluate(() => {
      const w = window as unknown as { __pcgx: { graphics: { setGraphicParams: (ids: string[], p: Record<string, unknown>, label: string) => void }; editor: { getState: () => { doc: { tracks: Array<{ kind: string; clips: Array<{ id: string }> }> } } } } };
      const id = w.__pcgx.editor.getState().doc.tracks.find((t) => t.kind === 'graphic')!.clips[0].id;
      w.__pcgx.graphics.setGraphicParams([id], { text: 'Chữ tự gõ' }, 'Đổi chữ');
    });
    await page.getByTestId('gpreset-tieu-de-pop').click();
    g = await graphics(page);
    expect(g[0].params.text).toBe('Chữ tự gõ');
    expect(g[0].params.uppercase).toBe(true);
    await undo(page);
    await undo(page);
    expect((await graphics(page))[0].params.text).toContain('không tốn token');

    // font picker: 25 bundled families, each with the Vietnamese sentence
    await page.getByTestId('gp-font').click();
    await expect(page.getByTestId('font-menu')).toBeVisible();
    expect(await page.locator('.font-item').count()).toBeGreaterThanOrEqual(25);
    await expect(page.locator('.font-sample').first()).toHaveText('Quá đẳng cấp! Ắ Ặ Ữ Ỹ Đ ơ ư');
    await page.waitForTimeout(600);
    await page.screenshot({ path: 'test-results/v24b-font-menu.png' });
    await page.getByTestId('font-Lobster').click();
    expect((await graphics(page))[0].params.font).toBe('Lobster');

    // a second graphic at the same time goes to row 1; layer up/down
    await page.evaluate(() => (window as any).__pcgx.engine.seek(1.5));
    await page.getByTestId('tpl-chu-dem-so').click();
    g = await graphics(page);
    expect(g.map((c) => c.row).sort()).toEqual([0, 1]);
    await seekPreview(page, 2.8);
    expect(await page.evaluate(() => (window as any).__pcgx.graphicsPreview.active)).toBe(2);
    await expect(frame(page).locator('.rt-num')).toHaveCount(1);

    // split the selected graphic at the playhead: the second part does not enter again
    await page.evaluate(() => (window as any).__pcgx.engine.seek(3));
    await page.locator('body').click({ position: { x: 5, y: 5 } });
    const countId = (await graphics(page)).find((c) => c.params.text === '20 đô').id;
    await page.evaluate((id) => (window as any).__pcgx.editor.setState({ selection: { kind: 'graphic', ids: [id] } }), countId);
    await page.keyboard.press('s');
    g = await graphics(page);
    expect(g).toHaveLength(3);
    const second = g.find((c) => c.params.text === '20 đô' && c.start === 3);
    expect(second.params._offset).toBeCloseTo(1.5, 3);
    expect(second.params.in).toBe('none');
    await undo(page);
    expect(await graphics(page)).toHaveLength(2);

    // delete + undo; hide the lane
    await page.evaluate((id) => (window as any).__pcgx.editor.setState({ selection: { kind: 'graphic', ids: [id] } }), countId);
    await page.keyboard.press('Delete');
    expect(await graphics(page)).toHaveLength(1);
    await undo(page);
    expect(await graphics(page)).toHaveLength(2);
    await page.getByTestId('hide-graphic').click();
    await page.waitForFunction(() => (window as any).__pcgx.graphicsPreview.sceneItems === 0);
    await page.getByTestId('hide-graphic').click();
    await page.waitForFunction(() => (window as any).__pcgx.graphicsPreview.sceneItems === 2);

    // web export: a clear warning, then the file is written without graphics
    await page.getByTestId('open-export').click();
    await expect(page.getByTestId('export-graphics-web')).toContainText('Bản web không xuất được lớp đồ họa');
    await expect(page.getByTestId('export-graphics-web')).toContainText('thiếu 2 mục');
    await page.screenshot({ path: 'test-results/v24b-export-dialog-web.png' });
    await page.getByTestId('res-720').click();
    await page.evaluate(() => ((window as any).__pcgx.actions.lastExport = null));
    await page.getByTestId('start-export').click();
    await expect(page.locator('.toast').filter({ hasText: 'Bản web chưa xuất được lớp đồ họa' })).toHaveCount(1);
    await page.waitForFunction(() => (window as any).__pcgx.actions.lastExport !== null, null, { timeout: 180_000 });
    const ex = await page.evaluate(() => (window as any).__pcgx.actions.lastExport);
    expect(ex.graphics).toBeUndefined();
    expect(Math.abs(ex.duration - 10)).toBeLessThan(0.3);
  });

  test('phụ đề kiểu "Đánh dấu vàng" / "Serif nhấn" / "Karaoke": bấm từ để nhấn', async ({ page }) => {
    await page.goto('/?norestore');
    await loadFixture(page);
    await keepFirstSeconds(page, 8);
    const srt = '1\n00:00:01,000 --> 00:00:03,500\ntạo giao diện editor không tốn token\n\n2\n00:00:04,000 --> 00:00:06,000\nquá đẳng cấp luôn\n';
    await page.getByTestId('prop-tab-subtitle').click();
    await page.setInputFiles('[data-testid=srt-input]', { name: 'thu.srt', mimeType: 'text/plain', buffer: Buffer.from(srt, 'utf8') });
    await page.waitForFunction(() => (window as any).__pcgx.editor.getState().doc.tracks.find((t: any) => t.kind === 'subtitle').clips.length === 2);

    // the "Phụ đề" tab of the properties column
    await page.getByTestId('sub-preset-highlight').click();
    expect(await state<string>(page, "s => s.doc.tracks.find(t => t.kind === 'subtitle').style.preset")).toBe('highlight');
    await page.waitForFunction(() => (window as any).__pcgx.graphicsPreview.sceneItems === 2);

    // select the 2nd cue, click "đẳng" and "cấp"
    const cues = await state<any[]>(page, "s => s.doc.tracks.find(t => t.kind === 'subtitle').clips");
    await page.evaluate((id) => (window as any).__pcgx.editor.setState({ selection: { kind: 'subtitle', ids: [id] } }), cues[1].id);
    await expect(page.getByTestId('cue-words')).toBeVisible();
    await expect(page.locator('.word-chip')).toHaveCount(4);
    await page.getByTestId('cue-word-1').click();
    await page.getByTestId('cue-word-2').click();
    expect(await state<number[]>(page, "s => s.doc.tracks.find(t => t.kind === 'subtitle').clips[1].emph")).toEqual([1, 2]);
    await page.getByTestId('cue-word-2').click();
    await page.getByTestId('cue-word-2').click();
    await seekPreview(page, 5.5);
    // two emphasised words side by side share one yellow box
    await expect(frame(page).locator('.rt-hl')).toHaveCount(1);
    await expect(frame(page).locator('.rt-hl')).toHaveText(/đẳng\s*cấp/);
    await page.screenshot({ path: 'test-results/v24b-sub-highlight.png' });
    await undo(page);
    expect(await state<number[]>(page, "s => s.doc.tracks.find(t => t.kind === 'subtitle').clips[1].emph")).toEqual([1]);

    // serif: second line from the first emphasised word, in the serif font
    await page.getByTestId('sub-preset-serif').click();
    await expect(page.getByTestId('sub-emph-font')).toBeVisible();
    await page.evaluate((id) => (window as any).__pcgx.editor.setState({ selection: { kind: 'subtitle', ids: [id] } }), cues[0].id);
    await page.getByTestId('cue-word-4').click();
    await seekPreview(page, 3.2);
    await expect(frame(page).locator('.g-pos')).toContainText('không tốn token');
    await page.screenshot({ path: 'test-results/v24b-sub-serif.png' });

    // karaoke: no word chips (timing does the emphasis); classic: drawn by the canvas again
    await page.getByTestId('sub-preset-karaoke').click();
    await expect(page.getByTestId('cue-words')).toHaveCount(0);
    await page.getByTestId('sub-preset-classic').click();
    await page.waitForFunction(() => (window as any).__pcgx.graphicsPreview.sceneItems === 0);
  });

});

test.describe('2.4 — ảnh chụp tài liệu', () => {
  test.use({ deviceScaleFactor: 2 });
  test.setTimeout(3 * 60 * 1000);

  test('làn Đồ họa và phụ đề kiểu mới (docs/screenshots)', async ({ page }) => {
    mkdirSync(SHOTS, { recursive: true });
    await page.goto('/?norestore');
    await loadFixture(page);
    await keepFirstSeconds(page, 10);
    await page.getByTestId('tab-graphic').click();
    await page.evaluate(() => (window as any).__pcgx.engine.seek(1));
    await page.getByTestId('tpl-chu-hop-vang').click();
    await page.evaluate(() => (window as any).__pcgx.engine.seek(4));
    await page.getByTestId('tpl-chu-serif-nhan').click();
    await page.locator('body').click({ position: { x: 5, y: 5 } });
    const id = (await graphics(page))[0].id;
    await page.evaluate((x) => (window as any).__pcgx.editor.setState({ selection: { kind: 'graphic', ids: [x] }, toasts: [] }), id);
    await seekPreview(page, 2.5);
    await page.waitForTimeout(300);
    await page.screenshot({ path: `${SHOTS}/15-do-hoa.png` });

    await page.getByTestId('prop-tab-subtitle').click();
    const srt = '1\n00:00:07,000 --> 00:00:09,500\nquá đẳng cấp luôn\n';
    await page.setInputFiles('[data-testid=srt-input]', { name: 'thu.srt', mimeType: 'text/plain', buffer: Buffer.from(srt, 'utf8') });
    await page.waitForFunction(() => (window as any).__pcgx.editor.getState().doc.tracks.find((t: any) => t.kind === 'subtitle').clips.length === 1);
    await page.getByTestId('sub-preset-highlight').click();
    const cue = (await state<any[]>(page, "s => s.doc.tracks.find(t => t.kind === 'subtitle').clips"))[0];
    await page.evaluate((x) => (window as any).__pcgx.editor.setState({ selection: { kind: 'subtitle', ids: [x] } }), cue.id);
    await page.getByTestId('cue-word-1').click();
    await page.getByTestId('cue-word-2').click();
    await page.evaluate(() => (window as any).__pcgx.editor.setState({ toasts: [] }));
    await seekPreview(page, 8.5);
    await page.waitForTimeout(300);
    await page.screenshot({ path: `${SHOTS}/17-phu-de-kieu-moi.png` });
  });

  test('25 font có sẵn hiện đủ dấu tiếng Việt (ảnh chụp kiểm tra)', async ({ page }) => {
    await page.goto('/?norestore');
    const families: string[] = await page.evaluate(async () => {
      const lib = (window as any).__pcgx.fonts;
      const fams: string[] = lib.FONT_CATALOG.map((f: any) => f.family);
      await Promise.all(fams.map((f) => lib.ensureDocumentFamily(f)));
      await document.fonts.ready;
      const sheet = document.createElement('div');
      sheet.id = 'font-sheet';
      sheet.style.cssText = 'position:fixed;inset:0;z-index:9999;background:#fff;color:#111;padding:18px 24px;overflow:hidden;columns:2;column-gap:28px';
      for (const f of fams) {
        const row = document.createElement('div');
        row.style.cssText = 'break-inside:avoid;margin-bottom:10px';
        row.innerHTML = `<div style="font:11px system-ui;color:#666">${f}</div>`;
        const s = document.createElement('div');
        s.style.cssText = `font-family:"${f}";font-size:23px;line-height:1.35;white-space:nowrap;overflow:hidden`;
        s.textContent = 'Quá đẳng cấp! Tiếng Việt: ắ ặ ẫ ữ ỹ ỵ Đ ơ ư — 1.234,5 đ';
        row.append(s);
        sheet.append(row);
      }
      document.body.append(sheet);
      return fams;
    });
    expect(families.length).toBeGreaterThanOrEqual(20);
    // each family really loaded (its own faces cover the Vietnamese letters)
    const loaded = await page.evaluate((fams) => fams.filter((f) => document.fonts.check(`24px "${f}"`, 'ắặẫữỹỵĐơư')), families);
    expect(loaded).toEqual(families);
    mkdirSync(SHOTS, { recursive: true });
    await page.waitForTimeout(400);
    await page.screenshot({ path: `${SHOTS}/16-font-tieng-viet.png` });
  });
});
