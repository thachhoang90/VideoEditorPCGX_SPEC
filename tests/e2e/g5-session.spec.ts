import { expect, test } from '@playwright/test';
import { loadFixture, mockSavePicker, state } from './helpers';

test('tự lưu IndexedDB và hỏi khôi phục phiên gần nhất khi mở lại', async ({ page }) => {
  await page.goto('/?norestore');
  await loadFixture(page);
  await page.evaluate(() => (window as any).__pcgx.engine.seek(12));
  await page.keyboard.press('s');
  await page.evaluate(() => (window as any).__pcgx.engine.seek(30));
  await page.keyboard.press('s');
  expect(await state<number>(page, 's => s.doc.tracks[0].clips.length')).toBe(3);
  // the 30 s timer also runs; trigger the "app hidden / closing" path directly
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await page.evaluate(() => window.dispatchEvent(new Event('pagehide')));
  await page.waitForTimeout(500);
  await page.goto('/');
  await expect(page.getByTestId('restore-dialog')).toBeVisible();
  await expect(page.getByTestId('restore-dialog')).toContainText('sample_3min.mp4');
  await page.getByRole('button', { name: 'Khôi phục' }).click();
  expect(await state<string>(page, 's => s.sourceStatus')).toBe('missing');
  expect(await state<number>(page, 's => s.doc.tracks[0].clips.length')).toBe(3);
  await loadFixture(page);
  expect(await state<number[][]>(page, 's => s.doc.tracks[0].clips.map(c => [c.sourceStart, c.sourceEnd])')).toEqual([
    [0, 12],
    [12, 30],
    [30, 180],
  ]);
});

test('hủy xuất video: dừng worker, xóa file dở', async ({ page }) => {
  await mockSavePicker(page);
  await page.goto('/?norestore');
  await loadFixture(page);
  await page.getByTestId('open-export').click();
  await page.getByTestId('start-export').click();
  const cancel = page.getByTestId('tasks').getByRole('button', { name: 'Hủy' }).last();
  await page.waitForFunction(() => (window as any).__pcgx.editor.getState().tasks.some((t: any) => t.label.startsWith('Đang xuất') && (t.progress ?? 0) > 0.02), null, { timeout: 60_000 });
  await cancel.click();
  await expect(page.getByTestId('toast-info').last()).toContainText('Đã hủy xuất video');
  expect(await page.evaluate(() => (window as any).__pcgx.actions.lastExport)).toBeNull();
  const leftover = await page.evaluate(async () => {
    const h = (window as any).__lastSaveHandle as FileSystemFileHandle;
    try {
      return (await h.getFile()).size;
    } catch {
      return -1; // removed
    }
  });
  expect(leftover).toBeLessThanOrEqual(0);
  expect(await state<number>(page, "s => s.tasks.filter(t => t.label.startsWith('Đang xuất')).length")).toBe(0);
});
