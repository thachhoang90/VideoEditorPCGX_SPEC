// 2.4 E, việc 0: điều chỉnh sau khi Mr. Thach thử giai đoạn D trên Windows.
// 1. Tỉ lệ "Gốc" (mặc định), thứ tự Gốc, 4:3, 3:4, 16:9, 9:16, Tự do.
// 3. Nút hướng dẫn "i" màu đỏ, chữ to.
import { expect, test, type Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { ffprobe, loadFixture, mockSavePicker, OUT_DIR, pullSavedFile, state } from './helpers';

/** A learnt style (.style.json v2): zooms, blur transitions, yellow subtitle box, no B-roll / music. */
function styleFile(): string {
  mkdirSync(OUT_DIR, { recursive: true });
  const f = {
    app: 'video-editor-pcgx',
    kind: 'style-formula',
    version: 2,
    name: 'Zoom vàng',
    createdAt: '2026-12-01T00:00:00.000Z',
    source: { type: 'file', label: 'mau.mp4', duration: 60, analysedSeconds: 60, width: 1280, height: 720, fps: 30 },
    pacing: { shots: 30, avgShot: 2, medianShot: 1.8, minShot: 0.6, maxShot: 5, cutsPerMinute: 30, shortShare: 0.5, rhythm: 'nhanh' },
    hook: { seconds: 3, cuts: 2, motion: 'mạnh', louderDb: 0, speechAtStart: true, faceAtStart: true, zoomInHook: true },
    subtitles: { found: true, position: 'dưới', posY: 0.8, sizePct: 0.08, color: '#000000', outline: false, box: true, boxColor: '#FFD400', wordsPerLine: 3, linesPerCue: 1 },
    motion: { punchIns: 20, zoomIns: 18, zoomOuts: 2, smoothZooms: 0, shakes: 4, zoomsPerMinute: 6, shakesPerMinute: 2, zoomInterval: 10 },
    broll: { applicable: false, count: 0, share: 0, avgLength: 0, interval: null },
    music: { present: false, belowVoiceDb: null, relative: null, loudness: null },
    transitions: { checked: 10, counts: { cut: 6, dissolve: 0, fade: 0, flash: 0, blur: 4, zoom: 0, whip: 0 }, main: 'blur', share: 0.4, avgDur: 0.3 },
    tips: [],
    aiReader: 'Gemini',
  };
  const file = join(OUT_DIR, 'zoom-vang.style.json');
  writeFileSync(file, JSON.stringify(f));
  return file;
}

/** Normalised x of the centre of the red pixels on row y of a video frame (null = none). */
function redCentreX(file: string, t: number, y: number, w: number): number | null {
  const ey = y - (y % 2);
  const buf = execFileSync('ffmpeg', ['-v', 'error', '-ss', String(t), '-i', file, '-frames:v', '1', '-vf', `crop=${w}:2:0:${ey}`, '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-']);
  const xs: number[] = [];
  for (let x = 0; x < w; x++) {
    const [r, g, b] = [buf[x * 3], buf[x * 3 + 1], buf[x * 3 + 2]];
    if (r > 180 && g < 60 && b < 60) xs.push(x);
  }
  return xs.length ? (xs[0] + xs[xs.length - 1]) / 2 / w : null;
}

const styleFx = (page: Page) => state<number>(page, 's => s.doc.tracks[0].clips.filter(c => (c.fx && c.fx.auto === "style") || (c.transitionIn && c.transitionIn.auto === "style")).length');

async function exportNow(page: Page, name: string): Promise<string> {
  await page.evaluate(() => (window as any).__pcgx.actions.resetLastExport());
  await page.getByTestId('open-export').click();
  await page.getByTestId('res-720').click();
  await page.getByTestId('start-export').click();
  await page.waitForFunction(() => (window as any).__pcgx.actions.lastExport !== null, null, { timeout: 180_000 });
  return pullSavedFile(page, name);
}

test.describe('2.4 E — việc 0', () => {
  test.beforeEach(async ({ page }) => {
    await mockSavePicker(page);
    await page.goto('/?norestore');
  });

  test('tỉ lệ Gốc là mặc định, xuất đúng cỡ video; Chuyển Short trên video ngang đổi sang 9:16', async ({ page }) => {
    await loadFixture(page, undefined, { aspect: null });
    const bar = page.getByRole('radiogroup', { name: 'Tỉ lệ khung' });
    await expect(bar.locator('button')).toHaveText(['Gốc', '4:3', '3:4', '16:9', '9:16', 'Tự do']);
    expect(await state(page, 's => s.doc.aspect')).toEqual({ preset: 'source', w: 16, h: 9 });
    await expect(page.getByTestId('aspect-source')).toHaveClass(/on/);
    // the preview box follows the video's 16:9
    const box = (await page.getByTestId('preview-canvas').boundingBox())!;
    expect(Math.abs(box.width / box.height - 16 / 9)).toBeLessThan(0.02);

    // 4:3 then back (one undo step)
    await page.getByTestId('aspect-4:3').click();
    expect(await state(page, 's => s.doc.aspect')).toEqual({ preset: '4:3', w: 4, h: 3 });
    const box43 = (await page.getByTestId('preview-canvas').boundingBox())!;
    expect(Math.abs(box43.width / box43.height - 4 / 3)).toBeLessThan(0.02);
    await page.keyboard.press('Control+z');
    expect(await state(page, 's => s.doc.aspect.preset')).toBe('source');
    await page.getByTestId('aspect-16:9').click();
    expect(await state(page, 's => s.doc.aspect')).toEqual({ preset: '16:9', w: 16, h: 9 });
    await page.getByTestId('aspect-source').click();

    // export 2 s at 720p: 1280×720, the whole frame
    await page.evaluate(() => {
      const ed = (window as any).__pcgx.editor;
      ed.getState().commit('test', (d: any) => ({ ...d, tracks: d.tracks.map((t: any) => (t.kind === 'video' ? { ...t, clips: [{ ...t.clips[0], sourceStart: 0, sourceEnd: 2, start: 0 }] } : t)) }));
    });
    await page.getByTestId('open-export').click();
    await expect(page.getByTestId('export-size')).toHaveText('1920×1080');
    await page.getByTestId('res-720').click();
    await expect(page.getByTestId('export-size')).toHaveText('1280×720');
    await page.keyboard.press('Escape');
    const out = await exportNow(page, 'v24e-goc.mp4');
    const probe = ffprobe(out);
    expect([probe.width, probe.height]).toEqual([1280, 720]);
    expect(Math.abs(probe.duration - 2)).toBeLessThan(0.15);

    // a short is vertical: "Chuyển Short thủ công" on this landscape video switches to 9:16
    await page.getByTestId('tab-short').click();
    await page.getByTestId('manual-short').click();
    await expect(page.getByTestId('analysis-choice')).toBeVisible();
    await page.getByTestId('choice-skip').click();
    await expect(page.locator('[data-testid=clip][data-origin=auto]').first()).toBeVisible();
    expect(await state(page, 's => s.doc.aspect')).toEqual({ preset: '9:16', w: 9, h: 16 });
    await page.keyboard.press('Control+z');
    expect(await state(page, 's => s.doc.aspect.preset')).toBe('source');
    await page.screenshot({ path: 'test-results/v24e-aspect.png' });
  });

  test('timeline kiểu CapCut: Video, Khung, Âm thanh gốc ghim dưới cùng; khóa làn chặn thao tác nhầm', async ({ page }) => {
    await loadFixture(page);
    const headerOrder = () =>
      page.locator('.track-header').evaluateAll((els) =>
        els
          .map((e) => ({ k: e.getAttribute('data-lane'), y: e.getBoundingClientRect().top }))
          .sort((a, b) => a.y - b.y)
          .map((e) => e.k),
      );
    expect(await headerOrder()).toEqual(['subtitle', 'graphic', 'image', 'overlay', 'sfx', 'music', 'video', 'kf', 'audio']);
    // the main track sits at the bottom of the timeline, header and lane on the same line
    const scroll = (await page.locator('.timeline-scroll').boundingBox())!;
    const audio = (await page.getByTestId('audio-lane').boundingBox())!;
    expect(scroll.y + scroll.height - (audio.y + audio.height)).toBeLessThan(24);
    const aligned = async (lane: string, testid: string) => {
      const h = (await page.locator(`.track-header[data-lane=${lane}]`).boundingBox())!;
      const l = (await page.getByTestId(testid).boundingBox())!;
      return Math.abs(h.y - l.y);
    };
    expect(await aligned('video', 'video-lane')).toBeLessThan(1.5);
    expect(await aligned('subtitle', 'subtitle-lane')).toBeLessThan(1.5);

    // many image rows: the upper lanes scroll, the main track stays pinned at the bottom
    await page.evaluate(() => {
      const ed = (window as any).__pcgx.editor;
      ed.getState().commit('test ảnh', (d: any) => ({
        ...d,
        tracks: d.tracks.map((t: any) =>
          t.kind === 'image'
            ? { ...t, clips: [0, 1, 2, 3, 4, 5].map((i) => ({ id: `im${i}`, assetId: 'none', start: 1 + i, duration: 3, row: i, x: 0.5, y: 0.5, w: 0.3, opacity: 1 })) }
            : t,
        ),
      }));
    });
    await expect(page.getByTestId('image-item')).toHaveCount(6);
    await page.locator('.timeline-scroll').evaluate((el) => (el.scrollTop = 0));
    await page.waitForTimeout(150);
    const audioTop = (await page.getByTestId('audio-lane').boundingBox())!;
    expect(scroll.y + scroll.height - (audioTop.y + audioTop.height)).toBeLessThan(24);
    expect(await aligned('subtitle', 'subtitle-lane')).toBeLessThan(1.5);
    expect(await aligned('video', 'video-lane')).toBeLessThan(1.5);
    await page.evaluate(() => (window as any).__pcgx.editor.getState().undo());
    await expect(page.getByTestId('image-item')).toHaveCount(0);

    // lock the subtitle lane: the item cannot be selected or dragged
    await page.getByTestId('add-cue').click();
    await expect(page.getByTestId('subtitle-item')).toHaveCount(1);
    await page.getByTestId('lock-subtitle').click();
    await expect(page.getByTestId('lock-subtitle')).toHaveAttribute('aria-pressed', 'true');
    expect(await state(page, "s => s.doc.tracks.find(t => t.kind === 'subtitle').locked")).toBe(true);
    expect(await state(page, 's => s.selection && s.selection.kind')).not.toBe('subtitle');
    const cue = page.getByTestId('subtitle-item');
    const before = await state<number>(page, "s => s.doc.tracks.find(t => t.kind === 'subtitle').clips[0].start");
    const cb = (await cue.boundingBox())!;
    await page.mouse.move(cb.x + cb.width / 2, cb.y + cb.height / 2);
    await page.mouse.down();
    await page.mouse.move(cb.x + cb.width / 2 + 120, cb.y + cb.height / 2, { steps: 6 });
    await page.mouse.up();
    expect(await state<number>(page, "s => s.doc.tracks.find(t => t.kind === 'subtitle').clips[0].start")).toBe(before);
    expect(await state(page, 's => s.selection')).toBeNull();
    await expect(page.locator('.toast').filter({ hasText: 'đang khóa' }).first()).toBeVisible();
    await expect(page.getByTestId('subtitle-lane')).toHaveClass(/locked/);

    // lock the video lane: split and delete do nothing, the clip cannot be selected
    await page.getByTestId('lock-video').click();
    await page.evaluate(() => (window as any).__pcgx.engine.seek(30));
    const clips = () => state<number>(page, "s => s.doc.tracks.find(t => t.kind === 'video').clips.length");
    await page.getByTestId('split').click();
    expect(await clips()).toBe(1);
    await page.getByTestId('clip').first().click();
    expect(await state(page, 's => s.selection')).toBeNull();
    await page.keyboard.press('Delete');
    expect(await clips()).toBe(1);

    // saved in the project file
    const json = await page.evaluate(() => JSON.parse((window as any).__pcgx.serialize()));
    expect(json.version).toBe(9);
    expect(json.tracks.filter((t: any) => t.locked).map((t: any) => t.kind).sort()).toEqual(['subtitle', 'video']);
    await page.locator('.timeline').screenshot({ path: 'test-results/v24e-timeline-lock.png' });

    // unlock (button) → split works again
    await page.getByTestId('lock-video').click();
    await expect(page.getByTestId('lock-video')).toHaveAttribute('aria-pressed', 'false');
    await page.getByTestId('split').click();
    expect(await clips()).toBe(2);
  });

  test('AI học phong cách nằm trong tab AI short video / AI edit Video, không còn nhịp cắt, tự áp dụng sau nút AI', async ({ page }) => {
    test.setTimeout(4 * 60 * 1000);
    await page.goto('/?norestore&mockAI=1');
    await page.evaluate(() => (window as any).__pcgx.settings.getState().update({ consent: { elevenlabs: true, google: true } }));
    await loadFixture(page);
    // no longer in the top bar
    await expect(page.locator('.topbar [data-testid=style-learn]')).toHaveCount(0);
    await expect(page.locator('.topbar')).not.toContainText('AI học phong cách');

    // tab AI edit Video: collapsible section, open a saved formula
    await page.getByTestId('tab-edit').click();
    const sec = page.getByTestId('style-section-edit');
    await expect(sec).toBeVisible();
    await expect(page.getByTestId('style-learn-edit')).toBeHidden(); // closed by default
    await sec.locator('summary').click();
    await expect(sec).toContainText('Chưa chọn phong cách');
    await page.setInputFiles('[data-testid=style-file-edit]', styleFile());
    await expect(page.getByTestId('style-name-edit')).toHaveText('Zoom vàng');
    await expect(page.getByTestId('style-auto-edit-pacing')).toHaveCount(0);
    await expect(page.getByTestId('style-auto-edit-zoom')).toBeChecked();
    await expect(page.getByTestId('style-auto-edit-transitions')).toBeChecked();
    await expect(page.getByTestId('style-auto-edit-subtitles')).toBeChecked();
    await expect(page.getByTestId('style-auto-edit-broll')).toBeDisabled();
    await page.getByTestId('style-auto-edit-shake').uncheck();
    await expect(page.getByTestId('style-plan-edit')).toContainText('zoom vào / ra, chuyển cảnh, kiểu phụ đề');
    await sec.screenshot({ path: 'test-results/v24e-style-section.png' });

    // "Tối ưu video có thoại bằng AI" → the ticked parts are applied in the same undo step
    await page.getByTestId('cleanup-mode-direct').check();
    await page.getByTestId('cleanup-run').click();
    await page.getByTestId('choice-ok').click();
    if (await page.getByTestId('consent-dialog').isVisible().catch(() => false)) await page.getByTestId('consent-accept').click();
    await expect(page.getByTestId('cleanup-log')).toBeVisible({ timeout: 60_000 });
    await expect(page.getByTestId('toast-success').filter({ hasText: 'Đã áp dụng phong cách "Zoom vàng"' })).toBeVisible();
    expect(await styleFx(page)).toBeGreaterThan(0);
    expect(await state<number>(page, 's => s.doc.tracks[0].clips.filter(c => c.fx && c.fx.shake).length')).toBe(0);
    const sub = await state<any>(page, "s => s.doc.tracks.find(t => t.kind === 'subtitle').style");
    expect(sub.box).toBe(true);
    expect(sub.boxColor.toUpperCase()).toBe('#FFD400');
    await page.keyboard.press('Control+z');
    expect(await styleFx(page)).toBe(0);
    await expect(page.getByTestId('cleanup-log')).toHaveCount(0);
    expect(await state<number>(page, 's => s.doc.tracks[0].clips.length')).toBe(1);

    // tab AI short video shows the same style; "Chuyển Short bằng AI" applies it, no extra cuts
    await page.getByTestId('tab-short').click();
    await page.getByTestId('style-section-short').locator('summary').click();
    await expect(page.getByTestId('style-name-short')).toHaveText('Zoom vàng');
    await expect(page.getByTestId('style-auto-short-shake')).not.toBeChecked();
    await page.getByTestId('ai-short').click();
    await page.getByTestId('choice-skip').click();
    if (await page.getByTestId('consent-dialog').isVisible().catch(() => false)) await page.getByTestId('consent-accept').click();
    await expect(page.getByTestId('ai-option').first()).toBeVisible({ timeout: 60_000 });
    await expect(page.getByTestId('toast-success').filter({ hasText: 'Đã áp dụng phong cách "Zoom vàng"' }).first()).toBeVisible();
    expect(await styleFx(page)).toBeGreaterThan(0);
    const segs = await state<number>(page, 's => s.doc.aiOptions.find(o => o.id === s.doc.activeAiOptionId).segments.length');
    expect(await state<number>(page, 's => s.doc.tracks[0].clips.length')).toBe(segs);

    // kept in the project file
    const json = await page.evaluate(() => JSON.parse((window as any).__pcgx.serialize()));
    expect(json.learnedStyle.formula.name).toBe('Zoom vàng');
    expect(json.learnedStyle.auto).toEqual({ zoom: true, transitions: true, shake: false, subtitles: true, broll: false, music: false });

    // "Bỏ": the AI buttons stop applying a style
    await page.getByTestId('style-clear-short').click();
    expect(await state(page, 's => s.doc.learnedStyle ?? null')).toBeNull();
    await expect(page.getByTestId('style-section-short')).toContainText('Chưa chọn phong cách');
  });

  test('phụ đề: bấm vào khung xem trước để kéo vị trí, kéo góc đổi cỡ; xuất đúng chỗ; làn khóa thì không kéo được', async ({ page }) => {
    test.setTimeout(4 * 60 * 1000);
    await loadFixture(page);
    // one cue 0–3 s, classic look with an opaque red box (easy to find in the frames)
    await page.evaluate(() => {
      const ed = (window as any).__pcgx.editor;
      ed.getState().commit('test phụ đề', (d: any) => ({
        ...d,
        tracks: d.tracks.map((t: any) =>
          t.kind === 'video'
            ? { ...t, clips: [{ ...t.clips[0], sourceStart: 0, sourceEnd: 3, start: 0 }] }
            : t.kind === 'subtitle'
              ? { ...t, clips: [{ id: 'c1', start: 0, end: 3, text: 'Phụ đề kéo thử' }], style: { ...t.style, preset: undefined, box: true, boxColor: '#FF0000', boxOpacity: 1, posY: 0.78 } }
              : t,
        ),
      }));
      (window as any).__pcgx.engine.seek(1);
    });
    const box = page.getByTestId('sub-box');
    await expect(box).toBeVisible();
    const canvas = (await page.getByTestId('preview-canvas').boundingBox())!;
    const b0 = (await box.boundingBox())!;
    // the box sits where the subtitle is drawn: centred, around 78 % of the height
    expect(Math.abs(b0.x + b0.width / 2 - (canvas.x + canvas.width / 2))).toBeLessThan(2);
    expect(Math.abs(b0.y + b0.height / 2 - (canvas.y + canvas.height * 0.78))).toBeLessThan(canvas.height * 0.03);

    // drag it to the upper left
    await page.mouse.move(b0.x + b0.width / 2, b0.y + b0.height / 2);
    await page.mouse.down();
    await page.mouse.move(b0.x + b0.width / 2 - canvas.width * 0.2, b0.y + b0.height / 2 - canvas.height * 0.4, { steps: 8 });
    await page.mouse.up();
    const st1 = await state<any>(page, "s => s.doc.tracks.find(t => t.kind === 'subtitle').style");
    expect(st1.posX).toBeCloseTo(0.3, 1);
    expect(st1.posY).toBeCloseTo(0.38, 1);
    expect(await state(page, 's => s.selection && s.selection.kind')).toBe('subtitle');
    await expect(page.getByTestId('sub-handle')).toHaveCount(4);
    const b1 = (await box.boundingBox())!;
    expect(b1.x + b1.width / 2).toBeLessThan(canvas.x + canvas.width * 0.35);
    // one undo step per drag
    await page.keyboard.press('Control+z');
    expect(await state<number>(page, "s => s.doc.tracks.find(t => t.kind === 'subtitle').style.posY")).toBeCloseTo(0.78, 3);
    await page.keyboard.press('Control+y');
    expect(await state<number>(page, "s => s.doc.tracks.find(t => t.kind === 'subtitle').style.posX")).toBeCloseTo(st1.posX, 3);

    // bottom-right corner: bigger text
    const h = (await page.getByTestId('sub-handle').nth(3).boundingBox())!;
    await page.mouse.move(h.x + h.width / 2, h.y + h.height / 2);
    await page.mouse.down();
    await page.mouse.move(h.x + h.width / 2 + 40, h.y + h.height / 2 + 20, { steps: 6 });
    await page.mouse.up();
    const size2 = await state<number>(page, "s => s.doc.tracks.find(t => t.kind === 'subtitle').style.size");
    expect(size2).toBeGreaterThan(st1.size * 1.15);
    // bigger text: taller box (it may wrap to two lines near the side of the frame)
    expect((await box.boundingBox())!.height).toBeGreaterThan(b1.height * 1.1);
    await page.screenshot({ path: 'test-results/v24e-subtitle-drag.png' });

    // preview = export: the red box is at the same place on the canvas and in the file
    const st2 = await state<any>(page, "s => s.doc.tracks.find(t => t.kind === 'subtitle').style");
    const previewX = await page.evaluate((posY) => {
      const c = document.querySelector('[data-testid=preview-canvas]') as HTMLCanvasElement;
      const y = Math.round(posY * c.height);
      const d = c.getContext('2d')!.getImageData(0, y, c.width, 1).data;
      const xs: number[] = [];
      for (let x = 0; x < c.width; x++) if (d[x * 4] > 180 && d[x * 4 + 1] < 60 && d[x * 4 + 2] < 60) xs.push(x);
      return xs.length ? (xs[0] + xs[xs.length - 1]) / 2 / c.width : null;
    }, st2.posY);
    expect(previewX).not.toBeNull();
    expect(previewX!).toBeCloseTo(st2.posX, 1);
    const out = await exportNow(page, 'v24e-sub-drag.mp4');
    const p = ffprobe(out);
    const fileX = redCentreX(out, 1, Math.round(st2.posY * p.height), p.width);
    expect(fileX).not.toBeNull();
    expect(Math.abs(fileX! - previewX!)).toBeLessThan(0.03);

    // locked lane: the box does not move
    await page.getByTestId('lock-subtitle').click();
    const b3 = (await box.boundingBox())!;
    await page.mouse.move(b3.x + b3.width / 2, b3.y + b3.height / 2);
    await page.mouse.down();
    await page.mouse.move(b3.x + b3.width / 2 + 80, b3.y + b3.height / 2 + 80, { steps: 6 });
    await page.mouse.up();
    expect(await state<number>(page, "s => s.doc.tracks.find(t => t.kind === 'subtitle').style.posX")).toBeCloseTo(st2.posX, 3);
    await expect(page.locator('.toast').filter({ hasText: 'Phụ đề đang khóa' }).first()).toBeVisible();
    await expect(page.getByTestId('sub-handle')).toHaveCount(0);
  });

  test('tab Âm thanh có nút Chuẩn hóa âm lượng / Lọc ồn giọng nói (bản web: báo cần bản desktop); xuất xong hiện hộp thoại', async ({ page }) => {
    test.setTimeout(3 * 60 * 1000);
    // this test keeps the "Đã xuất video xong" dialog on
    await mockSavePicker(page, { askAfterExport: true });
    await page.goto('/?norestore');
    await loadFixture(page);
    await page.getByTestId('tab-audio').click();
    const fx = page.getByTestId('audio-fx');
    await expect(fx).toContainText('Xử lý âm thanh gốc');
    await expect(page.getByTestId('fx-loudnorm')).toHaveText(/Chuẩn hóa âm lượng −14 LUFS/);
    await expect(page.getByTestId('fx-denoise')).toHaveText(/Lọc ồn giọng nói/);
    await expect(page.getByTestId('fx-loudnorm')).toBeDisabled();
    await expect(page.getByTestId('fx-note')).toContainText('ứng dụng desktop');
    await fx.screenshot({ path: 'test-results/v24e-audio-fx-web.png' });

    // export 2 s → "Đã xuất video xong" (web: no folder to open) → back to the editor
    await page.evaluate(() => {
      const ed = (window as any).__pcgx.editor;
      ed.getState().commit('test', (d: any) => ({ ...d, tracks: d.tracks.map((t: any) => (t.kind === 'video' ? { ...t, clips: [{ ...t.clips[0], sourceStart: 0, sourceEnd: 2, start: 0 }] } : t)) }));
    });
    await page.evaluate(() => (window as any).__pcgx.actions.resetLastExport());
    await page.getByTestId('open-export').click();
    await page.getByTestId('res-720').click();
    await page.getByTestId('start-export').click();
    const done = page.getByTestId('export-done');
    await expect(done).toBeVisible({ timeout: 120_000 });
    await expect(done).toContainText('Đã xuất video xong');
    await expect(done).toContainText('720×1280');
    await expect(page.getByTestId('choice-open')).toHaveCount(0);
    await done.screenshot({ path: 'test-results/v24e-export-done.png' });
    await page.getByTestId('choice-back').click();
    await expect(done).toHaveCount(0);
    // "Không hỏi lại" lives in Cài đặt
    await page.getByRole('button', { name: 'Cài đặt', exact: true }).click();
    await expect(page.getByTestId('set-ask-after-export')).toBeChecked();
    await page.getByTestId('set-ask-after-export').uncheck();
    expect(await page.evaluate(() => (window as any).__pcgx.settings.getState().settings.askAfterExport)).toBe(false);
  });

  test('nút hướng dẫn "i" màu đỏ, chữ to, mở hướng dẫn', async ({ page }) => {
    const btn = page.getByTestId('help-open');
    await expect(btn).toHaveText('i');
    const css = await btn.evaluate((el) => {
      const c = getComputedStyle(el);
      const r = el.getBoundingClientRect();
      return { bg: c.backgroundColor, color: c.color, size: parseFloat(c.fontSize), w: r.width, h: r.height };
    });
    expect(css.bg).toBe('rgb(220, 38, 38)');
    expect(css.color).toBe('rgb(255, 255, 255)');
    expect(css.size).toBeGreaterThanOrEqual(18);
    expect(css.w).toBeGreaterThanOrEqual(28);
    await page.locator('.topbar').screenshot({ path: 'test-results/v24e-help-btn.png' });
    await btn.click();
    await expect(page.getByTestId('help-body')).toContainText('Bắt đầu');
  });
});
