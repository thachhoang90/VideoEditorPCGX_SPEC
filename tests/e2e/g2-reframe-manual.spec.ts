import { expect, test } from '@playwright/test';
import { writeFileSync, mkdirSync } from 'node:fs';
import { ffprobe, loadFixture, mockSavePicker, pullSavedFile, runAnalysis, state } from './helpers';
import { BLOCK_HALF_W, CROP_W_9_16, CUTS, blockCenterX, clampCenter, interpX } from './truth';

// Tolerances chosen for the synthetic block (documented in docs/test-report.md).
const TOL = { cut: 0.15, meanErr: 0.05, p95Err: 0.1, insidePct: 95 };

test('G2 + nghiệm thu: reframe tự động, tách/xóa/undo/redo, Chuyển Short thủ công 20s, xuất 1080×1920', async ({ page }) => {
  test.setTimeout(15 * 60 * 1000);
  await mockSavePicker(page);
  await page.goto('/?norestore');
  await loadFixture(page);
  // 2.2.5: nothing is analysed until the button is pressed
  expect(await state<unknown>(page, 's => s.analysis ?? null')).toBeNull();
  await expect(page.getByTestId('speech-info')).toHaveText('Chưa phân tích');
  await runAnalysis(page);
  await expect(page.getByTestId('analysis-done')).toBeVisible();

  // ---- scenes ----
  const scenes = await state<Array<{ start: number; end: number }>>(page, 's => s.analysis.scenes');
  const cuts = scenes.slice(1).map((s) => s.start);
  expect(cuts.length).toBe(CUTS.length);
  cuts.forEach((c, i) => expect(Math.abs(c - CUTS[i])).toBeLessThanOrEqual(TOL.cut));

  // ---- silences: 1.5 s beep / 1.5 s silence ----
  const silences = await state<number>(page, 's => s.analysis.audio.silences.length');
  expect(silences).toBeGreaterThanOrEqual(55);

  // ---- reframe follows the block (motion branch) ----
  const kfs = await state<Array<{ t: number; x: number }>>(page, 's => s.analysis.reframe.keyframes');
  const kinds = await state<Record<string, number>>(page, 's => s.analysis.reframe.samples.reduce((m, x) => (m[x.kind] = (m[x.kind] || 0) + 1, m), {})');
  expect(kinds.m).toBeGreaterThan(400);
  const errs: number[] = [];
  let inside = 0;
  let n = 0;
  for (let t = 0.5; t < 179.5; t += 0.1) {
    const truth = blockCenterX(t);
    const cx = clampCenter(interpX(kfs, t));
    errs.push(Math.abs(cx - clampCenter(truth)));
    if (truth - BLOCK_HALF_W >= cx - CROP_W_9_16 / 2 - 1e-6 && truth + BLOCK_HALF_W <= cx + CROP_W_9_16 / 2 + 1e-6) inside++;
    n++;
  }
  errs.sort((a, b) => a - b);
  const mean = errs.reduce((a, b) => a + b, 0) / errs.length;
  const p95 = errs[Math.floor(errs.length * 0.95)];
  const insidePct = (inside / n) * 100;
  mkdirSync('test-results', { recursive: true });
  const stats = await page.evaluate(() => (window as any).__pcgx.analysis.lastAnalysisStats);
  writeFileSync('test-results/reframe-metrics.json', JSON.stringify({ mean, p95, max: errs[errs.length - 1], insidePct, cuts, kinds, stats }, null, 1));
  expect(mean).toBeLessThan(TOL.meanErr);
  expect(p95).toBeLessThan(TOL.p95Err);
  expect(insidePct).toBeGreaterThan(TOL.insidePct);

  // ---- split / delete / undo / redo ----
  await page.evaluate(() => (window as any).__pcgx.engine.seek(50));
  await page.keyboard.press('s');
  expect(await state<number>(page, 's => s.doc.tracks[0].clips.length')).toBe(2);
  await page.evaluate(() => {
    const ed = (window as any).__pcgx.editor;
    ed.setState({ selection: { kind: 'video', ids: [ed.getState().doc.tracks[0].clips[0].id] } });
  });
  await page.keyboard.press('Delete');
  expect(await state<number[][]>(page, 's => s.doc.tracks[0].clips.map(c => [c.sourceStart, c.sourceEnd])')).toEqual([[50, 180]]);
  await page.keyboard.press('Control+z');
  expect(await state<number>(page, 's => s.doc.tracks[0].clips.length')).toBe(2);
  await page.keyboard.press('Control+y');
  expect(await state<number>(page, 's => s.doc.tracks[0].clips.length')).toBe(1);
  await page.keyboard.press('Control+z');
  await page.keyboard.press('Control+z');
  expect(await state<number>(page, 's => s.doc.tracks[0].clips.length')).toBe(1);
  expect(await state<number[]>(page, 's => [s.doc.tracks[0].clips[0].sourceStart, s.doc.tracks[0].clips[0].sourceEnd]')).toEqual([0, 180]);

  // ---- Chuyển Short thủ công 20 s, deterministic for a seed ----
  await page.getByTestId('tab-short').click(); // 2.3.6: Chuyển Short has its own tab
  await page.getByTestId('target-custom').fill('20');
  await page.getByTestId('target-custom').press('Enter');
  expect(await state<number>(page, 's => s.doc.short.targetDuration')).toBe(20);
  await page.getByTestId('manual-short').click();
  const segs1 = await state<number[][]>(page, 's => s.doc.tracks[0].clips.map(c => [c.sourceStart, c.sourceEnd])');
  const total = segs1.reduce((a, [s, e]) => a + e - s, 0);
  expect(Math.abs(total - 20)).toBeLessThan(0.01);
  for (const [s, e] of segs1) expect(CUTS.some((c) => s < c && e > c)).toBe(false);
  await page.getByTestId('manual-short').click();
  const segs2 = await state<number[][]>(page, 's => s.doc.tracks[0].clips.map(c => [c.sourceStart, c.sourceEnd])');
  expect(segs2).toEqual(segs1);
  await expect(page.locator('[data-testid=clip][data-origin=auto]').first()).toBeVisible();

  // ---- export 1080×1920 ----
  await page.getByTestId('open-export').click();
  await page.getByTestId('res-1080').click();
  await expect(page.getByTestId('export-size')).toHaveText('1080×1920');
  await page.getByTestId('start-export').click();
  await page.waitForFunction(() => (window as any).__pcgx.actions.lastExport !== null, null, { timeout: 5 * 60 * 1000 });
  const out = await pullSavedFile(page, 'manual_short_20s_1080x1920.mp4');
  const p = ffprobe(out);
  writeFileSync('test-results/export-probe.json', JSON.stringify(p, null, 1));
  expect(Math.abs(p.duration - 20)).toBeLessThanOrEqual(0.5);
  expect(p.width).toBe(1080);
  expect(p.height).toBe(1920);
  expect(p.hasAudio).toBe(true);
});
