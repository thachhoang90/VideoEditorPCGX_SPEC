// 2.3.6: free video lane (gaps, "Hút dính" off by default), pictures on the
// video lane, original audio dragged away from its picture, groups (Ctrl+G),
// properties tabs, "Tối ưu video có thoại", "AI học phong cách", user guide.
import { expect, test, type Page } from '@playwright/test';
import { execFileSync, spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { ffprobe, loadFixture, mockSavePicker, pullSavedFile, state, openStyleLearn } from './helpers';

// the author line follows package.json (the version is chosen by the owner)
const AUTHOR_LINE = `V${JSON.parse(readFileSync(resolve('package.json'), 'utf8')).version} by ThachHoang`;
const BLUE = resolve('tests/fixtures/logo2.png');
const RED = resolve('tests/fixtures/logo.png');
const ZOOM = resolve('tests/fixtures/zoom_12s.mp4');

async function splitAt(page: Page, times: number[]) {
  for (const t of times) {
    await page.evaluate((x) => (window as any).__pcgx.engine.seek(x), t);
    await page.keyboard.press('s');
  }
}

async function exportNow(page: Page, name: string): Promise<string> {
  await page.evaluate(() => (window as any).__pcgx.actions.resetLastExport());
  await page.getByTestId('open-export').click();
  await page.getByTestId('res-1080').click();
  await page.getByTestId('start-export').click();
  await page.waitForFunction(() => (window as any).__pcgx.actions.lastExport !== null, null, { timeout: 180_000 });
  return pullSavedFile(page, name);
}

function pixel(file: string, t: number, x: number, y: number): number[] {
  const buf = execFileSync('ffmpeg', ['-v', 'error', '-ss', String(t), '-i', file, '-frames:v', '1', '-vf', `crop=2:2:${x - (x % 2)}:${y - (y % 2)}`, '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-']);
  return Array.from(buf.subarray(0, 3));
}

function maxVolumeDb(file: string, from: number, len: number): number {
  const r = spawnSync('ffmpeg', ['-hide_banner', '-ss', String(from), '-t', String(len), '-i', file, '-af', 'volumedetect', '-vn', '-f', 'null', '-']);
  const m = /max_volume: (-?[\d.]+|-inf) dB/.exec(r.stderr.toString());
  return !m || m[1] === '-inf' ? -120 : Number(m[1]);
}

const clips = (page: Page) => state<Array<{ id: string; start: number; s: number; e: number; kind?: string; off?: number; g?: string }>>(page, 's => s.doc.tracks[0].clips.map(c => ({ id: c.id, start: Math.round(c.start * 100) / 100, s: c.sourceStart, e: c.sourceEnd, kind: c.kind, off: c.audioOffset, g: c.groupId }))');

async function setRange(page: Page, testId: string, value: string) {
  await page.evaluate(
    ([id, v]) => {
      const el = document.querySelector(`[data-testid=${id}]`) as HTMLInputElement;
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
      setter.call(el, v);
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
    },
    [testId, value],
  );
}

test.describe('2.3.6', () => {
  test.setTimeout(8 * 60 * 1000);
  test.beforeEach(async ({ page }) => {
    await mockSavePicker(page);
  });

  test('làn video tự do: kéo tạo khoảng trống (xuất ra màn đen), ảnh chèn giữa video, bật Hút dính dồn lại', async ({ page }) => {
    await page.goto('/?norestore');
    await loadFixture(page);
    await expect(page.getByTestId('magnet')).toHaveAttribute('aria-pressed', 'false');
    // keep [0,4] and [4,8]
    await splitAt(page, [4, 8]);
    await page.getByTestId('clip').nth(2).click();
    await page.keyboard.press('Delete');
    // Hút dính off: deleting left nothing to close, drag the 2nd clip 3 s to the right
    await page.evaluate(() => (window as any).__pcgx.editor.setState({ pxPerSec: 40 }));
    const b = (await page.getByTestId('clip').nth(1).boundingBox())!;
    await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
    await page.mouse.down();
    await page.mouse.move(b.x + b.width / 2 + 40, b.y + b.height / 2, { steps: 4 });
    await page.mouse.move(b.x + b.width / 2 + 120, b.y + b.height / 2, { steps: 6 });
    await page.mouse.up();
    const c1 = await clips(page);
    expect(c1.map((c) => c.start)).toEqual([0, 7]);
    expect(await state<number>(page, "s => s.doc.tracks[0].clips.reduce((m, c) => Math.max(m, c.start + (c.sourceEnd - c.sourceStart) / c.speed), 0)")).toBeCloseTo(11, 3);
    // a picture inserted in the gap at 4.5 s (3 s, fit + blurred background)
    await page.evaluate(() => (window as any).__pcgx.engine.seek(4.5));
    await page.getByTestId('tab-image').click();
    await page.setInputFiles('[data-testid=image-input]', BLUE);
    await page.getByTestId('asset').first().waitFor();
    await page.getByTestId('asset-insert-main').click();
    const c2 = await clips(page);
    expect(c2.map((c) => [c.kind ?? 'video', c.start])).toEqual([
      ['video', 0],
      ['image', 4.5],
      ['video', 7.5],
    ]);
    await expect(page.locator('[data-testid=clip][data-kind=image]')).toHaveCount(1);
    const out = await exportNow(page, 'v236_gap_image.mp4');
    const p = ffprobe(out);
    expect(Math.abs(p.duration - 11.5)).toBeLessThanOrEqual(0.3);
    // gap 4.0–4.5 → black; picture 4.5–7.5 → blue in the middle of the frame
    const gap = pixel(out, 4.25, 540, 960);
    expect(Math.max(...gap)).toBeLessThan(25);
    const [r, g, bl] = pixel(out, 6, 540, 960);
    expect(bl).toBeGreaterThan(180);
    expect(r).toBeLessThan(90);
    expect(g).toBeLessThan(110);
    // "Hút dính" on closes the gaps
    await page.getByTestId('magnet').click();
    expect((await clips(page)).map((c) => c.start)).toEqual([0, 4, 7]);
    await page.keyboard.press('Control+z');
    expect((await clips(page)).map((c) => c.start)).toEqual([0, 4.5, 7.5]);
  });

  test('kéo tách âm thanh gốc khỏi hình: khoảng lặng ở chỗ cũ, tab Âm thanh gắn lại được', async ({ page }) => {
    await page.goto('/?norestore');
    await loadFixture(page);
    await page.getByTestId('magnet').click();
    await splitAt(page, [10]);
    await page.getByTestId('clip').nth(1).click();
    await page.keyboard.press('Delete');
    await page.getByTestId('magnet').click();
    await page.evaluate(() => (window as any).__pcgx.editor.setState({ pxPerSec: 40 }));
    // drag the audio segment 4 s (160 px) to the right
    const a = (await page.getByTestId('audio-seg').first().boundingBox())!;
    await page.mouse.move(a.x + 30, a.y + a.height / 2);
    await page.mouse.down();
    await page.mouse.move(a.x + 60, a.y + a.height / 2, { steps: 4 });
    await page.mouse.move(a.x + 190, a.y + a.height / 2, { steps: 6 });
    await page.mouse.up();
    const off = (await clips(page))[0].off ?? 0;
    expect(off).toBeGreaterThan(3.8);
    expect(off).toBeLessThan(4.2);
    await expect(page.getByTestId('audio-seg').first()).toHaveClass(/detached/);
    // the Âm thanh tab follows the selection; set an exact offset
    await expect(page.getByTestId('prop-tab-audio')).toHaveAttribute('aria-selected', 'true');
    await page.getByTestId('audio-offset').fill('4');
    await page.getByTestId('audio-offset').press('Enter');
    expect((await clips(page))[0].off).toBe(4);
    const out = await exportNow(page, 'v236_audio_offset.mp4');
    expect(Math.abs(ffprobe(out).duration - 10)).toBeLessThanOrEqual(0.3);
    // first 4 s: silence (the sound was moved away); later: the beeps
    expect(maxVolumeDb(out, 0.2, 3.5)).toBeLessThan(-50);
    expect(maxVolumeDb(out, 5, 4)).toBeGreaterThan(-30);
    await page.getByTestId('audio-reattach').click();
    expect((await clips(page))[0].off).toBeUndefined();
  });

  test('nhóm Ctrl+G trên nhiều làn: bấm một mục chọn cả nhóm, kéo cùng nhau, xóa cùng nhau, bỏ nhóm', async ({ page }) => {
    await page.goto('/?norestore');
    await loadFixture(page);
    await splitAt(page, [5]);
    await page.evaluate(() => (window as any).__pcgx.editor.setState({ pxPerSec: 30 }));
    await page.evaluate(() => (window as any).__pcgx.engine.seek(6));
    await page.getByTestId('tab-image').click();
    await page.setInputFiles('[data-testid=image-input]', RED);
    await page.getByTestId('asset').first().waitFor();
    await page.getByTestId('asset-add').click(); // overlay at 6–9 s
    // select the 2nd video clip, then Ctrl+click the picture on the image lane
    await page.getByTestId('clip').nth(1).click({ position: { x: 300, y: 20 } });
    await page.getByTestId('image-item').first().click({ modifiers: ['Control'] });
    await expect(page.getByTestId('sel-count')).toContainText('2 mục (nhiều làn)');
    await page.keyboard.press('Control+g');
    const g = (await clips(page))[1].g;
    expect(g).toBeTruthy();
    expect(await state<string>(page, "s => s.doc.tracks.find(t => t.kind === 'image').clips[0].groupId")).toBe(g);
    // a plain click on the picture selects the whole group
    await page.getByTestId('clip').nth(0).click();
    await page.getByTestId('image-item').first().click();
    await expect(page.getByTestId('sel-count')).toContainText('2 mục');
    // drag the picture 1 s (30 px) right: the video clip moves too
    const before = await state<number>(page, "s => s.doc.tracks.find(t => t.kind === 'image').clips[0].start");
    const ib = (await page.getByTestId('image-item').first().boundingBox())!;
    await page.mouse.move(ib.x + 10, ib.y + ib.height / 2);
    await page.mouse.down();
    await page.mouse.move(ib.x + 20, ib.y + ib.height / 2, { steps: 3 });
    await page.mouse.move(ib.x + 40, ib.y + ib.height / 2, { steps: 4 });
    await page.mouse.up();
    const after = await state<number>(page, "s => s.doc.tracks.find(t => t.kind === 'image').clips[0].start");
    const moved = after - before;
    expect(moved).toBeGreaterThan(0.8);
    expect((await clips(page))[1].start).toBeCloseTo(5 + moved, 2);
    // ungroup, then delete only the picture
    await page.keyboard.press('Control+Shift+g');
    expect((await clips(page))[1].g).toBeUndefined();
    await page.getByTestId('image-item').first().click();
    await page.keyboard.press('Delete');
    expect(await state<number>(page, "s => s.doc.tracks.find(t => t.kind === 'image').clips.length")).toBe(0);
    expect((await clips(page)).length).toBe(2);
  });

  test('cột Thuộc tính chia tab: tỷ lệ, lật ngang, màu; tab tự chuyển theo mục chọn', async ({ page }) => {
    await page.goto('/?norestore');
    await loadFixture(page);
    await page.getByTestId('clip').first().click();
    await expect(page.getByTestId('prop-tab-video')).toHaveAttribute('aria-selected', 'true');
    await page.getByTestId('scale-input').fill('150');
    await page.getByTestId('scale-input').press('Enter');
    await page.getByTestId('flip-h').check();
    await setRange(page, 'adj-brightness', '1.3');
    const c = await state<{ zoom: number; flip: boolean; adj: { brightness: number } }>(page, 's => { const c = s.doc.tracks[0].clips[0]; return { zoom: c.crop.zoom, flip: c.flipH, adj: c.adjust }; }');
    expect(c.zoom).toBe(1.5);
    expect(c.flip).toBe(true);
    expect(c.adj.brightness).toBeCloseTo(1.3, 2);
    await page.getByTestId('pos-x').fill('20');
    await page.getByTestId('pos-x').press('Enter');
    expect(await state<number>(page, 's => s.doc.tracks[0].clips[0].crop.keyframes[0].x')).toBeCloseTo(0.2, 3);
    await page.getByTestId('audio-seg').first().click();
    await expect(page.getByTestId('prop-tab-audio')).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByTestId('audio-editor')).toBeVisible();
    await page.getByTestId('prop-tab-subtitle').click();
    await expect(page.getByTestId('import-srt')).toBeVisible();
  });

  test('Tối ưu video có thoại (provider giả): hỏi xác nhận, Hủy không đổi gì, chạy thì cắt và ghi nhật ký', async ({ page }) => {
    await page.goto('/?norestore&mockAI=1');
    await page.evaluate(() => (window as any).__pcgx.settings.getState().update({ consent: { elevenlabs: false, google: false } }));
    await loadFixture(page);
    // 2.3.8: the button has its own tab "AI edit Video" (Chuyển Short stays in "AI short video")
    await page.getByTestId('tab-edit').click();
    await expect(page.getByTestId('ai-short')).toHaveCount(0);
    // 2.4.x: the default is the review in two steps; this test is about "Cắt luôn, không duyệt"
    await page.getByTestId('cleanup-mode-direct').check();
    await page.getByTestId('cleanup-run').click();
    await expect(page.getByTestId('cleanup-dialog')).toContainText('Xác nhận tối ưu video');
    await page.getByTestId('choice-cancel').click();
    expect((await clips(page)).length).toBe(1);
    await page.getByTestId('cleanup-run').click();
    await page.getByTestId('choice-ok').click();
    await expect(page.getByTestId('consent-dialog')).toContainText('ElevenLabs');
    await page.getByTestId('consent-accept').click();
    await expect(page.getByTestId('cleanup-log')).toBeVisible();
    const reasons = await page.locator('[data-testid=cleanup-row]').evaluateAll((els) => els.map((e) => e.getAttribute('data-reason')));
    for (const r of ['silence', 'filler', 'repeat', 'retake']) expect(reasons).toContain(r);
    await expect(page.locator('[data-testid=cleanup-row][data-reason=filler]')).toContainText('ừm');
    await expect(page.locator('[data-testid=cleanup-row][data-reason=retake]')).toContainText('Bài học đầu tiên');
    // the kept speech: 4 + 5 (one "hôm nay") + 9 + 6 words ≈ 9–11 s
    const dur = await state<number>(page, "s => s.doc.tracks[0].clips.reduce((m, c) => Math.max(m, c.start + (c.sourceEnd - c.sourceStart) / c.speed), 0)");
    expect(dur).toBeGreaterThan(7);
    expect(dur).toBeLessThan(12);
    // subtitles were made from the transcript (the project had none) without the cut words
    const texts = await state<string[]>(page, "s => s.doc.tracks.find(t => t.kind === 'subtitle').clips.map(c => c.text)");
    expect(texts.join(' ')).toContain('giữ ấm cho trẻ');
    expect(texts.join(' ')).not.toContain('ừm');
    await page.keyboard.press('Control+z');
    expect((await clips(page)).length).toBe(1);
    await expect(page.getByTestId('cleanup-log')).toHaveCount(0);
  });

  test('AI học phong cách (file trên máy, provider giả): đo zoom giật, bảng tóm tắt, lưu .style.json, áp dụng kiểu phụ đề', async ({ page }) => {
    await page.goto('/?norestore&mockAI=1');
    await page.evaluate(() => (window as any).__pcgx.settings.getState().update({ consent: { elevenlabs: true, google: true } }));
    await openStyleLearn(page);
    await expect(page.getByTestId('style-url')).toBeDisabled(); // web build: YouTube download unavailable
    await page.getByTestId('style-name').fill('Zoom mỗi 2 giây');
    await page.setInputFiles('[data-testid=style-file-input]', ZOOM);
    await expect(page.getByTestId('style-result')).toBeVisible({ timeout: 120_000 });
    const rows = await page.locator('[data-testid=style-table] tbody tr').allInnerTexts();
    // 2.3.8: + "Chuyển cảnh" when cuts were found
    expect(rows.length).toBeGreaterThanOrEqual(7);
    const zoomRow = rows.find((r) => r.startsWith('Zoom'))!;
    expect(zoomRow).toMatch(/[45] zoom giật/);
    expect(rows.find((r) => r.startsWith('Kiểu phụ đề'))).toContain('#FFFFFF');
    await page.getByTestId('style-save').click();
    await expect(page.getByTestId('toast-success').last()).toContainText('Zoom mỗi 2 giây.style.json');
    const saved = await pullSavedFile(page, 'zoom.style.json');
    const j = JSON.parse(readFileSync(saved, 'utf8'));
    expect(j).toMatchObject({ kind: 'style-formula', name: 'Zoom mỗi 2 giây', source: { type: 'file' } });
    expect(j.motion.punchIns).toBeGreaterThanOrEqual(4);
    // only the formula: no pictures, no transcript
    expect(JSON.stringify(j)).not.toMatch(/base64|data:image|"frames"/);
    // 2.3.8: "Áp dụng phong cách vào video" (here: only the subtitle part) needs a video on the timeline
    await page.keyboard.press('Escape');
    await loadFixture(page);
    await openStyleLearn(page);
    await page.setInputFiles('[data-testid=style-open-input]', saved);
    await expect(page.getByTestId('style-apply-box')).toBeVisible();
    // 2.4 E (việc 0): no "Nhịp cắt" any more
    await expect(page.getByTestId('style-opt-pacing')).toHaveCount(0);
    for (const k of ['zoom', 'transitions', 'shake', 'broll', 'music']) {
      const box = page.getByTestId(`style-opt-${k}`);
      if (await box.isChecked()) await box.uncheck();
    }
    await page.getByTestId('style-apply').click();
    expect(await state<number>(page, "s => s.doc.tracks.find(t => t.kind === 'subtitle').style.posY")).toBeCloseTo(0.72, 2);
  });

  test('hướng dẫn sử dụng nhiều trang và dòng bản quyền "V<phiên bản> by ThachHoang"', async ({ page }) => {
    await page.goto('/?norestore');
    await page.getByTestId('help-open').click();
    await expect(page.getByTestId('help-page')).toHaveText(/Trang 1\/\d+/);
    await expect(page.getByTestId('help-author')).toContainText(AUTHOR_LINE);
    await page.getByTestId('help-next').click();
    await expect(page.getByTestId('help-page')).toHaveText(/Trang 2\//);
    await page.getByTestId('help-prev').click();
    await expect(page.getByTestId('help-body')).toContainText('Bắt đầu');
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'Cài đặt' }).click();
    await expect(page.getByTestId('settings-author')).toContainText(AUTHOR_LINE);
  });
});
