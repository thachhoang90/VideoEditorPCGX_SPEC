// Captures the main UI states into docs/screenshots (run: npx playwright test screenshots).
import { test } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { loadFixture } from './helpers';

const DIR = 'docs/screenshots';

test.use({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 });

test('ảnh chụp màn hình các trạng thái chính', async ({ page }) => {
  test.setTimeout(12 * 60 * 1000);
  mkdirSync(DIR, { recursive: true });
  await page.goto('/?norestore&mockAI=1');
  await page.screenshot({ path: `${DIR}/01-man-hinh-trong.png` });

  await loadFixture(page);
  await page.evaluate(() => (window as any).__pcgx.engine.seek(20));
  await page.waitForTimeout(800);
  await page.screenshot({ path: `${DIR}/02-sau-khi-nap.png` });

  await page.waitForFunction(() => (window as any).__pcgx.editor.getState().analysis?.done?.video === true, null, { timeout: 10 * 60 * 1000 });
  await page.evaluate(() => {
    const ed = (window as any).__pcgx.editor;
    ed.setState({ toasts: [] });
    (window as any).__pcgx.engine.seek(50);
  });
  await page.getByTestId('toggle-source-view').click();
  await page.waitForTimeout(800);
  await page.screenshot({ path: `${DIR}/03-sau-reframe-khung-goc.png` });
  await page.getByTestId('toggle-source-view').click();

  await page.getByTestId('target-30').click();
  await page.getByTestId('ai-short').click();
  await page.getByTestId('consent-dialog').waitFor();
  await page.screenshot({ path: `${DIR}/04-xac-nhan-gui-du-lieu.png` });
  await page.getByTestId('consent-accept').click();
  await page.getByTestId('ai-option').first().waitFor();
  await page.evaluate(() => {
    (window as any).__pcgx.editor.setState({ toasts: [] });
    (window as any).__pcgx.engine.seek(2);
  });
  await page.waitForTimeout(800);
  await page.screenshot({ path: `${DIR}/05-danh-sach-phuong-an-ai.png` });

  await page.getByTestId('open-export').click();
  await page.getByTestId('export-dialog').waitFor();
  await page.screenshot({ path: `${DIR}/06-hop-thoai-xuat.png` });
  await page.keyboard.press('Escape');
  await page.getByTestId('export-dialog').waitFor({ state: 'detached' });

  await page.getByRole('button', { name: 'Cài đặt' }).click();
  await page.getByTestId('settings-dialog').waitFor();
  await page.screenshot({ path: `${DIR}/07-cai-dat.png` });

  await page.keyboard.press('Escape');
  await page.getByTestId('settings-dialog').waitFor({ state: 'detached' });

  // 1.2.3: media library, added audio, logo, subtitles, multi-selection
  await page.getByTestId('tab-audio').click();
  await page.setInputFiles('[data-testid=audio-input]', 'tests/fixtures/music.mp3');
  await page.getByTestId('asset').first().waitFor();
  await page.evaluate(() => (window as any).__pcgx.engine.seek(0));
  await page.getByTestId('asset-replace').click();
  await page.getByTestId('tab-image').click();
  await page.setInputFiles('[data-testid=image-input]', 'tests/fixtures/logo.png');
  await page.getByTestId('asset').first().waitFor();
  await page.getByTestId('asset-add').click();
  await page.evaluate(() => (window as any).__pcgx.settings.getState().update({ consent: { elevenlabs: true, google: true } }));
  await page.getByTestId('auto-subtitles').click();
  await page.waitForFunction(() => (window as any).__pcgx.editor.getState().doc.tracks.find((t: any) => t.kind === 'subtitle').clips.length > 0);
  const clips = page.getByTestId('clip');
  await clips.nth(0).click();
  await clips.nth(2).click({ modifiers: ['Control'] });
  await page.evaluate(() => {
    (window as any).__pcgx.editor.setState({ toasts: [] });
    (window as any).__pcgx.engine.seek(1.5);
  });
  await page.waitForTimeout(900);
  await page.screenshot({ path: `${DIR}/08-chon-nhieu-thu-vien-phu-de.png` });
});
