// 2.3.8: resizable columns, "AI short video" / "AI edit Video" tabs that wrap,
// cleanup with smoothed jump cuts (morph cut in preview and export), the cut
// script and SRT windows applied back to the video, and "AI học phong cách"
// applying the whole style (not only the subtitles).
import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { ffprobe, loadFixture, mockSavePicker, pullSavedFile, state, openStyleLearn } from './helpers';

const ZOOM = resolve('tests/fixtures/zoom_12s.mp4');
const LOGO = resolve('tests/fixtures/logo.png');
const MUSIC = resolve('tests/fixtures/music.mp3');

const timelineEnd = (page: Page) => state<number>(page, 's => s.doc.tracks[0].clips.reduce((m, c) => Math.max(m, c.start + (c.sourceEnd - c.sourceStart) / c.speed), 0)');
const cueTexts = (page: Page) => state<string[]>(page, "s => s.doc.tracks.find(t => t.kind === 'subtitle').clips.map(c => c.text)");

async function drag(page: Page, testId: string, dx: number, dy: number) {
  const b = (await page.getByTestId(testId).boundingBox())!;
  const x = b.x + b.width / 2;
  const y = b.y + b.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + dx / 2, y + dy / 2, { steps: 4 });
  await page.mouse.move(x + dx, y + dy, { steps: 4 });
  await page.mouse.up();
}

async function runCleanup(page: Page) {
  await page.getByTestId('tab-edit').click();
  await page.getByTestId('cleanup-mode-direct').check();
  await page.getByTestId('cleanup-run').click();
  await page.getByTestId('choice-ok').click();
  if (await page.getByTestId('consent-dialog').isVisible().catch(() => false)) await page.getByTestId('consent-accept').click();
  await expect(page.getByTestId('cleanup-log')).toBeVisible({ timeout: 60_000 });
}

