import { expect, test } from '@playwright/test';
import { loadFixture, runAnalysis, state } from './helpers';

async function waitAnalysis(page: import('@playwright/test').Page) {
  await runAnalysis(page, 10 * 60 * 1000);
}

test.describe('G3: Chuyển Short bằng AI (provider giả)', () => {
  test.setTimeout(12 * 60 * 1000);

  test('nút AI mờ khi chưa có key Gemini và gợi ý vào Cài đặt', async ({ page }) => {
    await page.goto('/?norestore');
    await loadFixture(page);
    await page.getByTestId('tab-short').click(); // 2.3.6: Chuyển Short has its own tab
    await expect(page.getByTestId('ai-short')).toBeDisabled();
    await page.getByTestId('ai-short').locator('..').hover();
    await expect(page.locator('.tooltip')).toContainText('Chưa có API key Gemini');
  });

  test('xác nhận gửi dữ liệu, tạo phương án, nạp phương án, undo', async ({ page }) => {
    await page.goto('/?norestore&mockAI=1');
    await loadFixture(page);
    await waitAnalysis(page);
    await page.getByTestId('tab-short').click(); // 2.3.6: Chuyển Short has its own tab
    await page.getByTestId('target-30').click();
    // with an ElevenLabs key the audio goes to ElevenLabs (fake provider: nothing leaves the machine)
    await page.evaluate(() => (window as any).__pcgx.settings.getState().setKey('elevenlabs', 'sk_test_fake'));
    await page.getByTestId('ai-short').click();
    await expect(page.getByTestId('consent-dialog')).toBeVisible();
    await expect(page.getByTestId('consent-dialog')).toContainText('ElevenLabs');
    await expect(page.getByTestId('consent-dialog')).toContainText('Google');
    await page.getByTestId('consent-accept').click();
    await expect(page.getByTestId('ai-option')).toHaveCount(3);
    const opts = await state<Array<{ id: string; score: number; duration: number; segments: Array<{ start: number; end: number }> }>>(page, 's => s.doc.aiOptions');
    // sorted by score, durations within ±10 % of 30 s, no out-of-range segments
    expect(opts.map((o) => o.score)).toEqual([...opts.map((o) => o.score)].sort((a, b) => b - a));
    for (const o of opts) {
      expect(o.duration).toBeGreaterThanOrEqual(27 - 1e-6);
      expect(o.duration).toBeLessThanOrEqual(33 + 1e-6);
      for (const s of o.segments) expect(s.end).toBeLessThanOrEqual(180);
    }
    const clips = await state<Array<{ origin: string; reason: string }>>(page, 's => s.doc.tracks[0].clips');
    expect(clips.every((c) => c.origin === 'ai')).toBe(true);
    expect(clips[0].reason).toContain('Hook');
    expect(await state<string>(page, 's => s.doc.activeAiOptionId')).toBe(opts[0].id);
    expect(await state<string>(page, 's => s.transcript.provider')).toBe('mock');
    await page.screenshot({ path: 'test-results/ai-options.png' });
    // load option 2, then undo
    await page.getByTestId('ai-option').nth(1).click();
    expect(await state<string>(page, 's => s.doc.activeAiOptionId')).toBe(opts[1].id);
    await page.keyboard.press('Control+z');
    expect(await state<string>(page, 's => s.doc.activeAiOptionId')).toBe(opts[0].id);
    // second run: consent already given, transcript reused
    await page.getByTestId('ai-short').click();
    await expect(page.getByTestId('consent-dialog')).toHaveCount(0);
    await expect(page.getByTestId('toast-success').last()).toContainText('AI đã tạo');
  });

  test('JSON lỗi: thử lại 1 lần rồi báo tiếng Việt, gợi ý Chuyển Short thủ công', async ({ page }) => {
    await page.goto('/?norestore&mockAI=bad');
    await page.evaluate(() => (window as any).__pcgx.settings.getState().update({ consent: { elevenlabs: true, google: true } }));
    await loadFixture(page);
    await page.getByTestId('tab-short').click(); // 2.3.6: Chuyển Short has its own tab
    await page.getByTestId('ai-short').click();
    // not analysed: run without analysis
    await page.getByTestId('choice-skip').click();
    await expect(page.getByTestId('toast-error')).toContainText('sau 2 lần thử');
    await expect(page.getByTestId('toast-error')).toContainText('Chuyển Short thủ công');
    expect(await state<number>(page, 's => s.doc.aiOptions.length')).toBe(0);
  });

  test('key chỉ lưu trên máy, không vào file dự án', async ({ page }) => {
    await page.goto('/?norestore');
    await page.getByRole('button', { name: 'Cài đặt' }).click();
    await page.getByTestId('key-gemini').fill('AIzaTEST_SECRET_KEY_123456');
    await page.getByRole('button', { name: 'Lưu và đóng' }).click();
    expect(await page.evaluate(() => localStorage.getItem('pcgx.key.gemini'))).toBe('AIzaTEST_SECRET_KEY_123456');
    await page.getByTestId('tab-short').click(); // 2.3.6: Chuyển Short has its own tab
    await expect(page.getByTestId('ai-short')).toBeDisabled(); // no video yet
    await loadFixture(page);
    await page.getByTestId('tab-short').click();
    await expect(page.getByTestId('ai-short')).toBeEnabled();
    const json: string = await page.evaluate(() => {
      const s = (window as any).__pcgx.editor.getState();
      return JSON.stringify(s.doc);
    });
    expect(json).not.toContain('AIzaTEST_SECRET_KEY_123456');
  });
});
