// 2.2.5: analysis only on demand, "Dự án mới", green auto-subtitle button,
// image layers (rows), subtitles following clip edits, AI options (no speech,
// keep order, "i" popup of Phân tích sâu).
import { expect, test, type Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { loadFixture, mockSavePicker, OUT_DIR, pullSavedFile, state } from './helpers';

const RED = resolve('tests/fixtures/logo.png');
const BLUE = resolve('tests/fixtures/logo2.png');

async function splitAt(page: Page, times: number[]) {
  for (const t of times) {
    await page.evaluate((x) => (window as any).__pcgx.engine.seek(x), t);
    await page.keyboard.press('s');
  }
}

function pixel(file: string, t: number, x: number, y: number): number[] {
  const ex = x - (x % 2);
  const ey = y - (y % 2);
  const buf = execFileSync('ffmpeg', ['-v', 'error', '-ss', String(t), '-i', file, '-frames:v', '1', '-vf', `crop=2:2:${ex}:${ey}`, '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-']);
  return Array.from(buf.subarray(0, 3));
}

const imageRows = (page: Page) => state<Record<string, number>>(page, "s => Object.fromEntries(s.doc.tracks.find(t => t.kind === 'image').clips.map(c => [s.doc.assets.find(a => a.id === c.assetId).name, c.row]))");

test.describe('2.2.5', () => {
  test.setTimeout(8 * 60 * 1000);
  test.beforeEach(async ({ page }) => {
    await mockSavePicker(page);
  });

  test('nạp video không tự phân tích; nút Chạy phân tích video, dừng; Chuyển Short hỏi phân tích trước', async ({ page }) => {
    await page.goto('/?norestore');
    await loadFixture(page);
    await page.waitForTimeout(500);
    expect(await state<unknown>(page, 's => s.analysis ?? null')).toBeNull();
    expect(await state<number>(page, 's => s.tasks.length')).toBe(0);
    await expect(page.getByTestId('run-analysis')).toHaveText(/Chạy phân tích video/);
    await expect(page.getByTestId('speech-info')).toHaveText('Chưa phân tích');
    // the button is the prominent accent colour
    const bg = await page.getByTestId('run-analysis').evaluate((el) => getComputedStyle(el).backgroundColor);
    expect(bg).toBe('rgb(34, 211, 197)');

    // manual short without analysis → choice; "run without analysis" works offline
    await page.getByTestId('tab-short').click(); // 2.3.6: Chuyển Short has its own tab
    await page.getByTestId('manual-short').click();
    await expect(page.getByTestId('analysis-choice')).toBeVisible();
    await page.getByTestId('choice-skip').click();
    await expect(page.locator('[data-testid=clip][data-origin=auto]').first()).toBeVisible();
    expect(await state<unknown>(page, 's => s.analysis ?? null')).toBeNull();

    // start, then stop the analysis
    await page.getByTestId('tab-video').click();
    await page.getByTestId('run-analysis').click();
    await page.waitForFunction(() => (window as any).__pcgx.editor.getState().tasks.some((t: any) => t.label === 'Đang phân tích video…'));
    await expect(page.getByTestId('run-analysis')).toBeDisabled();
    await expect(page.getByTestId('run-analysis')).toContainText('Đang phân tích');
    await page.getByTestId('stop-analysis').click();
    expect(await state<number>(page, 's => s.tasks.length')).toBe(0);
    await expect(page.getByTestId('run-analysis')).toBeEnabled();

    // "Phân tích rồi chạy" starts the analysis; cancelling it does not run the short
    await page.getByTestId('tab-short').click();
    await page.getByTestId('manual-short').click();
    await page.getByTestId('choice-analyse').click();
    await page.waitForFunction(() => (window as any).__pcgx.editor.getState().tasks.some((t: any) => t.label === 'Đang phân tích video…'));
    await page.getByTestId('tab-video').click();
    await page.getByTestId('stop-analysis').click();
    await expect(page.getByTestId('toast-info').last()).toContainText('chưa chạy');
  });

  test('nút Dự án mới: hỏi lưu khi có thay đổi, Hủy giữ nguyên, Không lưu thì về dự án trống', async ({ page }) => {
    await page.goto('/?norestore');
    await loadFixture(page);
    await splitAt(page, [10]);
    // right of "Lưu" in the top bar
    const save = await page.getByRole('button', { name: 'Lưu', exact: true }).boundingBox();
    const fresh = await page.getByTestId('new-project').boundingBox();
    expect(fresh!.x).toBeGreaterThan(save!.x);
    expect(Math.abs(fresh!.y - save!.y)).toBeLessThan(4);

    await page.getByTestId('new-project').click();
    await expect(page.getByTestId('new-project-dialog')).toContainText('chưa lưu');
    await page.getByTestId('choice-cancel').click();
    expect(await state<number>(page, 's => s.doc.tracks[0].clips.length')).toBe(2);

    await page.getByTestId('new-project').click();
    await page.getByTestId('choice-discard').click();
    expect(await state<string>(page, 's => s.sourceStatus')).toBe('none');
    expect(await state<number>(page, 's => s.doc.tracks[0].clips.length')).toBe(0);
    expect(await state<string>(page, 's => s.doc.name')).toBe('Dự án mới');
    expect(await state<boolean>(page, 's => s.dirty')).toBe(false);
    expect(await state<number>(page, 's => s.history.past.length')).toBe(0);
    await expect(page.getByTestId('source-info')).toHaveCount(0);
    await expect(page.getByTestId('run-analysis')).toHaveCount(0);
    // a fresh project starts without a question
    await page.getByTestId('new-project').click();
    await expect(page.getByTestId('new-project-dialog')).toHaveCount(0);
    // and the next video loads normally
    await loadFixture(page);
    expect(await state<number>(page, 's => s.doc.tracks[0].clips.length')).toBe(1);
  });

  test('nút Tạo phụ đề tự động AI chữ xanh; phụ đề đi theo khi xóa/kéo/đổi tốc độ đoạn', async ({ page }) => {
    await page.goto('/?norestore&mockAI=1');
    await loadFixture(page);
    const color = await page.getByTestId('auto-subtitles').evaluate((el) => getComputedStyle(el).color);
    expect(color).toBe('rgb(34, 211, 197)');
    await page.getByTestId('magnet').click(); // ripple edits (2.3.6: "Hút dính" is off by default)

    await splitAt(page, [10, 20]); // [0,10] [10,20] [20,180]
    mkdirSync(OUT_DIR, { recursive: true });
    const srtPath = resolve(OUT_DIR, 'follow.srt');
    writeFileSync(srtPath, '1\n00:00:12,000 --> 00:00:14,000\nTrong đoạn 2\n\n2\n00:00:22,000 --> 00:00:23,000\nTrong đoạn 3\n');
    await page.getByTestId('prop-tab-subtitle').click(); // 2.3.6: subtitle tools live in the Phụ đề tab
    await page.setInputFiles('[data-testid=srt-input] >> nth=0', srtPath);
    await expect(page.getByTestId('subtitle-item')).toHaveCount(2);
    const cues = () => state<Array<[string, number, number]>>(page, "s => s.doc.tracks.find(t => t.kind === 'subtitle').clips.map(c => [c.text, c.start, c.end])");

    // delete the first clip: both cues move 10 s earlier
    await page.getByTestId('clip').first().click();
    await page.keyboard.press('Delete');
    expect(await cues()).toEqual([
      ['Trong đoạn 2', 2, 4],
      ['Trong đoạn 3', 12, 13],
    ]);
    // 2× on the first remaining clip: its cue is squeezed, the next one moves
    await page.getByTestId('clip').first().click();
    await page.getByTestId('speed-2').click();
    expect(await cues()).toEqual([
      ['Trong đoạn 2', 1, 2],
      ['Trong đoạn 3', 7, 8],
    ]);
    // drag the long clip before the short one: cues follow their clip
    const clips = page.getByTestId('clip');
    const a = (await clips.nth(0).boundingBox())!;
    const b = (await clips.nth(1).boundingBox())!;
    await page.mouse.move(b.x + 20, b.y + b.height / 2);
    await page.mouse.down();
    await page.mouse.move(b.x + 10, b.y + b.height / 2, { steps: 3 });
    await page.mouse.move(a.x + 2, a.y + a.height / 2, { steps: 8 });
    await page.mouse.up();
    expect(await state<number[]>(page, 's => s.doc.tracks[0].clips.map(c => c.sourceStart)')).toEqual([20, 10]);
    expect(await cues()).toEqual([
      ['Trong đoạn 3', 2, 3],
      ['Trong đoạn 2', 161, 162],
    ]);
    // undo restores the previous positions
    await page.keyboard.press('Control+z');
    expect(await cues()).toEqual([
      ['Trong đoạn 2', 1, 2],
      ['Trong đoạn 3', 7, 8],
    ]);
  });

  test('làn Ảnh nhiều lớp: ảnh trùng thời gian tự sang lớp mới, kéo đổi lớp, lớp trên đè lớp dưới khi xuất', async ({ page }) => {
    await page.goto('/?norestore');
    await loadFixture(page);
    // keep a 3 s timeline
    await splitAt(page, [3]);
    await page.getByTestId('clip').nth(1).click();
    await page.keyboard.press('Delete');
    await page.evaluate(() => (window as any).__pcgx.engine.seek(0));
    await page.getByTestId('tab-image').click();
    await page.setInputFiles('[data-testid=image-input]', [RED, BLUE]);
    await expect(page.getByTestId('asset')).toHaveCount(2);
    const lane = page.getByTestId('image-lane');
    const h1 = (await lane.boundingBox())!.height;
    await page.getByTestId('asset-add').nth(0).click();
    await page.getByTestId('asset-add').nth(1).click();
    // same time, same place: the second picture goes to a new row on top
    expect(await imageRows(page)).toEqual({ 'logo.png': 0, 'logo2.png': 1 });
    await expect(page.getByTestId('image-item')).toHaveCount(2);
    const h2 = (await lane.boundingBox())!.height;
    expect(h2).toBeGreaterThan(h1 + 40); // 2 rows in use + 1 empty row
    // 2.4 D: the "Tiếng hiệu ứng" lane pushes the picture lane to the bottom edge
    await lane.scrollIntoViewIfNeeded();
    const red = page.locator('[data-testid=image-item][data-row="0"]');
    const blue = page.locator('[data-testid=image-item][data-row="1"]');
    const rb = (await red.boundingBox())!;
    const bb = (await blue.boundingBox())!;
    expect(bb.y).toBeLessThan(rb.y); // higher row drawn above in the lane
    await page.screenshot({ path: 'test-results/v225-image-rows.png' });

    // drag the red picture two rows up (into the empty row on top)
    await page.mouse.move(rb.x + rb.width / 2, rb.y + rb.height / 2);
    await page.mouse.down();
    await page.mouse.move(rb.x + rb.width / 2, rb.y + rb.height / 2 - 30, { steps: 4 });
    await page.mouse.move(rb.x + rb.width / 2, rb.y + rb.height / 2 - 54, { steps: 4 });
    await page.mouse.up();
    expect(await imageRows(page)).toEqual({ 'logo.png': 2, 'logo2.png': 1 });

    // panel buttons: down → row 1 is busy at that time, so it goes to row 0; up → row 2
    await page.locator('[data-testid=image-item][data-row="2"]').click();
    await expect(page.getByTestId('image-layer')).toContainText('Lớp: 3');
    await page.getByTestId('image-layer-down').click();
    expect(await imageRows(page)).toEqual({ 'logo.png': 0, 'logo2.png': 1 });
    await page.getByTestId('image-layer-up').click();
    expect(await imageRows(page)).toEqual({ 'logo.png': 2, 'logo2.png': 1 });

    // export: the red picture (top row) covers the blue one
    await page.evaluate(() => ((window as any).__pcgx.actions.lastExport = null));
    await page.getByTestId('open-export').click();
    await page.getByTestId('res-1080').click();
    await page.getByTestId('start-export').click();
    await page.waitForFunction(() => (window as any).__pcgx.actions.lastExport !== null, null, { timeout: 180_000 });
    const out = await pullSavedFile(page, 'v225_image_layers.mp4');
    const [r, g, b] = pixel(out, 1, Math.round(0.8 * 1080), Math.round(0.12 * 1920));
    expect(r).toBeGreaterThan(180);
    expect(g).toBeLessThan(90);
    expect(b).toBeLessThan(90);
  });

  test('Tùy chọn AI: video không lời không gửi ElevenLabs, giữ thứ tự khi không cho đảo, popup "i" Phân tích sâu', async ({ page }) => {
    await page.goto('/?norestore&mockAI=1');
    await loadFixture(page);
    await page.evaluate(() => {
      const s = (window as any).__pcgx.settings.getState();
      s.setKey('elevenlabs', 'sk_test_fake');
      s.update({ consent: { elevenlabs: false, google: false } });
    });
    await page.getByTestId('tab-short').click(); // 2.3.6: Chuyển Short has its own tab
    await page.getByText('Tùy chọn AI').click();
    await page.getByTestId('deep-info').click();
    await expect(page.getByTestId('deep-info-popup')).toContainText('nhánh không lời');
    await expect(page.getByTestId('deep-info-popup')).toContainText('360p');
    await page.getByRole('button', { name: 'Đã hiểu' }).click();
    await expect(page.getByTestId('deep-info-popup')).toHaveCount(0);
    expect(await state<boolean>(page, 's => s.doc.short.deepAnalysis')).toBe(false); // the popup does not toggle the box

    await page.getByTestId('ai-nospeech').check();
    await expect(page.getByTestId('ai-reorder')).not.toBeChecked();
    await page.getByTestId('ai-short').click();
    await page.getByTestId('choice-skip').click();
    await expect(page.getByTestId('consent-dialog')).toBeVisible();
    await expect(page.getByTestId('consent-dialog')).not.toContainText('ElevenLabs');
    await expect(page.getByTestId('consent-dialog')).toContainText('nhánh video không lời');
    await page.getByTestId('consent-accept').click();
    await expect(page.getByTestId('ai-option').first()).toBeVisible();
    expect(await state<unknown>(page, 's => s.transcript ?? null')).toBeNull();
    const segs = await state<number[][][]>(page, 's => s.doc.aiOptions.map(o => o.segments.map(x => [x.start, x.end]))');
    for (const o of segs) for (let i = 1; i < o.length; i++) expect(o[i][0]).toBeGreaterThanOrEqual(o[i - 1][1] - 1e-6);
  });
});