test.describe('2.3.8', () => {
  test.setTimeout(8 * 60 * 1000);
  test.beforeEach(async ({ page }) => {
    await mockSavePicker(page);
  });

  test('kéo đổi độ rộng hai cột quanh khung xem trước, tab AI tự xuống hàng không mất chữ', async ({ page }) => {
    await page.goto('/?norestore');
    await page.evaluate(() => localStorage.removeItem('pcgx.layout.v1'));
    await page.reload();
    const left = page.locator('aside.panel.left');
    const right = page.locator('aside.panel.right');
    const center = page.locator('section.center');
    expect(Math.round((await left.boundingBox())!.width)).toBe(300);
    const c0 = (await center.boundingBox())!.width;
    await drag(page, 'resize-left', 120, 0);
    expect(Math.round((await left.boundingBox())!.width)).toBeGreaterThan(410);
    await drag(page, 'resize-right', -100, 0);
    expect(Math.round((await right.boundingBox())!.width)).toBeGreaterThan(380);
    expect((await center.boundingBox())!.width).toBeLessThan(c0 - 200);
    // remembered after a reload
    await page.reload();
    expect(Math.round((await right.boundingBox())!.width)).toBeGreaterThan(380);
    expect(Math.round((await left.boundingBox())!.width)).toBeGreaterThan(410);
    // the preview never gets narrower than its minimum (the other column gives way down to its own minimum)
    await drag(page, 'resize-left', 900, 0);
    expect((await center.boundingBox())!.width).toBeGreaterThanOrEqual(318);
    expect((await right.boundingBox())!.width).toBeGreaterThanOrEqual(218);
    // double-click restores the default
    await page.getByTestId('resize-left').dblclick();
    await page.getByTestId('resize-right').dblclick();
    expect(Math.round((await left.boundingBox())!.width)).toBe(300);
    expect(Math.round((await right.boundingBox())!.width)).toBe(290);
    // timeline height
    const tl = page.locator('.timeline');
    const h0 = (await tl.boundingBox())!.height;
    await drag(page, 'resize-timeline', 0, -80);
    expect((await tl.boundingBox())!.height).toBeGreaterThan(h0 + 60);
    await page.getByTestId('resize-timeline').dblclick();

    // narrow left column: the 5 tabs wrap onto more rows and no label is cut
    await drag(page, 'resize-left', -80, 0);
    expect(Math.round((await left.boundingBox())!.width)).toBeLessThanOrEqual(225);
    await expect(page.getByTestId('tab-short')).toHaveText(/AI short video/);
    await expect(page.getByTestId('tab-edit')).toHaveText(/AI edit Video/);
    const tabs = await page.locator('.panel.left .tabs button').evaluateAll((els) => els.map((e) => ({ cut: e.scrollWidth > e.clientWidth + 1, y: Math.round(e.getBoundingClientRect().top) })));
    expect(tabs.every((t) => !t.cut)).toBe(true);
    expect(new Set(tabs.map((t) => t.y)).size).toBeGreaterThan(1);
    // each tab shows its own tools
    await page.getByTestId('tab-short').click();
    await expect(page.getByTestId('ai-short')).toBeVisible();
    await expect(page.getByTestId('review-step1')).toHaveCount(0);
    await page.getByTestId('tab-edit').click();
    await expect(page.getByTestId('review-step1')).toBeVisible();
    await expect(page.getByTestId('ai-short')).toHaveCount(0);
    await page.screenshot({ path: 'test-results/v238-narrow-tabs.png' });
    await page.getByTestId('resize-left').dblclick();
  });

  test('morph cut chạy bằng WebGL trong trình duyệt (khối dịch chuyển nằm giữa, không bóng đôi)', async ({ page }) => {
    await page.goto('/?norestore');
    const r = await page.evaluate(() => (window as any).__pcgx.morphSelfTest());
    expect(r.gl).toBe(true);
    expect(r.drawn).toBe('morph');
    expect(r.errMorph).toBeLessThan(r.errCross * 0.75);
  });

  test('AI edit Video: làm mượt điểm cắt (morph) ở xem trước và file xuất', async ({ page }) => {
    await page.goto('/?norestore&mockAI=1');
    await page.evaluate(() => (window as any).__pcgx.settings.getState().update({ consent: { elevenlabs: true, google: true } }));
    await loadFixture(page);
    await page.getByTestId('tab-edit').click();
    await expect(page.getByTestId('smooth-kind')).toHaveValue('morph');
    await runCleanup(page);
    const tr = await state<Array<{ k: string; d: number }>>(page, 's => s.doc.tracks[0].clips.filter(c => c.transitionIn).map(c => ({ k: c.transitionIn.kind, d: c.transitionIn.dur }))');
    expect(tr.length).toBeGreaterThanOrEqual(3);
    expect(tr.every((x) => x.k === 'morph' && x.d > 0.05 && x.d <= 0.25)).toBe(true);
    await expect(page.getByTestId('tr-mark').first()).toBeVisible();
    await expect(page.getByTestId('cleanup-summary')).toContainText('Làm mượt');
    // preview: play across a few cuts
    const firstCut = await state<number>(page, 's => s.doc.tracks[0].clips.find(c => c.transitionIn).start');
    await page.evaluate((t) => (window as any).__pcgx.engine.seek(Math.max(0, t - 0.6)), firstCut);
    await page.evaluate(() => (window as any).__pcgx.engine.play());
    await page.waitForTimeout(3500);
    await page.evaluate(() => (window as any).__pcgx.engine.pause());
    const ps = await page.evaluate(() => (window as any).__pcgx.engine.transitionStats());
    expect(ps.morph + ps.dissolve).toBeGreaterThan(0);
    // export: same transitions, same length
    const dur = await timelineEnd(page);
    await page.evaluate(() => (window as any).__pcgx.actions.resetLastExport());
    await page.getByTestId('open-export').click();
    await page.getByTestId('res-720').click();
    await page.getByTestId('start-export').click();
    await page.waitForFunction(() => (window as any).__pcgx.actions.lastExport !== null, null, { timeout: 180_000 });
    const ex = await page.evaluate(() => (window as any).__pcgx.actions.lastExport);
    console.log('export transitions', JSON.stringify(ex.transitions), 'preview', JSON.stringify(ps));
    expect(ex.transitions.morph + ex.transitions.dissolve).toBeGreaterThan(5);
    // WebGL works in the export worker too (no fall-back for lack of it)
    expect(ex.transitions.fallback).toBe(0);
    const file = await pullSavedFile(page, 'v238-morph.mp4');
    expect(Math.abs(ffprobe(file).duration - dur)).toBeLessThan(0.25);
    // switch to alternate framing: transitions go, every other piece zoomed
    await page.getByTestId('smooth-kind').selectOption('zoom-alt');
    await page.getByTestId('smooth-apply').click();
    const z = await state<Array<number>>(page, 's => s.doc.tracks[0].clips.map(c => c.fx ? c.fx.zoomFrom : 1)');
    expect(z.filter((v) => v > 1.1).length).toBeGreaterThanOrEqual(2);
    expect(await state<number>(page, 's => s.doc.tracks[0].clips.filter(c => c.transitionIn).length')).toBe(0);
  });

  test('Tóm tắt kịch bản cắt và Phụ đề sau cắt: sửa, hỏi áp dụng, cắt lại video và phụ đề', async ({ page }) => {
    await page.goto('/?norestore&mockAI=1');
    await page.evaluate(() => (window as any).__pcgx.settings.getState().update({ consent: { elevenlabs: true, google: true } }));
    await loadFixture(page);
    await runCleanup(page);
    const d0 = await timelineEnd(page);
    expect((await cueTexts(page)).join(' ')).toContain('Cảm ơn các bạn đã xem.');

    // ---- cut script ----
    await page.getByTestId('open-script').click();
    const box = page.getByTestId('cut-text');
    const script = await box.inputValue();
    expect(script).toContain('TÓM TẮT KỊCH BẢN CẮT');
    expect(script).toContain('Chủ đề: Bài học giữ ấm cho trẻ');
    expect(script).toMatch(/\[ĐOẠN 1 – Mở đầu \| Nguồn: \d\d:\d\d\.\d\d - \d\d:\d\d\.\d\d\]/);
    expect(script).toContain('Bài học đầu tiên');
    expect(script).toMatch(/\[CẮT BỎ \| Nguồn: .* \| Nói lại/);
    // read-only until "Sửa nội dung"
    await expect(page.getByTestId('cut-update')).toBeDisabled();
    await page.getByTestId('cut-edit').click();
    await box.fill(script.replace(/^Cảm ơn các bạn đã xem\.\n/m, ''));
    await page.getByTestId('cut-update').click();
    await expect(page.getByTestId('cut-apply-dialog')).toContainText('Bạn có muốn áp dụng cập nhật vào video đang dựng không?');
    // "Chưa, sửa tiếp" keeps the window and the video
    await page.getByTestId('choice-no').click();
    await expect(page.getByTestId('script-dialog')).toBeVisible();
    expect(await timelineEnd(page)).toBeCloseTo(d0, 3);
    await page.getByTestId('cut-update').click();
    await page.getByTestId('choice-yes').click();
    await expect(page.getByTestId('script-dialog')).toHaveCount(0);
    const d1 = await timelineEnd(page);
    expect(d1).toBeLessThan(d0 - 1.2);
    expect((await cueTexts(page)).join(' ')).not.toContain('Cảm ơn');
    expect((await cueTexts(page)).join(' ')).toContain('giữ ấm cho trẻ');

    // ---- subtitles after the cut ----
    await page.getByTestId('open-srt').click();
    const srt = await page.getByTestId('cut-text').inputValue();
    expect(srt).toMatch(/^1\n00:00:0\d,\d{3} --> 00:00:0\d,\d{3}\n/);
    const blocks = srt.trim().split(/\n\n/);
    expect(blocks.length).toBeGreaterThanOrEqual(3);
    // change the text of block 1, delete block 2 (its speech is cut out too)
    const b1 = blocks[0].split('\n');
    b1[2] = 'Xin chào các bạn thân mến!';
    const deleted = blocks[1].split('\n').slice(2).join(' ');
    const edited = [b1.join('\n'), ...blocks.slice(2)].join('\n\n') + '\n';
    await page.getByTestId('cut-edit').click();
    await page.getByTestId('cut-text').fill(edited);
    await page.getByTestId('cut-update').click();
    await page.getByTestId('choice-yes').click();
    await expect(page.getByTestId('srt-dialog')).toHaveCount(0);
    const texts = await cueTexts(page);
    expect(texts[0]).toBe('Xin chào các bạn thân mến!');
    expect(texts.join(' ')).not.toContain(deleted);
    expect(await timelineEnd(page)).toBeLessThan(d1 - 0.5);
    // one undo step brings the subtitles and the video back
    await page.keyboard.press('Control+z');
    expect(await timelineEnd(page)).toBeCloseTo(d1, 3);
    await page.screenshot({ path: 'test-results/v238-cut-script.png' });
  });

  test('AI học phong cách: áp dụng zoom, phụ đề, B-roll, nhạc vào video đang dựng (không còn nhịp cắt)', async ({ page }) => {
    await page.goto('/?norestore&mockAI=1');
    await page.evaluate(() => (window as any).__pcgx.settings.getState().update({ consent: { elevenlabs: true, google: true } }));
    await loadFixture(page);
    // library: one picture, one song
    await page.getByTestId('tab-image').click();
    await page.setInputFiles('[data-testid=image-input]', LOGO);
    await page.getByTestId('tab-audio').click();
    await page.setInputFiles('[data-testid=audio-input]', MUSIC);
    await page.waitForFunction(() => (window as any).__pcgx.editor.getState().doc.assets.length === 2, null, { timeout: 30_000 });
    // a project with subtitles (to see them re-split): run the cleanup first
    await runCleanup(page);
    const cuesBefore = (await cueTexts(page)).length;

    await openStyleLearn(page);
    await page.getByTestId('style-name').fill('Zoom nhanh');
    await page.setInputFiles('[data-testid=style-file-input]', ZOOM);
    await expect(page.getByTestId('style-result')).toBeVisible({ timeout: 180_000 });
    await expect(page.getByTestId('style-apply-box')).toBeVisible();
    await expect(page.getByTestId('style-opt-zoom')).toBeChecked();
    await expect(page.getByTestId('style-opt-subtitles')).toBeChecked();
    const clipsBefore = await state<number>(page, 's => s.doc.tracks[0].clips.length');
    await page.getByTestId('style-apply').click();
    const report = await page.getByTestId('toast-success').filter({ hasText: 'Đã áp dụng phong cách' }).last().innerText();
    expect(report).toContain('Zoom');
    expect(report).toContain('Phụ đề');
    expect(report).not.toContain('Nhịp cắt');
    // 2.4 E (việc 0): no extra cuts at the reference's shot length
    expect(await state<number>(page, 's => s.doc.tracks[0].clips.length')).toBe(clipsBefore);
    expect(await state<number>(page, 's => s.doc.tracks[0].clips.filter(c => c.fx && c.fx.auto === "style").length')).toBeGreaterThan(0);
    const st = await state<{ posY: number; size: number; wordsPerLine?: number }>(page, "s => s.doc.tracks.find(t => t.kind === 'subtitle').style");
    expect(st.posY).toBeCloseTo(0.72, 2);
    expect(st.wordsPerLine).toBe(4);
    expect(st.size).toBeLessThan(0.06);
    expect((await cueTexts(page)).length).toBeGreaterThanOrEqual(cuesBefore);
    expect((await cueTexts(page)).every((t) => t.split(/\s+/).length <= 8)).toBe(true);
    // saved formula (2.4 E: version 3, with the style kit) has the transitions measured
    await page.getByTestId('style-save').click();
    await expect(page.getByTestId('toast-success').last()).toContainText('.style.json');
    const saved = await pullSavedFile(page, 'zoom-nhanh.style.json');
    const j = JSON.parse(readFileSync(saved, 'utf8'));
    expect(j.version).toBe(3);
    expect(j.kit?.colors?.bg).toMatch(/^#[0-9A-F]{6}$/);
    expect(j.transitions).toBeTruthy();
    expect(j.motion.zoomIns + j.motion.zoomOuts).toBeGreaterThan(0);
    await page.screenshot({ path: 'test-results/v238-style-apply.png' });
    // one undo removes everything the style added
    await page.keyboard.press('Escape');
    await page.keyboard.press('Control+z');
    expect(await state<number>(page, 's => s.doc.tracks[0].clips.filter(c => c.fx && c.fx.auto === "style").length')).toBe(0);
  });
});
