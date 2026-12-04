// 2.4 (giai đoạn C, sau thử nghiệm của người dùng): phụ đề "Chữ đuổi" (từ hiện
// đúng lúc nói, ô màu nhấn chạy theo từ), "Tránh mặt" cho đồ họa (nhận diện mặt
// được thay bằng hook test vì video mẫu không có người), chọn số khung/giây khi
// xuất, 5 bộ phong cách mới. Ảnh chụp tài liệu: docs/screenshots/27, 28.
import { expect, test, type Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { loadFixture, state } from './helpers';

const SHOTS = 'docs/screenshots';
const graphics = (page: Page) => state<any[]>(page, "s => s.doc.tracks.find(t => t.kind === 'graphic').clips");
const frame = (page: Page) => page.frameLocator('[data-testid=graphics-layer]');
const undo = (page: Page) => page.keyboard.press('Control+z');
const subStyle = (page: Page) => state<any>(page, "s => s.doc.tracks.find(t => t.kind === 'subtitle').style");

async function seekPreview(page: Page, t: number) {
  await page.evaluate((x) => (window as any).__pcgx.engine.seek(x), t);
  await page.waitForFunction((x) => Math.abs((window as any).__pcgx.graphicsPreview.t - x) < 1e-6, t, { timeout: 15_000 });
  await page.waitForTimeout(150);
}

async function addSrt(page: Page, srt: string, n: number) {
  await page.getByTestId('prop-tab-subtitle').click();
  await page.setInputFiles('[data-testid=srt-input]', { name: 'thu.srt', mimeType: 'text/plain', buffer: Buffer.from(srt, 'utf8') });
  await page.waitForFunction((k) => (window as any).__pcgx.editor.getState().doc.tracks.find((t: any) => t.kind === 'subtitle').clips.length === k, n);
}

/** Opacity, colour and position of the words of the subtitle shown. */
async function words(page: Page) {
  return frame(page)
    .locator('.sub .rt-w')
    .evaluateAll((els) => els.map((e) => ({ text: e.textContent, op: +getComputedStyle(e).opacity, color: getComputedStyle(e).color, top: (e as HTMLElement).offsetTop, left: (e as HTMLElement).offsetLeft })));
}

const SRT = '1\n00:00:01,000 --> 00:00:04,000\nnói đến đâu chữ chạy đến đó nhé\n\n2\n00:00:04,500 --> 00:00:08,000\nbác sĩ khuyên cha mẹ nên cho trẻ đi khám sớm khi trẻ sốt cao kéo dài\n';

test.describe('2.4 C — sau thử nghiệm', () => {
  test.use({ deviceScaleFactor: 2 });
  test.setTimeout(3 * 60 * 1000);

  test('phụ đề "Chữ đuổi": nói đến đâu chữ hiện đến đó, ô màu chạy theo từ', async ({ page }) => {
    await page.goto('/?norestore');
    await loadFixture(page);
    await addSrt(page, SRT, 2);
    await page.getByTestId('sub-preset-follow').click();
    expect((await subStyle(page)).preset).toBe('follow');
    await page.waitForFunction(() => (window as any).__pcgx.graphicsPreview.sceneItems === 2);
    // no word chips: the timing does the work
    const cues = await state<any[]>(page, "s => s.doc.tracks.find(t => t.kind === 'subtitle').clips");
    await page.evaluate((id) => (window as any).__pcgx.editor.setState({ selection: { kind: 'subtitle', ids: [id] } }), cues[0].id);
    await expect(page.getByTestId('cue-words')).toHaveCount(0);

    // just after the first word: it is shown (dark text on the green box), the rest not yet
    await seekPreview(page, 1.25);
    let w = await words(page);
    expect(w.map((x) => x.text)).toEqual(['nói', 'đến', 'đâu', 'chữ', 'chạy', 'đến', 'đó', 'nhé']);
    expect(w[0].op).toBe(1);
    expect(w[0].color).toBe('rgb(17, 17, 17)');
    expect(w.slice(2).every((x) => x.op === 0)).toBe(true);
    const cursor = frame(page).locator('.sub-cursor');
    await expect(cursor).toHaveCount(1);
    const c1 = await cursor.evaluate((e) => ({ left: (e as HTMLElement).offsetLeft, width: (e as HTMLElement).offsetWidth, op: +getComputedStyle(e).opacity }));
    expect(c1.op).toBe(1);
    expect(Math.abs(c1.left - w[0].left)).toBeLessThan(40);

    // later: the box is under a later word, the first word is white again
    await seekPreview(page, 2.6);
    w = await words(page);
    const shown = w.filter((x) => x.op > 0.99).length;
    expect(shown).toBeGreaterThan(3);
    expect(shown).toBeLessThan(8);
    expect(w[0].color).toBe('rgb(255, 255, 255)');
    await page.screenshot({ path: 'test-results/v24c2-chu-duoi.png' });
    // the box sits under the word being said (the last one shown), not the first
    const c2 = await cursor.evaluate((e) => ({ left: (e as HTMLElement).offsetLeft, top: (e as HTMLElement).offsetTop }));
    const said = w.reduce((k, x, i) => (x.op > 0 ? i : k), 0);
    expect(said).toBeGreaterThan(1);
    expect(Math.abs(c2.left - w[said].left)).toBeLessThan(40);
    expect(Math.abs(c2.top - w[said].top)).toBeLessThan(40);

    // the end of the cue: every word shown
    await seekPreview(page, 3.9);
    w = await words(page);
    expect(w.every((x) => x.op === 1)).toBe(true);

    // a long cue: lines kept even (no single word alone on the last line)
    await seekPreview(page, 7.9);
    w = await words(page);
    const lines = new Map<number, number>();
    for (const x of w) lines.set(x.top, (lines.get(x.top) ?? 0) + 1);
    const counts = [...lines.values()];
    expect(counts[counts.length - 1]).toBeGreaterThan(1);
    if (counts.length > 1) expect(Math.max(...counts) - Math.min(...counts)).toBeLessThanOrEqual(3);

    // docs screenshot: mid first cue
    mkdirSync(SHOTS, { recursive: true });
    await page.evaluate(() => (window as any).__pcgx.editor.setState({ toasts: [] }));
    await seekPreview(page, 2.6);
    await page.screenshot({ path: `${SHOTS}/27-phu-de-chu-duoi.png` });
  });

  test('"Tránh mặt": đồ họa thêm ở kim phát tự dời khỏi mặt, Ctrl+Z để đặt lại; nút trong tab Thuộc tính', async ({ page }) => {
    await page.goto('/?norestore');
    await loadFixture(page);
    // the real detector loads and runs on the preview frame (MediaPipe, offline)
    const real = await page.evaluate(() => (window as any).__pcgx.faces());
    expect(Array.isArray(real)).toBe(true);
    // a face in the middle of the frame (the fixture has no person)
    await page.evaluate(() => {
      (window as any).__pcgx.faceProbe.override = () => [{ x: 0.36, y: 0.28, w: 0.28, h: 0.42 }];
    });
    await page.evaluate(() => (window as any).__pcgx.engine.seek(2));
    await page.getByTestId('tab-graphic').click();
    await page.getByTestId('tpl-chu').click();
    await page.waitForFunction(() => (window as any).__pcgx.editor.getState().doc.tracks.find((t: any) => t.kind === 'graphic').clips[0]?.params.y !== undefined, null, { timeout: 15_000 });
    const g = (await graphics(page))[0];
    expect(Math.abs(g.params.y - 50)).toBeGreaterThan(10);
    await expect(page.locator('.toast', { hasText: 'không che mặt' })).toBeVisible();
    // one Ctrl+Z → back where the template puts it
    await page.locator('body').click({ position: { x: 5, y: 5 } });
    await undo(page);
    expect((await graphics(page))[0].params.y).toBeUndefined();
    expect(await graphics(page)).toHaveLength(1);

    // the button in the "Vị trí" group
    await page.evaluate((id) => (window as any).__pcgx.editor.setState({ selection: { kind: 'graphic', ids: [id] }, toasts: [] }), g.id);
    await page.getByTestId('prop-tab-graphic').click();
    const btn = page.getByTestId('avoid-face');
    await btn.scrollIntoViewIfNeeded();
    await btn.click();
    await page.waitForFunction(() => (window as any).__pcgx.editor.getState().doc.tracks.find((t: any) => t.kind === 'graphic').clips[0].params.y !== undefined);
    // no face → nothing moves, a clear message
    await page.evaluate(() => {
      const p = (window as any).__pcgx;
      p.faceProbe.override = () => [];
      p.editor.setState({ toasts: [] });
    });
    const before = (await graphics(page))[0].params.y;
    await btn.click();
    await expect(page.locator('.toast', { hasText: 'Không thấy khuôn mặt' })).toBeVisible();
    expect((await graphics(page))[0].params.y).toBe(before);
    // a machine without WebGL → says so (MediaPipe cannot read the picture there)
    await page.evaluate(() => {
      const p = (window as any).__pcgx;
      p.faceProbe.override = () => {
        p.faceProbe.error = 'no-webgl';
        return null;
      };
      p.editor.setState({ toasts: [] });
    });
    await btn.click();
    await expect(page.locator('.toast', { hasText: 'WebGL bị tắt' })).toBeVisible();
    expect((await graphics(page))[0].params.y).toBe(before);
  });

  test('xuất: video gốc 59,94 khung/giây → mặc định 29,97 (nhanh), chọn được "Theo video gốc"', async ({ page }) => {
    await page.goto('/?norestore');
    await loadFixture(page);
    // the fixture is 30 fps: no choice shown
    await page.getByRole('button', { name: 'Xuất video' }).click();
    await expect(page.getByTestId('export-fps-field')).toHaveCount(0);
    await expect(page.getByTestId('export-fps')).toContainText('giữ theo gốc');
    await page.keyboard.press('Escape');
    // pretend the source is 59.94 fps (only the dialog reads it here)
    await page.evaluate(() => {
      const ed = (window as any).__pcgx.editor;
      const d = ed.getState().doc;
      ed.setState({ doc: { ...d, source: { ...d.source, fps: 60000 / 1001 } } });
    });
    await page.getByRole('button', { name: 'Xuất video' }).click();
    await expect(page.getByTestId('export-fps-field')).toBeVisible();
    await expect(page.getByTestId('fps-auto')).toContainText('29,97'.replace(',', '.'));
    await expect(page.getByTestId('export-fps')).toContainText('29.97');
    await page.getByTestId('fps-source').click();
    expect(await state<string>(page, 's => s.doc.exportSettings.fps')).toBe('source');
    await expect(page.getByTestId('export-fps')).toContainText('59.94');
    await page.getByTestId('fps-auto').click();
    expect(await state<string>(page, 's => s.doc.exportSettings.fps')).toBe('auto');
  });

  test('5 bộ phong cách mới: đổi phụ đề và chuyển cảnh theo bộ, tên không bị cắt', async ({ page }) => {
    await page.goto('/?norestore');
    await loadFixture(page);
    await addSrt(page, SRT, 2);
    await page.getByTestId('tab-graphic').click();
    const ids = ['trang-xanh-y-te', 'hong-pastel', 'neon-tim', 'xanh-la-tuoi', 'do-tin-tuc'];
    for (const id of ids) await expect(page.getByTestId(`kit-${id}`)).toBeVisible();
    // names fit their cards
    const clipped = await page.locator('.kit-name').evaluateAll((els) => els.filter((e) => e.scrollWidth > e.clientWidth + 1 || e.scrollHeight > e.clientHeight + 1).map((e) => e.textContent));
    expect(clipped).toEqual([]);

    await page.evaluate(() => (window as any).__pcgx.engine.seek(1.5));
    await page.getByTestId('tpl-thong-bao').click();
    await page.getByTestId('kit-trang-xanh-y-te').click();
    let d = await state<any>(page, 's => s.doc');
    expect(d.styleKit).toBe('trang-xanh-y-te');
    expect(d.theme.titleFont).toBe('Lexend');
    expect(d.tracks.find((t: any) => t.kind === 'subtitle').style).toMatchObject({ preset: 'follow', accent: '#2563EB' });
    await seekPreview(page, 2.2);
    mkdirSync(SHOTS, { recursive: true });
    await page.evaluate(() => {
      (window as any).__pcgx.editor.setState({ toasts: [] });
      document.querySelectorAll('.panel.left, .panel.left *').forEach((e) => ((e as HTMLElement).scrollTop = 0));
    });
    await page.screenshot({ path: `${SHOTS}/28-bo-phong-cach-y-te.png` });

    await page.getByTestId('kit-do-tin-tuc').click();
    d = await state<any>(page, 's => s.doc');
    expect(d.styleKit).toBe('do-tin-tuc');
    expect(d.tracks.find((t: any) => t.kind === 'subtitle').style).toMatchObject({ preset: 'classic', box: true, boxColor: '#D71920' });
    // classic subtitles are drawn on the canvas again
    await page.waitForFunction(() => (window as any).__pcgx.graphicsPreview.sceneItems === 1);
    for (const id of ['hong-pastel', 'neon-tim', 'xanh-la-tuoi']) {
      await page.getByTestId(`kit-${id}`).click();
      expect(await state<string>(page, 's => s.doc.styleKit')).toBe(id);
    }
    await page.screenshot({ path: 'test-results/v24c2-kits.png' });
  });
});
