import { expect, test } from '@playwright/test';
import { ffprobe, HEVC_FIXTURE, loadFixture, mockSavePicker, pullSavedFile, state } from './helpers';

test.describe('G1: nạp, cắt, undo/redo, xuất, lưu/mở dự án', () => {
  test.beforeEach(async ({ page }) => {
    await mockSavePicker(page);
    await page.goto('/?norestore');
  });

  test('báo lỗi tiếng Việt với codec không giải mã được (HEVC trên Chromium Linux)', async ({ page }) => {
    const supported = await page.evaluate(async () => (await VideoDecoder.isConfigSupported({ codec: 'hvc1.1.6.L93.B0', codedWidth: 1280, codedHeight: 720 })).supported);
    test.skip(!!supported, 'Máy này giải mã được HEVC');
    await page.setInputFiles('[data-testid=file-input]', HEVC_FIXTURE);
    await expect(page.getByTestId('toast-error')).toContainText('không giải mã được video HEVC');
  });

  test('tách, xóa, hoàn tác, làm lại và xuất 5 giây', async ({ page }) => {
    await loadFixture(page);
    // ripple delete needs "Hút dính" (off by default since 2.3.6)
    await page.getByTestId('magnet').click();
    await expect(page.getByTestId('source-info')).toContainText('1920×1080');
    // split at 5 s and 8 s, delete the middle part
    await page.evaluate(() => (window as any).__pcgx.engine.seek(5));
    await page.keyboard.press('s');
    await page.evaluate(() => (window as any).__pcgx.engine.seek(8));
    await page.keyboard.press('s');
    expect(await state<number>(page, 's => s.doc.tracks[0].clips.length')).toBe(3);
    await page.evaluate(() => {
      const ed = (window as any).__pcgx.editor;
      ed.setState({ selection: { kind: 'video', ids: [ed.getState().doc.tracks[0].clips[1].id] } });
    });
    await page.keyboard.press('Delete');
    expect(await state<number[][]>(page, 's => s.doc.tracks[0].clips.map(c => [c.sourceStart, c.sourceEnd, c.start])')).toEqual([
      [0, 5, 0],
      [8, 180, 5],
    ]);
    await page.keyboard.press('Control+z');
    expect(await state<number>(page, 's => s.doc.tracks[0].clips.length')).toBe(3);
    await page.keyboard.press('Control+y');
    expect(await state<number>(page, 's => s.doc.tracks[0].clips.length')).toBe(2);
    // keep only [0,5]
    await page.evaluate(() => {
      const ed = (window as any).__pcgx.editor;
      ed.setState({ selection: { kind: 'video', ids: [ed.getState().doc.tracks[0].clips[1].id] } });
    });
    await page.getByTestId('delete').click();
    await page.getByTestId('open-export').click();
    await page.getByTestId('res-1080').click();
    await expect(page.getByTestId('export-size')).toHaveText('1080×1920');
    await page.getByTestId('start-export').click();
    await page.waitForFunction(() => (window as any).__pcgx.actions.lastExport !== null, null, { timeout: 120_000 });
    const out = await pullSavedFile(page, 'g1_5s.mp4');
    const p = ffprobe(out);
    expect(p.width).toBe(1080);
    expect(p.height).toBe(1920);
    expect(Math.abs(p.duration - 5)).toBeLessThanOrEqual(0.5);
    expect(p.hasAudio).toBe(true);
  });

  test('lưu dự án, mở lại và yêu cầu chọn lại video nguồn', async ({ page }) => {
    await loadFixture(page);
    await page.evaluate(() => (window as any).__pcgx.engine.seek(10));
    await page.keyboard.press('s');
    await page.keyboard.press('Control+s');
    await expect(page.getByTestId('toast-success').last()).toContainText('Đã lưu dự án');
    const json: string = await page.evaluate(async () => (await ((window as any).__lastSaveHandle as FileSystemFileHandle).getFile()).text());
    const parsed = JSON.parse(json);
    expect(parsed.version).toBe(8); // 2.4 D: schema v8 (làn tiếng hiệu ứng, hạ nhạc)
    expect(parsed.tracks[0].clips.length).toBe(2);
    expect(json).not.toMatch(/api[_-]?key/i);
    await page.reload();
    await page.evaluate((text) => (window as any).__pcgx.actions.openProjectFromText(text), json);
    expect(await state<string>(page, 's => s.sourceStatus')).toBe('missing');
    await expect(page.getByText('Chọn lại video nguồn', { exact: true })).toBeVisible();
    await loadFixture(page);
    expect(await state<number>(page, 's => s.doc.tracks[0].clips.length')).toBe(2);
  });

  test('mở file .timeline.json viết tay (không có source) rồi gắn video', async ({ page }) => {
    const json = JSON.stringify({
      version: 1,
      name: 'Viet tay',
      tracks: [{ id: 'v1', kind: 'video', magnetic: true, clips: [{ sourceStart: 12.4, sourceEnd: 18.9 }, { sourceStart: 95, sourceEnd: 104.2, crop: { mode: 'fit-blur' } }, { sourceStart: 170, sourceEnd: 250 }] }],
    });
    await page.evaluate((text) => (window as any).__pcgx.actions.openProjectFromText(text), json);
    expect(await state<string>(page, 's => s.sourceStatus')).toBe('missing');
    await loadFixture(page);
    expect(await state<number[][]>(page, 's => s.doc.tracks[0].clips.map(c => [c.sourceStart, c.sourceEnd])')).toEqual([
      [12.4, 18.9],
      [95, 104.2],
      [170, 180],
    ]);
  });
});
